import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import Chapter from '@/models/Chapter';
import { ValidationError, validateChapterIdentity, validateQuestion } from './api-utils';
import { chapterQuestionOrder } from './chapter-loading.mjs';
import { collectLatexImageEntries } from './latex-source.mjs';
import dbConnect from './mongodb';
import { loadPaperReferences } from './paper-reference-server.mjs';
import { questionHeaderLabel } from './paper-reference.mjs';
import { readQuestionExportImage } from './question-export-assets.mjs';
import { chapterQuestionHref, topicQuestionHref } from './question-links.mjs';
import {
  applyYearwiseQuestionEdit, archiveQuestionKey, buildSyncArchive, changedSyncFields, describeSyncCopy,
  matchSyncCopies, questionSyncFields, SYNC_EDIT_FIELDS, SYNC_OPTIONS, syncQuestionContent,
} from './question-sync.mjs';
import { subjectQuestionGroups } from './subject-questions-server';
import { DEFAULT_SUBJECT_QUESTION_ORDER } from './subject-questions.mjs';
import { readTopicSubject } from './topic-question-api';
import { orderedTopicQuestions } from './topic-questions.mjs';
import { appendTopicEvent, topicQuestionChange } from './topic-question-journal';
import { topicImageNames } from './topic-question-edit.mjs';
import { readTopicQuestions, topicArchiveKey } from './topic-questions-server';
import { topicPathLabel, TOPIC_SUBJECTS } from './topic-subjects.mjs';
import { questionLabel, yearwiseHref, YEARWISE_SLUG } from './yearwise.mjs';
import { readYearwiseArchive } from './yearwise-server.mjs';
import { readYearwiseEdits, yearwiseEditsCollection } from './yearwise-edits';

const key = (...parts) => JSON.stringify(parts);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const positionKey = (subject, chapter, position) => key(subject, chapter, position);
const chapterAssetLocation = ({ subject, chapter }) => ({ subject, chapter });
const topicAssetLocation = (subject, question) => ({ subject: question.assetSubject || subject, chapter: question.assetChapter });
const displayName = value => value.replace(/^\d+\.\s*/, '');
const text = (value, max = 150) => typeof value === 'string' && value.length <= max;
const usable = question => question && !question.isBlank
  && ['text', 'code', 'diagram', ...SYNC_OPTIONS].some(field => String(question[field] ?? '').trim());
const timestamp = value => value == null ? null : new Date(value).toISOString();
const byChapter = { subject: 1, chapter: 1 };

export class QuestionSyncConflict extends Error {
  constructor(message = 'A question changed after this preview. Review a fresh preview before updating the copies.') { super(message); }
}

export function readSyncSource(value) {
  if (value?.kind === 'chapter') {
    const identity = validateChapterIdentity(value);
    if (Number.isSafeInteger(value.position) && value.position >= 0 && text(value.id)
      && (value.revision === null || text(value.revision, 40))) return { kind: value.kind, ...identity,
      position: value.position, id: value.id, revision: value.revision };
  }
  if (value?.kind === 'topic') {
    readTopicSubject(value.subject);
    const { topic, subtopic, id, subject } = value;
    if ([topic, subtopic, id].every(item => text(item) && item)) return { kind: value.kind, subject, topic, subtopic, id };
  }
  if (value?.kind === 'yearwise' && typeof value.slug === 'string' && YEARWISE_SLUG.test(value.slug)
    && Number.isSafeInteger(value.number) && value.number > 0) {
    return { kind: value.kind, slug: value.slug, number: value.number };
  }
  throw new ValidationError('Choose a saved question to update.');
}

function validateSyncContent(version, draft, assetLocation) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)
    || Object.keys(draft).some(field => !SYNC_EDIT_FIELDS.includes(field))) {
    throw new ValidationError('The question changes are invalid.');
  }
  const proposed = { ...version, ...draft };
  for (const field of ['text', 'code', ...SYNC_OPTIONS, 'natAnswer', 'specialNote', 'answerDisposition', 'questionType']) {
    if (typeof proposed[field] !== 'string') throw new ValidationError('Enter valid question wording, choices and answer.');
  }
  if (typeof proposed.isCodeOptions !== 'boolean' || typeof proposed.manualReview !== 'boolean'
    || !Array.isArray(proposed.correctOptions)) throw new ValidationError('Choose a valid answer.');

  const { acceptedNatRanges, acceptedOptionSets, ...fields } = proposed;
  const validated = validateQuestion({ ...fields, ...(acceptedNatRanges != null && { acceptedNatRanges }),
    ...(acceptedOptionSets != null && { acceptedOptionSets }) });
  if (!validated.text.trim() && !validated.code.trim() && !validated.diagram.trim()) {
    throw new ValidationError('A question needs wording, code or a diagram.');
  }
  if (validated.correctOptions.some(letter => !validated['opt' + letter]?.trim())) {
    throw new ValidationError('Each marked answer must have an option.');
  }
  if (validated.answerDisposition === 'none-correct' && (validated.correctOptions.length || validated.acceptedOptionSets)) {
    throw new ValidationError('Clear the marked options when none of the options is correct.');
  }
  const diagrams = topicImageNames(validated);
  const imageChoices = SYNC_OPTIONS.map(field => validated[field]).filter(value => /^IMG:/i.test(value || '')).map(value => value.slice(4).trim());
  const tokens = [validated.text, ...SYNC_OPTIONS.map(field => validated[field])].flatMap(value => [
    ...(value?.matchAll(/\[(?:IMG|MATH)_(\d+)\]|\[DIAGRAM_PLACEHOLDER\]/g) || []),
  ]);
  if ([...diagrams, ...imageChoices].some(name => !/^[A-Za-z0-9 .()_-]{1,190}$/.test(name) || ['.', '..'].includes(name))
    || tokens.some(match => Number(match[1] || 1) < 1 || Number(match[1] || 1) > diagrams.length)) {
    throw new ValidationError('Every figure or equation placeholder needs a valid image.');
  }
  return syncQuestionContent(validated, assetLocation);
}

let archiveIndex;
async function loadArchive() {
  archiveIndex ||= readYearwiseArchive().then(buildSyncArchive)
    .catch(error => { archiveIndex = undefined; throw error; });
  return archiveIndex;
}

function makeTopicRows(snapshots, archive, addCopy) {
  const rows = [];
  for (const [subject, snapshot] of snapshots) {
    const unique = new Map();
    for (const [topic, questions] of snapshot.sections) {
      const ordered = [...new Set(questions.map(question => question.subtopic))].flatMap(subtopic =>
        orderedTopicQuestions(questions, 'year-asc', subtopic));
      for (const question of ordered) {
        const { topicQuestionId, subtopic } = question;
        let row = unique.get(topicQuestionId);
        if (!row) {
          const archiveId = topicQuestionId?.replace(/-q-(\d+)$/, ':$1');
          const explicit = topicArchiveKey(subject, question.id) || (archive.rows.has(archiveId) ? archiveId : '');
          const location = topicAssetLocation(subject, question);
          row = addCopy({ kind: 'topic', subject, snapshot, question, location, placements: [] }, question.paperReference, explicit);
          unique.set(topicQuestionId, row);
          rows.push(row);
        }
        row.placements.push({ topic, subtopic, id: question.id, number: question.printedLabel });
      }
    }
  }
  return rows;
}

function sourceRow(source, chapters, topicRows, papers) {
  if (source.kind === 'yearwise') return papers.get(archiveQuestionKey(source.slug, source.number));
  if (source.kind === 'topic') return topicRows.find(row => row.subject === source.subject && row.placements.some(
    item => item.topic === source.topic && item.subtopic === source.subtopic && item.id === source.id));
  const rows = chapters.filter(row => row.chapter.subject === source.subject && row.chapter.chapter === source.chapter);
  const row = rows.find(row => row.position === source.position && String(row.question.id ?? '') === source.id);
  if (row && timestamp(row.chapter.updatedAt) === source.revision) return row;
  const byId = source.id && rows.filter(row => String(row.question.id ?? '') === source.id);
  return byId?.length === 1 ? byId[0] : null;
}

function matchCopies(origin, candidates) {
  try { return matchSyncCopies(origin, candidates); }
  catch (error) { throw new QuestionSyncConflict(error.message); }
}

export async function previewQuestionSync(source, draft, signal) {
  signal?.throwIfAborted();
  await dbConnect();
  const [chapters, archive, resolve, ...topicSnapshots] = await Promise.all([
    Chapter.collection.find({}, { projection: { subject: 1, chapter: 1, updatedAt: 1, questions: 1 } }).sort(byChapter).toArray(),
    loadArchive(), loadPaperReferences(),
    ...Object.keys(TOPIC_SUBJECTS).map(subject => readTopicQuestions(subject).then(snapshot => [subject, snapshot])),
  ]);
  signal?.throwIfAborted();
  const candidates = [];
  function addCopy(row, reference, explicit) {
    const identity = describeSyncCopy(row.question, reference, archive.find(row.question, reference, explicit), row.location);
    const candidate = { ...row, identity, reference };
    candidates.push(candidate);
    return candidate;
  }

  const saved = new Map(), chapterRows = [], bySubject = new Map();
  for (const chapter of chapters) {
    if (!bySubject.has(chapter.subject)) bySubject.set(chapter.subject, []);
    bySubject.get(chapter.subject).push(chapter);
    for (const [position, question] of (chapter.questions || []).entries()) {
      if (!usable(question)) continue;
      const reference = resolve(question, chapter.subject, chapter.chapter);
      const row = addCopy({ kind: 'chapter', chapter, position, question, location: chapterAssetLocation(chapter) },
        reference, topicArchiveKey(chapter.subject, question.id));
      chapterRows.push(row);
      saved.set(positionKey(chapter.subject, chapter.chapter, position), row);
    }
  }
  const topicRows = makeTopicRows(topicSnapshots, archive, addCopy);
  const papers = new Map();
  for (const [id, { paper, question, number }] of archive.rows) {
    const reference = { examPaper: paper.examPaper, year: paper.year, setNum: paper.setNum, number, paperSlug: paper.slug };
    papers.set(id, addCopy({ kind: 'yearwise', paper, question, location: { subject: 'yearwise', chapter: paper.slug } }, reference, id));
  }
  const origin = sourceRow(source, chapterRows, topicRows, papers);
  if (!origin) throw new QuestionSyncConflict('This question has moved or was removed. Reload the page and choose it again.');
  const subjects = new Map();
  async function loadSubjectGroups(subject) {
    const groups = await subjectQuestionGroups(subject, bySubject.get(subject), true);
    const ordered = chapterQuestionOrder(groups, DEFAULT_SUBJECT_QUESTION_ORDER);
    subjects.set(subject, ordered);
    for (const { question: group } of ordered) {
      if (group.copies.length < 2) continue;
      const groupKey = key('subject-copy', subject, group.chapter, group.position);
      for (const { chapter, position } of group.copies) {
        saved.get(positionKey(subject, chapter, position))?.identity.keys.push(groupKey);
      }
    }
  }
  let selection = matchCopies(origin, candidates);
  for (;;) {
    const pending = [...new Set(chapterRows.filter(row => selection.matches.has(row)).map(row => row.chapter.subject))]
      .filter(subject => !subjects.has(subject));
    if (!pending.length) break;
    await Promise.all(pending.map(loadSubjectGroups));
    selection = matchCopies(origin, candidates);
  }
  const { matches, archiveKey } = selection;
  const archived = papers.get(archiveKey);
  let paperEdit;
  if (archived) {
    paperEdit = (await readYearwiseEdits([archived.paper.slug])).get(archiveKey);
    archived.question = applyYearwiseQuestionEdit(archived.paper, archived.question, paperEdit?.fields);
  }
  const version = syncQuestionContent(origin.question, origin.location);
  let proposed = version, validationError = '';
  try { proposed = validateSyncContent(version, draft ?? {}, origin.location); }
  catch (error) {
    if (draft !== undefined || !(error instanceof ValidationError)) throw error;
    validationError = error.message;
  }
  const syncKey = archiveKey || origin.question.syncKey || `chapter:${digest([...matches]
    .filter(row => row.kind === 'chapter').map(row => [row.chapter.subject, row.chapter.chapter, row.question.id || row.position]))}`;
  const occurrences = [], chapterWrites = new Map(), topicWrites = new Map();
  const fields = questionSyncFields(proposed);
  function location(row, view, id, title, number, href) {
    const before = syncQuestionContent(row.question, row.location);
    const changes = changedSyncFields(before, proposed);
    occurrences.push({ view, id, title, number, href, before, changes });
    return changes;
  }
  function chapterHref(view, { chapter, position, question }) {
    const guarded = chapter.questions.some((row, index) => index !== position && String(row?.id) === String(question.id));
    return chapterQuestionHref(view, { subject: chapter.subject, chapter: chapter.chapter, position }, question, guarded);
  }
  for (const row of chapterRows) {
    if (!matches.has(row)) continue;
    const { chapter, question, position } = row;
    const id = positionKey(chapter.subject, chapter.chapter, position);
    const changes = location(row, 'dashboard', id, `${displayName(chapter.subject)} / ${displayName(chapter.chapter)}`,
      `Q${position + 1}`, chapterHref('dashboard', row));
    if (!changes.length && question.syncKey === syncKey) continue;
    if (!chapterWrites.has(chapter._id)) chapterWrites.set(chapter._id, { chapter, rows: [] });
    chapterWrites.get(chapter._id).rows.push({ position, fields: changes.length ? { ...fields, syncKey } : { syncKey } });
  }
  for (const [subject, ordered] of subjects) {
    for (const [index, { question: entry }] of ordered.entries()) {
      const id = positionKey(subject, entry.chapter, entry.position);
      const row = saved.get(id);
      if (matches.has(row)) location(row, 'subject', id, `${displayName(subject)} / ${displayName(entry.chapter)}`,
        `Q${index + 1}`, chapterHref('subject', row));
    }
  }
  let yearWrite;
  if (archived && location(archived, 'yearwise', archiveKey, archived.paper.title, questionLabel(archived.question),
    yearwiseHref(archived.paper, archived.question.number)).length) {
    yearWrite = { _id: archiveKey, slug: archived.paper.slug, revision: paperEdit?.revision, fields };
  }
  for (const row of topicRows) {
    if (!matches.has(row)) continue;
    const { question, subject, snapshot } = row;
    const topicName = TOPIC_SUBJECTS[subject].label;
    const changes = row.placements.flatMap(({ topic, subtopic, number }) => location(row, 'topic',
      key(subject, question.topicQuestionId, topic, subtopic),
      `${topicName} / ${topicPathLabel(snapshot.chapters, `${topic}/${subtopic}`)}`, number,
      topicQuestionHref({ subject, topic, subtopic, id: question.topicQuestionId })));
    if (!changes.length) continue;
    const changed = new Set(changes);
    const edit = Object.fromEntries(Object.entries(fields).filter(([field, value]) =>
      changed.has(field) || (['answer', 'isProof'].includes(field) && !isDeepStrictEqual(question[field] ?? null, value))));
    const change = topicQuestionChange(question, question.placements, edit);
    const backingCopy = (yearWrite && yearWrite._id === archiveQuestionKey(question.datasetId, question.number))
      || chapterRows.some(copy => matches.has(copy) && copy.chapter.subject === subject
        && copy.chapter.chapter === question.assetChapter && copy.question.id === question.id);
    const local = snapshot.edits.get(question.topicQuestionId)?.fields || {};
    // Record changes supplied by the backing copy in history without turning
    // them into new Topicwise overrides.
    const inheritedFields = backingCopy ? Object.keys(change.fields || {}).filter(field => !Object.hasOwn(local, field)) : [];
    if (!topicWrites.has(subject)) topicWrites.set(subject, { snapshot, questions: [] });
    topicWrites.get(subject).questions.push({ ...change, ...(inheritedFields.length > 0 && { inheritedFields }) });
  }
  occurrences.sort((a, b) => a.title.localeCompare(b.title, 'en', { numeric: true }) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  signal?.throwIfAborted();
  const copiesImages = occurrences.some(row => row.changes.some(field =>
    ['diagram', 'ext', 'syncedAssetSource'].includes(field) || (SYNC_OPTIONS.includes(field) && /^IMG:/i.test(proposed[field]))));
  if (!validationError && copiesImages) {
    try {
      await Promise.all(collectLatexImageEntries([{ ...proposed, topicImages: true }])
        .map(asset => readQuestionExportImage(proposed.syncedAssetSource, asset)));
    } catch (error) {
      if (error.code !== 'ENOENT' && !error.message.startsWith('An image is missing')) throw error;
      validationError = 'The proposed version has a missing image. Open the update from a copy with working images.';
    }
  }
  const changedCount = occurrences.filter(row => row.changes.length).length;
  const token = digest([source, version, proposed, occurrences,
    [...chapterWrites.values()].map(({ chapter }) => [String(chapter._id), chapter.updatedAt]),
    [...topicWrites].map(([subject, { snapshot }]) => [subject, snapshot.revision]), paperEdit?.revision]);
  return {
    preview: { token, question: proposed, heading: questionHeaderLabel({ ...origin.question, paperReference: origin.reference }),
      occurrences, changedCount, validationError },
    chapterWrites, topicWrites, yearWrite,
  };
}

export async function commitQuestionSync(plan) {
  const connection = await dbConnect();
  const session = await connection.startSession();
  try {
    await session.withTransaction(async () => {
      for (const { chapter, rows } of plan.chapterWrites.values()) {
        const date = new Date(Math.max(Date.now(), (chapter.updatedAt?.getTime() || 0) + 1));
        const set = { updatedAt: date, questionSyncAt: date }, unset = {};
        for (const { position, fields } of rows) {
          for (const [field, value] of Object.entries(fields)) {
            const path = `questions.${position}.${field}`;
            if (value === null && ['acceptedOptionSets', 'acceptedNatRanges', 'syncedAssetSource'].includes(field)) unset[path] = '';
            else set[path] = value;
          }
        }
        const result = await Chapter.collection.updateOne({ _id: chapter._id, updatedAt: chapter.updatedAt ?? null },
          { $set: set, ...(Object.keys(unset).length > 0 && { $unset: unset }) }, { session });
        if (!result.matchedCount) throw new QuestionSyncConflict();
      }
      if (plan.yearWrite) {
        const { _id, slug, fields, revision } = plan.yearWrite;
        const result = await yearwiseEditsCollection().updateOne({ _id, revision: revision ?? { $exists: false } },
          { $set: { slug, fields }, $inc: { revision: 1 } }, { upsert: revision === undefined, session });
        if (!(result.modifiedCount || result.upsertedCount)) throw new QuestionSyncConflict();
      }
      for (const [subject, { snapshot, questions }] of plan.topicWrites) {
        await appendTopicEvent(subject, snapshot.sequence, { action: 'sync', scope: 'question', questions }, session);
      }
    });
  } catch (error) {
    if (error.code === 11000) throw new QuestionSyncConflict();
    throw error;
  } finally {
    await session.endSession();
  }
}
