import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import dbConnect from '@/lib/mongodb';
import Chapter from '@/models/Chapter';
import AppConfig from '@/models/AppConfig';
import SubjectQuestionIndex from '@/models/SubjectQuestionIndex';
import { validateChapterIdentity, ValidationError } from './api-utils';
import { chapterQuestionOrder } from './chapter-loading.mjs';
import { DEFAULT_CONFIG } from './syllabus';
import { buildSubjectQuestionIndex, SUBJECT_INDEX_VERSION } from './subject-question-index.mjs';
import { ALL_QUESTIONS_CHAPTER, DEFAULT_SUBJECT_QUESTION_ORDER, SUBJECT_QUESTION_BATCH, SUBJECT_QUESTION_ORDERS } from './subject-questions.mjs';
import { withPaperReferences } from './paper-reference-server.mjs';
import { chapterLinkRequiresFingerprint, chapterQuestionHref } from './question-links.mjs';

const builds = new Map();
const hash = value => createHash('sha256').update(value).digest('hex');
const byChapter = { chapter: 1 };
const chapterRevisions = chapters => chapters.map(({ _id, chapter, updatedAt }) => [String(_id), chapter, updatedAt ?? null]);
const revisionOf = chapters => hash(JSON.stringify([SUBJECT_INDEX_VERSION, chapterRevisions(chapters)]));
const orderedRevision = (revision, order) => hash(JSON.stringify([revision, order]));
const optionFields = ['optA', 'optB', 'optC', 'optD', 'optE'];
const browseFields = ['id', 'text', 'code', 'diagram', 'ext', 'year', 'examPaper', 'setNum', 'paperQuestionNumber', 'marks', 'isCodeOptions', 'isProof',
  'questionType', 'correctOptions', 'acceptedOptionSets', 'acceptedNatRanges', 'natAnswer', 'natRange', 'answerDisposition',
  'specialNote', 'solutionUrl', 'gateOverflowUrl', 'syncKey', 'syncedAssetSource', ...optionFields];

export class SubjectRevisionError extends Error {
  constructor() { super('This question list is out of date. Reload the subject to use the latest numbering.'); }
}

export const readSubject = value => validateChapterIdentity({ subject: value, chapter: ALL_QUESTIONS_CHAPTER }).subject;
export const subjectExportLimit = () => Math.min(100, Math.max(1, Math.floor(Number(process.env.MAX_EXPORT_QUESTIONS) || 100)));
export const subjectPdfBundleLimit = () => Math.min(150, Math.max(1, Math.floor(Number(process.env.MAX_EXPORT_QUESTIONS) || 150)));

export async function subjectNames() {
  await dbConnect();
  const [config, stored] = await Promise.all([
    AppConfig.findOne({ configName: 'default' }, 'syllabus').lean(),
    Chapter.distinct('subject'),
  ]);
  return [...new Set([...Object.keys(config?.syllabus || DEFAULT_CONFIG.syllabus), ...stored])].filter(subject => {
    try { return readSubject(subject) === subject; } catch { return false; }
  }).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

async function diagramHash(subject, chapter, file) {
  if (![subject, chapter].every(segment => !/[\\/\x00-\x1f]/.test(segment) && segment !== '.' && segment !== '..')
    || !/^[A-Za-z0-9 .()_-]+\.(?:png|jpe?g|webp|gif)$/i.test(file)) return '';
  try { return hash(await readFile(path.join(process.cwd(), 'public', subject, chapter, file))); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}

async function chaptersFor(subject, withQuestions = false) {
  return Chapter.find({ subject }, withQuestions ? 'chapter updatedAt questions' : 'chapter updatedAt').sort(byChapter).lean();
}

export function subjectQuestionGroups(subject, chapters, includeCopies = false) {
  return buildSubjectQuestionIndex(chapters, {
    assetHash: (chapter, file, assetSubject) => diagramHash(assetSubject || subject, chapter, file),
    withReferences: questions => withPaperReferences(questions, subject),
    includeCopies,
  });
}

async function readSubjectIndex(subject, { expectedRevision, order, attempt = 0, knownSubject = false } = {}) {
  await dbConnect();
  const [cached, chapters] = await Promise.all([SubjectQuestionIndex.findById(subject).lean(), chaptersFor(subject)]);
  const revision = revisionOf(chapters);
  if (expectedRevision && expectedRevision !== orderedRevision(revision, order)) throw new SubjectRevisionError();
  if (cached?.revision === revision && cached.entries?.every(entry => typeof entry.year === 'string')) return cached;
  if (attempt >= 3) throw new SubjectRevisionError();
  if (!chapters.length && !cached && !knownSubject && !(await subjectNames()).includes(subject)) {
    throw new ValidationError('Choose a subject from the list.');
  }

  const key = JSON.stringify([subject, revision]);
  if (!builds.has(key)) {
    const build = (async () => {
      const full = chapters.length ? await chaptersFor(subject, true) : chapters;
      if (revisionOf(full) !== revision) return null;
      const entries = await subjectQuestionGroups(subject, full);
      const snapshot = {
        version: SUBJECT_INDEX_VERSION, revision, chapterRevisions: chapterRevisions(chapters), entries,
        total: entries.length, countedAt: new Date(),
      };
      try {
        return await SubjectQuestionIndex.findOneAndUpdate(
          { _id: subject, revision: cached?.revision ?? { $exists: false } },
          { $set: snapshot }, { upsert: !cached, returnDocument: 'after' },
        ).lean();
      } catch (error) {
        if (error.code !== 11000) throw error;
        return null;
      }
    })().finally(() => builds.delete(key));
    builds.set(key, build);
  }
  return await builds.get(key) || readSubjectIndex(subject, { expectedRevision, order, attempt: attempt + 1, knownSubject });
}

export async function subjectIndex(subject, expectedRevision, order = DEFAULT_SUBJECT_QUESTION_ORDER) {
  if (typeof order !== 'string' || !Object.hasOwn(SUBJECT_QUESTION_ORDERS, order)) throw new ValidationError('Choose a valid question sort order.');
  const index = await readSubjectIndex(subject, { expectedRevision, order });
  // Each sort presents a different set of question numbers for the same cached entries.
  const entries = chapterQuestionOrder(index.entries, order).map(({ question }) => question);
  return { ...index, entries, order, revision: orderedRevision(index.revision, order) };
}

export async function subjectCounts(refresh = false) {
  const names = await subjectNames();
  const [saved, revisions] = await Promise.all([
    SubjectQuestionIndex.find({ _id: { $in: names }, version: SUBJECT_INDEX_VERSION }, 'total countedAt revision').lean(),
    refresh ? Chapter.find({ subject: { $in: names } }, 'subject chapter updatedAt').sort(byChapter).lean() : [],
  ]);
  const bySubject = new Map(saved.map(row => [row._id, row]));
  const chaptersBySubject = new Map();
  for (const chapter of revisions) {
    if (!chaptersBySubject.has(chapter.subject)) chaptersBySubject.set(chapter.subject, []);
    chaptersBySubject.get(chapter.subject).push(chapter);
  }
  const rows = [];
  // Scan at most one subject at a time on the first calculation or after edits.
  for (const subject of names) {
    const cached = bySubject.get(subject);
    const unchanged = !refresh || cached?.revision === revisionOf(chaptersBySubject.get(subject) || []);
    const index = (unchanged && cached) || await readSubjectIndex(subject, { knownSubject: true });
    rows.push({ subject, total: index.total, countedAt: index.countedAt });
  }
  return rows;
}

export async function subjectQuestions(index, first, count, { browse = false } = {}) {
  const picks = index.entries.slice(first - 1, first - 1 + count);
  if (!picks.length) return [];
  const positions = new Map();
  for (const { chapter, position } of picks) {
    if (!positions.has(chapter)) positions.set(chapter, []);
    positions.get(chapter).push(position);
  }
  const chapterFilters = index.chapterRevisions.filter(([, chapter]) => positions.has(chapter))
    .map(([id, chapter, updatedAt]) => ({
      _id: Chapter.schema.path('_id').cast(id), chapter, updatedAt: updatedAt ? new Date(updatedAt) : null,
    }));
  const revisions = new Map(chapterFilters.map(({ chapter, updatedAt }) => [chapter, updatedAt?.toISOString() ?? null]));
  const fetched = await Chapter.aggregate([
    { $match: { subject: index._id, $or: chapterFilters } },
    { $project: {
      chapter: 1,
      questions: { $map: {
        input: { $switch: {
          branches: [...positions].map(([chapter, items]) => ({
            case: { $eq: ['$chapter', { $literal: chapter }] }, then: { $literal: items },
          })),
          default: [],
        } },
        as: 'position',
        in: { $let: {
          vars: { question: { $arrayElemAt: ['$questions', '$$position'] } },
          in: browse ? { ...Object.fromEntries(browseFields.map(field => [field, '$$question.' + field])),
            linkRequiresFingerprint: chapterLinkRequiresFingerprint } : '$$question',
        } },
      } },
    } },
  ]);
  const result = new Map();
  for (const { chapter, questions } of fetched) {
    if (questions.length !== positions.get(chapter).length) throw new SubjectRevisionError();
    result.set(chapter, new Map(positions.get(chapter).map((position, i) => [position, questions[i]])));
  }
  const questions = picks.map(({ chapter, position }, i) => {
    const question = result.get(chapter)?.get(position);
    if (!question) throw new SubjectRevisionError();
    const number = String(first + i);
    const { linkRequiresFingerprint, ...content } = question;
    delete content.tempPaste;
    const location = { subject: index._id, chapter, position };
    return { ...content, assetChapter: chapter, exportNumber: number, printedLabel: `Q${number}`,
      ...(browse && {
        syncSource: { kind: 'chapter', ...location, id: String(question.id ?? ''), revision: revisions.get(chapter) },
        questionHref: chapterQuestionHref('subject', location, question, linkRequiresFingerprint),
      }) };
  });
  if (!browse) return questions;
  return (await withPaperReferences(questions, index._id)).map(question => ({
    ...question, subject: index._id, key: question.exportNumber, id: question.exportNumber, text: question.text || '',
  }));
}

export async function exportSubjectQuestions(index, first, count, sourceMode, signal) {
  const questions = [];
  for (let offset = 0; offset < count; offset += SUBJECT_QUESTION_BATCH) {
    signal?.throwIfAborted();
    questions.push(...await subjectQuestions(index, first + offset, Math.min(SUBJECT_QUESTION_BATCH, count - offset)));
  }
  if (questions.length !== count) throw new SubjectRevisionError();
  const selected = sourceMode === 'verified' ? questions.map(question => {
    if (!question.source?.verifiedQuestion) return question;
    const printed = { ...question, ...question.source.verifiedQuestion };
    delete printed.syncedAssetSource;
    return printed;
  }) : questions;
  return withPaperReferences(selected, index._id);
}
