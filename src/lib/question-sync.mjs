import { paperDiscussionId, printedPaperLabel } from './paper-reference.mjs';
import { questionType, storedAnswerText } from './question-answers.mjs';
import { topicImageNames } from './topic-question-edit.mjs';
import { YEARWISE_SLUG } from './yearwise.mjs';

export const SYNC_VIEWS = [
  ['dashboard', 'Dashboard'], ['subject', 'Subjectwise All Questions'],
  ['yearwise', 'Yearwise'], ['topic', 'Topicwise'],
];
export const SYNC_OPTIONS = ['optA', 'optB', 'optC', 'optD', 'optE'];
export const SYNC_KEY_PATTERN = /^(?:gate-(?:cs|it)-\d{4}(?:-[1-9]\d*)?:[1-9]\d{0,2}|chapter:[a-f0-9]{64})$/;

const textFields = ['text', 'code', ...SYNC_OPTIONS];
const answerFields = ['questionType', 'correctOptions', 'acceptedOptionSets', 'natAnswer',
  'natRange', 'acceptedNatRanges', 'answerDisposition', 'manualReview', 'specialNote'];
export const SYNC_EDIT_FIELDS = [...textFields, ...answerFields, 'isCodeOptions'];
const trimText = value => String(value ?? '').replace(/\r\n/g, '\n');
const session = value => String(value || '').trim().replace(/^Set[\s-]*/i, '');
const label = value => printedPaperLabel(value).toUpperCase();
const unprefixed = value => value.replace(/^(?:GA|CS) /, '');
const key = (...parts) => JSON.stringify(parts);

export const archiveQuestionKey = (slug, number) => slug && YEARWISE_SLUG.test(slug) && Number.isInteger(number)
  ? `${slug}:${number}` : '';

function imageNames(question) {
  return [...new Set([...topicImageNames(question), ...SYNC_OPTIONS.flatMap(field =>
    /^IMG:/i.test(question[field] || '') ? [question[field].slice(4).trim()] : [])])];
}

export function syncQuestionContent(question, location) {
  const type = questionType(question);
  const choices = type === 'MCQ' || type === 'MSQ';
  const diagrams = imageNames(question);
  return {
    ...Object.fromEntries(textFields.map(field => [field, trimText(question[field])])),
    isCodeOptions: Boolean(question.isCodeOptions),
    diagram: topicImageNames(question).join(', '),
    ext: diagrams.length ? question.ext || '.png' : '.png',
    syncedAssetSource: diagrams.length ? question.syncedAssetSource || location : null,
    questionType: type,
    correctOptions: choices ? [...(question.correctOptions || [])].sort() : [],
    acceptedOptionSets: choices ? question.acceptedOptionSets ?? null : null,
    natAnswer: type === 'NAT' ? trimText(question.natAnswer || question.answer) :
      type === 'SUBJECTIVE' ? trimText(question.natAnswer || question.answer || question.referenceAnswer) : '',
    natRange: type === 'NAT' ? question.natRange ?? null : null,
    acceptedNatRanges: type === 'NAT' ? question.acceptedNatRanges ?? null : null,
    answerDisposition: question.answerDisposition || 'standard',
    manualReview: Boolean(question.manualReview || ['disputed', 'unverified'].includes(question.answerStatus)),
    specialNote: trimText(question.specialNote ?? question.sourceNote),
  };
}

export function questionSyncFields(content) {
  return { ...content, isProof: content.questionType === 'SUBJECTIVE',
    answer: content.questionType === 'SUBJECTIVE' ? content.natAnswer : '' };
}

export function changedSyncFields(before, after) {
  return Object.keys(after).filter(field => JSON.stringify(before[field]) !== JSON.stringify(after[field]));
}

export function applyYearwiseQuestionEdit(paper, question, fields) {
  if (!fields) return question;
  const result = { ...question, ...fields };
  for (const field of ['acceptedOptionSets', 'acceptedNatRanges']) {
    if (result[field] === null) delete result[field];
  }
  const answer = storedAnswerText({ ...result, datasetId: paper.slug });
  return { ...result, answer: result.questionType === 'SUBJECTIVE' ? result.natAnswer : answer, answerStatus: 'edited' };
}

export function buildSyncArchive(papers) {
  const rows = new Map(), byYear = new Map();
  for (const paper of papers) {
    const questions = paper.questions.map(question => {
      const archiveKey = archiveQuestionKey(paper.slug, question.number);
      const number = label(question.originalLabel || question.number);
      const discussions = [question.gateOverflowUrl, ...(question.gateOverflowKey || []).map(item => item.url)]
        .map(paperDiscussionId).filter(Boolean);
      const row = { archiveKey, paper, question, number, discussions };
      rows.set(archiveKey, row);
      return row;
    });
    const year = key(paper.examPaper, paper.year);
    byYear.set(year, [...(byYear.get(year) || []), ...questions]);
  }
  return {
    rows,
    find(question, reference, mappedKey) {
      const direct = [mappedKey, question.syncKey, archiveQuestionKey(question.datasetId, question.number)]
        .find(value => rows.has(value));
      if (direct) return direct;
      const record = reference || question;
      const set = session(record.setNum);
      const candidates = (byYear.get(key(record.examPaper || 'CS', String(record.year))) || [])
        .filter(row => (!reference?.paperSlug || row.paper.slug === reference.paperSlug)
          && (!set || set === (row.paper.setNum || '1')));
      const number = label(reference?.number || question.paperQuestionNumber);
      const matches = number ? candidates.filter(row => row.number === number
        || (!number.includes(' ') && unprefixed(row.number) === number)) : candidates;
      const discussion = paperDiscussionId(question.gateOverflowUrl);
      const linked = discussion && matches.filter(row => row.discussions.includes(discussion));
      if (linked?.length === 1) return linked[0].archiveKey;
      return number && matches.length === 1 ? matches[0].archiveKey : '';
    },
  };
}

export function describeSyncCopy(question, reference, archiveKey, location) {
  const record = reference || question;
  const year = String(record.year || '').trim();
  const exam = record.examPaper || 'CS';
  const set = session(record.setNum);
  const number = label(reference?.number || question.paperQuestionNumber);
  const discussion = paperDiscussionId(question.gateOverflowUrl);
  const source = question.source;
  const images = imageNames(question);
  const stem = trimText(question.text).normalize('NFC').replace(/\s+/g, ' ').trim();
  const sameContent = stem && key(stem, trimText(question.code),
    SYNC_OPTIONS.map(field => trimText(question[field]).trim()).filter(Boolean).sort(), images,
    images.length ? question.syncedAssetSource || location : null);
  return {
    archiveKey, year, exam, set, number,
    keys: [
      question.syncKey && key('sync', question.syncKey),
      question.id && key('id', question.id),
      source?.file && source.questionNumber && key('source', source.file, source.questionNumber),
      discussion && key('discussion', discussion),
      reference?.gateOverflowNumber && key('gateoverflow', exam, year, set || '1', reference.gateOverflowNumber),
      number && year && key('paper', exam, year, set || '1', number),
      sameContent && key('content', sameContent),
    ].filter(Boolean),
  };
}

function compatibleCopies(left, right) {
  if (left.archiveKey && right.archiveKey) return left.archiveKey === right.archiveKey;
  const numbersAgree = left.number === right.number || ((!left.number.includes(' ') || !right.number.includes(' '))
    && unprefixed(left.number) === unprefixed(right.number));
  return left.exam === right.exam && (!left.year || !right.year || left.year === right.year)
    && (!left.set || !right.set || left.set === right.set)
    && (!left.number || !right.number || numbersAgree);
}

export function matchSyncCopies(origin, candidates) {
  const matches = new Set([origin]);
  const keys = new Set(origin.identity.keys);
  let archiveKey = origin.identity.archiveKey;
  let remaining = candidates.filter(row => row !== origin);
  // Follow old IDs and source references through additional copies, checking that
  // each expansion still points to a single exam question.
  while (remaining.length) {
    const next = remaining.filter(row => compatibleCopies(origin.identity, row.identity)
      && (!archiveKey || !row.identity.archiveKey || row.identity.archiveKey === archiveKey)
      && ((archiveKey && row.identity.archiveKey === archiveKey) || row.identity.keys.some(match => keys.has(match))));
    if (!next.length) break;
    const papers = new Set(next.map(row => row.identity.archiveKey).filter(Boolean));
    const known = [...matches, ...next].map(row => row.identity);
    if (papers.size > 1 || (!archiveKey && !papers.size && known.some(left => known.some(right => !compatibleCopies(left, right))))) {
      throw new Error('These copies point to multiple exam questions. Start from a question with a confirmed paper and set.');
    }
    archiveKey ||= papers.values().next().value || '';
    for (const row of next) {
      matches.add(row);
      for (const match of row.identity.keys) keys.add(match);
    }
    remaining = remaining.filter(row => !matches.has(row));
  }
  return { matches, archiveKey };
}
