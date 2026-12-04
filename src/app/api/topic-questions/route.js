import { NextResponse } from 'next/server';
import { jsonError, parseJson, rateLimit, requireMutationAccess, requireReadAccess, validateExportPayload, validateQuestion, ValidationError } from '@/lib/api-utils';
import { createJob } from '@/lib/pdf-jobs.mjs';
import { questionType } from '@/lib/question-answers.mjs';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';
import { subjectPdfBundleLimit, SubjectRevisionError } from '@/lib/subject-questions-server';
import { handleTopicError, readTopicSelection, readTopicSubject, requireTopicRevision } from '@/lib/topic-question-api';
import { applyTopicFields, changeTopicPlacements, TOPIC_EDIT_FIELDS, TOPIC_IMAGE_MAX_BYTES, TOPIC_IMAGE_MAX_FILES } from '@/lib/topic-question-edit.mjs';
import { prepareTopicImages, readTopicImage, saveTopicImages } from '@/lib/topic-question-images';
import { appendTopicEvent, topicQuestionChange } from '@/lib/topic-question-journal';
import { browseTopicQuestion, readTopicQuestions } from '@/lib/topic-questions-server';
import { orderedTopicQuestions } from '@/lib/topic-questions.mjs';
import { DEFAULT_TOPIC_SUBJECT, TOPIC_YEAR_ORDER, topicPath, topicSelection, UNCATEGORIZED_TOPIC } from '@/lib/topic-subjects.mjs';

export const runtime = 'nodejs';
const noStore = { 'Cache-Control': 'no-store' };
const booleanEditFields = new Set(['isProof', 'isCodeOptions', 'manualReview']);
const clearableEditFields = new Set(['acceptedOptionSets', 'acceptedNatRanges']);

function validateOrder(order) {
  if (typeof order !== 'string' || !Object.hasOwn(TOPIC_YEAR_ORDER, order)) throw new ValidationError('Choose a year sort order.');
}

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const params = request.nextUrl.searchParams;
    const subject = params.get('subject') ?? DEFAULT_TOPIC_SUBJECT;
    const { topics: configured } = readTopicSubject(subject);
    const order = params.get('order') ?? 'year-asc';
    validateOrder(order);
    const { sections, chapters, topics, revision, sequence } = await readTopicQuestions(subject);
    const requested = readTopicSelection(configured, params.get('topic') ?? topics[0].id, params.get('subtopic') ?? '');
    const selection = topicSelection(chapters, requested.topic.id, requested.subtopicId)
      || topicSelection(chapters, requested.topic.id, '') || readTopicSelection(chapters, UNCATEGORIZED_TOPIC, '');
    const questions = orderedTopicQuestions(sections.get(selection.topic.id), order, selection.subtopicId);
    return NextResponse.json({ topics, revision, sequence, selection: { topic: selection.topic.id, subtopic: selection.subtopicId },
      questions: questions.map(browseTopicQuestion) }, { headers: noStore });
  } catch (error) { return handleTopicError(error); }
}

async function readEditForm(request) {
  if (Number(request.headers.get('content-length')) > TOPIC_IMAGE_MAX_BYTES * TOPIC_IMAGE_MAX_FILES + 512 * 1024) {
    throw new ValidationError('The attachments are too large.');
  }
  try {
    const form = await request.formData();
    const [raw, ...duplicates] = form.getAll('edit');
    if (duplicates.length || typeof raw !== 'string' || raw.length > 200_000) throw new Error('Invalid edit fields');
    return { form, body: JSON.parse(raw) };
  } catch { throw new ValidationError('Question changes must be sent with valid edit data.'); }
}

function readEditFields(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('Question changes are invalid.');
  for (const [field, data] of Object.entries(value)) {
    if (!TOPIC_EDIT_FIELDS.includes(field)) throw new ValidationError(`The field ${field} cannot be edited here.`);
    if (booleanEditFields.has(field) && typeof data === 'boolean') continue;
    if (clearableEditFields.has(field) && data === null) continue;
    if (field === 'correctOptions' && Array.isArray(data)) continue;
    if (field === 'natRange' && (data === null || (data && typeof data === 'object' && !Array.isArray(data)))) continue;
    if (!booleanEditFields.has(field) && !clearableEditFields.has(field) && field !== 'correctOptions' && field !== 'natRange' && typeof data === 'string') continue;
    throw new ValidationError(`The field ${field} is invalid.`);
  }
  if (value.answer?.length > 2000 || value.referenceAnswer?.length > 20_000) throw new ValidationError('The written answer is too long.');
  return value;
}

export async function PATCH(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'topic-question-edit', { limit: 45, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const { form, body } = await readEditForm(request);
    const { subject, topic, subtopic, id, revision, action, destination } = body || {};
    if (typeof id !== 'string' || !id || id.length > 150) {
      throw new ValidationError('Load the question before editing it.');
    }
    requireTopicRevision(revision);
    if (!['edit', 'move', 'copy'].includes(action)) throw new ValidationError('Choose how to save the question.');
    readTopicSubject(subject);
    const { sections, chapters, sequence } = await readTopicQuestions(subject, revision);
    const source = readTopicSelection(chapters, topic, subtopic);
    if (!source.subtopicId) throw new ValidationError('Choose the current subtopic.');
    const target = action === 'edit' ? source : readTopicSelection(chapters, destination?.topic, destination?.subtopic);
    if (!target.subtopicId) throw new ValidationError('Choose a destination subtopic.');
    const question = sections.get(topic).find(question => question.id === id && question.subtopic === subtopic);
    if (!question) throw new SubjectRevisionError();
    const sourceKey = topicPath(source);
    const targetKey = topicPath(target);
    let placements;
    try { placements = changeTopicPlacements(question.placements, sourceKey, targetKey, action); }
    catch (error) { throw new ValidationError(error.message); }

    const changes = readEditFields(body.fields);
    const { fields, images } = await prepareTopicImages(form, applyTopicFields(question, changes));
    Object.assign(changes, fields);
    const candidate = applyTopicFields(question, changes);
    if (!candidate.text?.trim() && !candidate.diagram?.trim() && !candidate.code?.trim()) {
      throw new ValidationError('A question needs text, code or a diagram.');
    }
    const checked = validateQuestion({ ...candidate, questionType: questionType(candidate) });
    for (const field of Object.keys(changes)) {
      if (Object.hasOwn(checked, field)) changes[field] = checked[field];
    }

    const change = topicQuestionChange(question, placements, changes);
    if (change.placements || change.fields) {
      await saveTopicImages(images);
      await appendTopicEvent(subject, sequence, { action, scope: 'question', source: sourceKey,
        ...(action !== 'edit' && { destination: targetKey }), questions: [change] });
    }
    return NextResponse.json({ topic: target.topic.id, subtopic: target.subtopicId, title: target.title }, { headers: noStore });
  } catch (error) { return handleTopicError(error); }
}

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'topic-question-pdf', { limit: 12, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const body = await parseJson(request, 4 * 1024);
    const { subject = DEFAULT_TOPIC_SUBJECT, order, revision, includeAnswerKey } = body || {};
    requireTopicRevision(revision, 'Load the topics before exporting.');
    if (typeof includeAnswerKey !== 'boolean') throw new ValidationError('Choose whether to include an answer key.');
    const { label, downloadPrefix } = readTopicSubject(subject);
    validateOrder(order);
    const all = body.topic === 'all' && body.subtopic === '';
    const { sections, chapters } = await readTopicQuestions(subject, revision);
    const selections = all ? chapters.map(topic => readTopicSelection(chapters, topic.id, ''))
      : [readTopicSelection(chapters, body.topic, body.subtopic ?? '')];
    const title = all ? `${label} by Topic` : selections[0].title;
    const partSize = subjectPdfBundleLimit();
    const groups = selections.map(({ topic, subtopicId, title }) => {
      const name = `${String(chapters.indexOf(topic) + 1).padStart(2, '0')}-${topic.id}${subtopicId ? '-' + subtopicId : ''}`;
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
      const checked = validateExportPayload({ subject, chapter: title, questions: chunk, pdfSettings });
      validated.push(...checked.questions.map((question, j) => {
        const source = chunk[j];
        // Asset locations and official references come only from the saved sources.
        return { ...question, assetChapter: source.assetChapter, assetSubject: source.assetSubject, topicImages: true,
          paperReference: source.paperReference, exportNumber: source.exportNumber,
          ...(source.awardMarksToAll && { awardMarksToAll: true, datasetId: source.datasetId }),
          ...(questionType(source) === 'SUBJECTIVE' && { answer: source.answer, referenceAnswer: source.referenceAnswer }) };
      }));
    }
    const job = await createJob({
      subject, chapter: title, questions: validated, pdfSettings, contentWidth: 100,
      downloadName: all ? `${label.replaceAll(' ', '-')}-by-topic` : `${downloadPrefix}-${groups[0].name}`,
      ...(bundle && { kind: SUBJECT_PDF_BUNDLE, partSize, sections: groups.map(({ count, name, title }) => ({ count, name, title })) }),
    }, { signal: request.signal, readUploadedImage: readTopicImage });
    return NextResponse.json({ job }, { status: 202, headers: noStore });
  } catch (error) {
    if (request.signal.aborted) return jsonError('Export cancelled.', 499);
    if (/^(?:An image is missing|The export queue is full|An image reference is invalid)/.test(error.message)) return jsonError(error.message, 422);
    return handleTopicError(error);
  }
}
