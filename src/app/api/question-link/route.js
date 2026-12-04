import dbConnect from '@/lib/mongodb';
import Chapter from '@/models/Chapter';
import { jsonError, requireReadAccess, unexpectedError, validateChapterIdentity, ValidationError } from '@/lib/api-utils';
import { withPaperReferences } from '@/lib/paper-reference-server.mjs';
import { findChapterQuestionLink, findTopicQuestionPlacements, readChapterQuestionLink, topicQuestionHref } from '@/lib/question-links.mjs';
import { subjectIndex, subjectQuestions, SubjectRevisionError } from '@/lib/subject-questions-server';
import { readTopicSelection, readTopicSubject } from '@/lib/topic-question-api';
import { topicAnswerText } from '@/lib/topic-question-edit.mjs';
import { orderedTopicQuestions } from '@/lib/topic-questions.mjs';
import { browseTopicQuestion, readTopicQuestions } from '@/lib/topic-questions-server';
import { topicPathLabel, topicSelection } from '@/lib/topic-subjects.mjs';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };
const stripNumber = value => value.replace(/^\d+\.\s*/, '');
const revision = value => value == null ? null : new Date(value).toISOString();

async function readChapterLink(params, view) {
  const identity = validateChapterIdentity({ subject: params.get('subject'), chapter: params.get('chapter') });
  const pointer = readChapterQuestionLink(params);
  if (!pointer) throw new ValidationError('This question link is incomplete.');
  await dbConnect();
  const chapter = await Chapter.findOne(identity, 'questions updatedAt').lean();
  const match = chapter && findChapterQuestionLink(chapter.questions ?? [], pointer);
  if (!match) return jsonError('This link no longer identifies a saved question in that chapter.', 404);

  const { subject, chapter: assetChapter } = identity;
  const { question, position } = match;
  const location = `${stripNumber(subject)} / ${stripNumber(assetChapter)}`;
  if (view === 'subject') {
    const index = await subjectIndex(subject);
    const row = index.chapterRevisions.find(([, name]) => name === assetChapter);
    if (!row || revision(row[2]) !== revision(chapter.updatedAt)) throw new SubjectRevisionError();
    const number = index.entries.findIndex(entry => entry.chapter === assetChapter && entry.position === position) + 1;
    if (number) {
      const [displayed] = await subjectQuestions(index, number, 1, { browse: true });
      return Response.json({ question: displayed, source: displayed.syncSource, location }, { headers });
    }
  }

  const [content] = await withPaperReferences([question], subject, assetChapter);
  const exportNumber = String(position + 1);
  const source = { kind: 'chapter', ...identity, position, id: question.id == null ? '' : String(question.id),
    revision: revision(chapter.updatedAt) };
  return Response.json({
    question: { ...content, text: content.text || '', subject, assetChapter, key: exportNumber, exportNumber,
      printedLabel: `${view === 'subject' ? 'Chapter ' : ''}Q${exportNumber}` },
    source, location,
    ...(view === 'subject' && { notice: 'Subjectwise currently groups this saved chapter copy under another question card.' }),
  }, { headers });
}

async function readTopicLink(params) {
  const subject = params.get('subject'), topic = params.get('topic'), subtopic = params.get('subtopic'), id = params.get('question');
  const configured = readTopicSubject(subject);
  readTopicSelection(configured.topics, topic, subtopic);
  if (!subtopic || !id || id.length > 150) throw new ValidationError('This topic question link is incomplete.');
  const { sections, chapters } = await readTopicQuestions(subject);
  const placements = findTopicQuestionPlacements(sections, id);
  const selected = placements.find(item => item.topic === topic && item.subtopic === subtopic);
  if (!selected || !topicSelection(chapters, topic, subtopic)) {
    const alternatives = placements.map(place => ({
      title: topicPathLabel(chapters, `${place.topic}/${place.subtopic}`),
      href: topicQuestionHref({ subject, topic: place.topic, subtopic: place.subtopic, id }),
    }));
    return Response.json({ error: 'This question is no longer in the linked subtopic.', alternatives }, { status: 404, headers });
  }
  const question = orderedTopicQuestions(sections.get(topic), 'year-asc', subtopic)
    .find(row => row.topicQuestionId === id);
  const source = { kind: 'topic', subject, topic, subtopic, id: question.id };
  return Response.json({
    question: { ...browseTopicQuestion(question), subject, key: question.id, topicImages: true },
    source, answer: topicAnswerText(question), location: `${configured.label} / ${topicPathLabel(chapters, `${topic}/${subtopic}`)}`,
  }, { headers });
}

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const view = params.get('view');
  try {
    if (view === 'dashboard' || view === 'subject') return await readChapterLink(params, view);
    if (view === 'topic') return await readTopicLink(params);
    throw new ValidationError('Choose a question view.');
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message, 422);
    if (error instanceof SubjectRevisionError) return jsonError(error.message, 409);
    console.error('Could not open the question link:', error);
    return unexpectedError();
  }
}
