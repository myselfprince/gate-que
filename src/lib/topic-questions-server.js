import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import computerNetworks from '../../data/topicwise/computer-networks.json';
import discreteMaths from '../../data/topicwise/discrete-maths.json';
import { CN_SUBJECT } from './cn-topics.mjs';
import dbConnect from './mongodb.js';
import { DISCRETE_MATHS_SUBJECT } from './discrete-maths-topics.mjs';
import { printedPaperLabel } from './paper-reference.mjs';
import { applyYearwiseQuestionEdit, archiveQuestionKey } from './question-sync.mjs';
import { exportSubjectQuestions, subjectIndex, SubjectRevisionError } from './subject-questions-server';
import { readTopicJournal } from './topic-question-journal';
import { groupTopicQuestions, topicCatalog } from './topic-questions.mjs';
import { availableTopicChapters, TOPIC_SUBJECTS, UNCATEGORIZED_PLACEMENT } from './topic-subjects.mjs';
import { toYearwiseQuestion } from './yearwise.mjs';
import { readYearwiseEdits } from './yearwise-edits';
import { readYearwisePaper } from './yearwise-server.mjs';

const sources = new Map(Object.entries({ [CN_SUBJECT]: computerNetworks, [DISCRETE_MATHS_SUBJECT]: discreteMaths })
  .map(([subject, data]) => [subject, {
    data, assignmentRevision: createHash('sha256').update(JSON.stringify(data)).digest('hex'),
  }]));

function loadArchive(subject, source) {
  const { data } = source;
  source.archive ||= (async () => {
    const keys = new Set(Object.values(data.assignments).flatMap(row => row.archive || []));
    const slugs = [...new Set([...keys].map(key => key.split(':')[0]))];
    const papers = await Promise.all(slugs.map(readYearwisePaper));
    const questions = [];
    for (const paper of papers) {
      if (!paper) throw new Error(`A paper in the ${subject} topic index is missing.`);
      for (const record of paper.questions) {
        const key = `${paper.slug}:${record.number}`;
        if (!keys.has(key)) continue;
        const question = toYearwiseQuestion(paper, record);
        questions.push({ ...question, paperReference: {
          examPaper: paper.examPaper, year: paper.year, setNum: paper.setNum, paperSlug: paper.slug,
          number: printedPaperLabel(record.originalLabel || record.number),
          ...(data.archiveLabels?.[key] && { gateOverflowNumber: data.archiveLabels[key] }),
        } });
      }
    }
    if (questions.length !== keys.size) throw new Error(`The ${subject} topic index has an invalid paper question.`);
    return questions;
  })().catch(error => { source.archive = undefined; throw error; });
  return source.archive;
}

export const topicArchiveKey = (subject, questionId) => sources.get(subject)?.data.archiveMatches[questionId];

export async function readTopicQuestions(subject, expectedRevision) {
  const source = sources.get(subject);
  const { topics } = TOPIC_SUBJECTS[subject];
  const [index, edits, journal, archive] = await Promise.all([
    subjectIndex(subject),
    readLegacyTopicEdits(subject), readTopicJournal(subject), loadArchive(subject, source),
  ]);
  const archiveEdits = await readYearwiseEdits([...new Set(archive.map(question => question.datasetId))]);
  const revision = createHash('sha256').update(index.revision + source.assignmentRevision)
    .update(String(journal.sequence))
    .update(JSON.stringify(edits.map(({ _id, revision }) => [_id, revision])))
    .update(JSON.stringify([...archiveEdits.values()].map(({ _id, revision }) => [_id, revision]))).digest('hex');
  if (expectedRevision && revision !== expectedRevision) throw new SubjectRevisionError();
  if (source.current?.revision === revision) return source.current.result;
  const result = (async () => {
    const saved = await exportSubjectQuestions(index, 1, index.total, 'editable');
    const corrected = archive.map(question => applyYearwiseQuestionEdit({ slug: question.datasetId }, question,
      archiveEdits.get(archiveQuestionKey(question.datasetId, question.number))?.fields));
    const byId = new Map(edits.map(edit => [edit.questionId, edit]));
    for (const [id, edit] of journal.edits) {
      const legacy = byId.get(id);
      byId.set(id, { ...legacy, ...edit, fields: { ...legacy?.fields, ...edit.fields } });
    }
    const chapters = availableTopicChapters(topics, journal.deleted);
    const sections = groupTopicQuestions(saved, corrected, source.data, chapters, UNCATEGORIZED_PLACEMENT, byId);
    return { sections, chapters, topics: topicCatalog(sections, chapters), revision, sequence: journal.sequence, edits: byId };
  })();
  const snapshot = { revision, result };
  source.current = snapshot;
  try { return await result; }
  catch (error) { if (source.current === snapshot) source.current = undefined; throw error; }
}

async function readLegacyTopicEdits(subject) {
  await dbConnect();
  return mongoose.connection.db.collection('topicquestionedits').find({ subject }).sort({ _id: 1 }).toArray();
}

const browseFields = ['id', 'text', 'code', 'diagram', 'ext', 'year', 'marks', 'examPaper', 'setNum', 'subtopic', 'assetSubject',
  'assetChapter', 'exportNumber', 'printedLabel', 'paperReference', 'questionType', 'optA', 'optB', 'optC', 'optD', 'optE',
  'isCodeOptions', 'isProof', 'correctOptions', 'acceptedOptionSets', 'acceptedNatRanges', 'natAnswer', 'natRange',
  'answerDisposition', 'specialNote', 'solutionUrl', 'gateOverflowUrl', 'answer', 'referenceAnswer', 'manualReview',
  'awardMarksToAll', 'datasetId', 'placements', 'topicQuestionId', 'syncedAssetSource'];

export function browseTopicQuestion(question) {
  return Object.fromEntries(browseFields.filter(field => question[field] !== undefined).map(field => [field, question[field]]));
}
