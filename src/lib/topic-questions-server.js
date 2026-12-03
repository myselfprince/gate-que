import { createHash } from 'node:crypto';
import data from '../../data/topicwise/computer-networks.json';
import { CN_SUBJECT } from './cn-topics.mjs';
import { printedPaperLabel } from './paper-reference.mjs';
import { exportSubjectQuestions, subjectIndex, SubjectRevisionError } from './subject-questions-server';
import { groupTopicQuestions, topicCatalog } from './topic-questions.mjs';
import { toYearwiseQuestion } from './yearwise.mjs';
import { readYearwisePaper } from './yearwise-server.mjs';

const assignmentRevision = createHash('sha256').update(JSON.stringify(data)).digest('hex');
let archivePromise;
let current;

function loadArchive() {
  archivePromise ||= (async () => {
    const keys = new Set(Object.values(data.assignments).flatMap(row => row.archive || []));
    const slugs = [...new Set([...keys].map(key => key.split(':')[0]))];
    const papers = await Promise.all(slugs.map(readYearwisePaper));
    const questions = [];
    for (const paper of papers) {
      if (!paper) throw new Error('A paper in the Computer Networks topic index is missing.');
      for (const record of paper.questions) {
        if (!keys.has(`${paper.slug}:${record.number}`)) continue;
        const question = toYearwiseQuestion(paper, record);
        questions.push({ ...question, paperReference: {
          examPaper: paper.examPaper, year: paper.year, setNum: paper.setNum, paperSlug: paper.slug,
          number: printedPaperLabel(record.originalLabel || record.number),
        } });
      }
    }
    if (questions.length !== keys.size) throw new Error('The Computer Networks topic index has an invalid paper question.');
    return questions;
  })().catch(error => { archivePromise = undefined; throw error; });
  return archivePromise;
}

export async function readTopicQuestions(expectedRevision) {
  const index = await subjectIndex(CN_SUBJECT);
  const revision = createHash('sha256').update(index.revision + assignmentRevision).digest('hex');
  if (expectedRevision && revision !== expectedRevision) throw new SubjectRevisionError();
  if (current?.revision === revision) return current.result;
  const result = (async () => {
    const [saved, archive] = await Promise.all([
      exportSubjectQuestions(index, 1, index.total, 'editable'), loadArchive(),
    ]);
    const sections = groupTopicQuestions(saved, archive, data);
    return { sections, topics: topicCatalog(sections), revision };
  })();
  const snapshot = { revision, result };
  current = snapshot;
  try { return await result; }
  catch (error) { if (current === snapshot) current = undefined; throw error; }
}

const browseFields = ['id', 'text', 'code', 'diagram', 'ext', 'year', 'marks', 'examPaper', 'setNum', 'subtopic', 'assetSubject',
  'assetChapter', 'exportNumber', 'printedLabel', 'paperReference', 'questionType', 'optA', 'optB', 'optC', 'optD', 'optE',
  'isCodeOptions', 'isProof', 'correctOptions', 'acceptedOptionSets', 'acceptedNatRanges', 'natAnswer', 'natRange',
  'answerDisposition', 'specialNote', 'solutionUrl', 'gateOverflowUrl', 'answer'];

export function browseTopicQuestion(question) {
  return Object.fromEntries(browseFields.filter(field => question[field] !== undefined).map(field => [field, question[field]]));
}
