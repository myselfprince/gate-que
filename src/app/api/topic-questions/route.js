import { NextResponse } from 'next/server';
import { jsonError, parseJson, rateLimit, requireMutationAccess, requireReadAccess, unexpectedError, validateExportPayload, ValidationError } from '@/lib/api-utils';
import { CN_SUBJECT, CN_TOPICS, CN_TOPIC_ORDER, cnSelection } from '@/lib/cn-topics.mjs';
import { createJob } from '@/lib/pdf-jobs.mjs';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';
import { subjectPdfBundleLimit, SubjectRevisionError } from '@/lib/subject-questions-server';
import { browseTopicQuestion, readTopicQuestions } from '@/lib/topic-questions-server';
import { orderedTopicQuestions } from '@/lib/topic-questions.mjs';

export const runtime = 'nodejs';
const noStore = { 'Cache-Control': 'no-store' };

function readSelection(topic, subtopic, order) {
  const selection = cnSelection(topic, subtopic);
  if (!selection) throw new ValidationError('Choose a Computer Networks chapter and subtopic from the list.');
  if (typeof order !== 'string' || !Object.hasOwn(CN_TOPIC_ORDER, order)) throw new ValidationError('Choose a year sort order.');
  return selection;
}

function handleError(error) {
  if (error instanceof ValidationError) return jsonError(error.message, 422);
  if (error instanceof SubjectRevisionError) return jsonError(error.message, 409);
  console.error('Computer Networks topics:', error);
  return unexpectedError();
}

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const params = request.nextUrl.searchParams;
    const order = params.get('order') ?? 'year-asc';
    const selection = readSelection(params.get('topic') ?? CN_TOPICS[0].id, params.get('subtopic') ?? '', order);
    const { sections, topics, revision } = await readTopicQuestions();
    const questions = orderedTopicQuestions(sections.get(selection.topic.id), order, selection.subtopicId);
    return NextResponse.json({ topics, revision, questions: questions.map(browseTopicQuestion) }, { headers: noStore });
  } catch (error) { return handleError(error); }
}

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'topic-question-pdf', { limit: 12, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const body = await parseJson(request, 4 * 1024);
    const { order, revision, includeAnswerKey } = body || {};
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw new ValidationError('Load the topics before exporting.');
    if (typeof includeAnswerKey !== 'boolean') throw new ValidationError('Choose whether to include an answer key.');
    const all = body.topic === 'all' && body.subtopic === '';
    const selections = all ? CN_TOPICS.map(topic => readSelection(topic.id, '', order))
      : [readSelection(body.topic, body.subtopic ?? '', order)];
    const { sections } = await readTopicQuestions(revision);
    const title = all ? 'Computer Networks by Topic' : selections[0].title;
    const partSize = subjectPdfBundleLimit();
    const groups = selections.map(({ topic, subtopicId, title }) => {
      const name = `${String(CN_TOPICS.indexOf(topic) + 1).padStart(2, '0')}-${topic.id}${subtopicId ? '-' + subtopicId : ''}`;
      const questions = orderedTopicQuestions(sections.get(topic.id), order, subtopicId);
      return { title, name, count: questions.length, questions };
    }).filter(group => group.count > 0);
    const questions = groups.flatMap(group => group.questions);
    if (!questions.length) throw new ValidationError('There are no questions to export for this selection.');

    const bundle = all || questions.length > partSize;
    const pdfSettings = { titleText: title, includeAnswerKey };
    const validated = [];
    for (let i = 0; i < questions.length; i += partSize) {
      const chunk = questions.slice(i, i + partSize);
      const checked = validateExportPayload({ subject: CN_SUBJECT, chapter: title, questions: chunk, pdfSettings });
      validated.push(...checked.questions.map((question, j) => {
        const source = chunk[j];
        // Asset locations and official references come only from the saved sources.
        return { ...question, assetChapter: source.assetChapter, assetSubject: source.assetSubject,
          paperReference: source.paperReference, exportNumber: source.exportNumber,
          ...(source.isProof && { answer: source.answer, referenceAnswer: source.referenceAnswer }) };
      }));
    }
    const job = await createJob({
      subject: CN_SUBJECT, chapter: title, questions: validated, pdfSettings, contentWidth: 100,
      downloadName: all ? 'Computer-Networks-by-topic' : `CN-${groups[0].name}`,
      ...(bundle && { kind: SUBJECT_PDF_BUNDLE, partSize, sections: groups.map(({ count, name, title }) => ({ count, name, title })) }),
    }, { signal: request.signal });
    return NextResponse.json({ job }, { status: 202, headers: noStore });
  } catch (error) {
    if (request.signal.aborted) return jsonError('Export cancelled.', 499);
    if (/^(?:An image is missing|The export queue is full|An image reference is invalid)/.test(error.message)) return jsonError(error.message, 422);
    return handleError(error);
  }
}
