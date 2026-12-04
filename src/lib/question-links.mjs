import { questionFingerprint } from './chapter-sync.mjs';

export const QUESTION_PAGES = {
  dashboard: { path: '/', title: 'Dashboard' },
  subject: { path: '/subjectwiseallque', title: 'Subjectwise All Questions' },
  yearwise: { path: '/yearwise', title: 'Yearwise' },
  topic: { path: '/topicwise', title: 'Topicwise' },
};

const chapterId = question => typeof question.id === 'string' || typeof question.id === 'number'
  ? String(question.id) : '';

// The fallback for old records without a unique ID uses their saved content.
// Use the same fields on full chapters and on the Subjectwise projections.
const chapterFingerprint = question => questionFingerprint({
  content: ['text', 'code', 'diagram', 'ext', 'optA', 'optB', 'optC', 'optD', 'optE', 'year', 'examPaper',
    'setNum', 'paperQuestionNumber', 'marks', 'questionType', 'natAnswer', 'answerDisposition', 'specialNote']
    .map(field => String(question[field] ?? '')),
  correctOptions: question.correctOptions ?? [],
  acceptedOptionSets: question.acceptedOptionSets ?? [],
  acceptedNatRanges: question.acceptedNatRanges ?? [],
  range: question.natRange ? [question.natRange.min, question.natRange.max] : null,
  asset: question.syncedAssetSource ? [question.syncedAssetSource.subject, question.syncedAssetSource.chapter] : null,
});

export function chapterQuestionHref(view, { subject, chapter, position }, question, guarded = question.linkRequiresFingerprint) {
  const id = chapterId(question);
  const params = new URLSearchParams({ subject, chapter, question: id,
    at: String(position), match: chapterFingerprint(question) });
  if (!id || guarded) params.set('exact', '1');
  return QUESTION_PAGES[view].path + '?' + params.toString();
}

export function readChapterQuestionLink(params) {
  const id = params.get('question');
  const at = params.get('at');
  const fingerprint = params.get('match');
  const exact = params.get('exact') === '1';
  if (id === null || id.length > 150 || /[\u0000-\u001f]/.test(id)
    || (at !== null && (!/^\d+$/.test(at) || !Number.isSafeInteger(Number(at))))
    || (fingerprint !== null && !/^[a-z0-9]{1,12}$/.test(fingerprint))
    || ((!id || exact) && !fingerprint)) return null;
  return { id, position: at === null ? null : Number(at), fingerprint, exact };
}

export function findChapterQuestionLink(questions, link) {
  const copies = questions.flatMap((question, position) => question && !question.isBlank && chapterId(question) === link.id
    ? [{ question, position }] : []);
  if (link.id && !link.exact && copies.length === 1) return copies[0];
  if (!link.fingerprint) return null;
  const matches = copies.filter(({ question }) => chapterFingerprint(question) === link.fingerprint);
  return matches.find(({ position }) => position === link.position) ?? (matches.length === 1 ? matches[0] : null);
}

// Each caller binds the saved row as $$question. Stop after the second match.
export const chapterLinkRequiresFingerprint = {
  $gt: [{ $size: { $filter: {
    input: { $ifNull: ['$questions', []] }, as: 'copy', cond: { $eq: ['$$copy.id', '$$question.id'] }, limit: 2,
  } } }, 1],
};

export function topicQuestionHref({ subject, topic, subtopic, id }) {
  return QUESTION_PAGES.topic.path + '?' + new URLSearchParams({ subject, topic, subtopic, question: id });
}

export function findTopicQuestionPlacements(sections, id) {
  return [...sections].flatMap(([topic, questions]) => questions
    .filter(question => question.topicQuestionId === id)
    .map(question => ({ topic, subtopic: question.subtopic, question })));
}

export function isQuestionLink(path, params) {
  return params.has('question') && Object.values(QUESTION_PAGES).some(page => page.path === path);
}

export function questionLoginDestination(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('/') || /[\\\u0000-\u0020]/.test(value)) return '/';
  try {
    const base = 'https://workspace.invalid';
    const url = new URL(value, base);
    return url.origin === base && isQuestionLink(url.pathname, url.searchParams) ? url.pathname + url.search : '/';
  } catch { return '/'; }
}

export function questionLoginHref(path) {
  const destination = questionLoginDestination(path);
  return destination === '/' ? '/login' : '/login?' + new URLSearchParams({ next: destination });
}
