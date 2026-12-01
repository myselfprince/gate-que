import { questionPaperReference } from './paper-reference.mjs';

export const QUESTION_LOAD_OPTIONS = [10, 25, 50, 100, 'all'];
export const CHAPTER_LOAD_BATCH = 50;

export const chapterQuestionYear = question => String(questionPaperReference(question)?.year || question.year || '');

export function chapterQuestionOrder(questions, order) {
  const numbered = questions.map((question, index) => ({ question, index }));
  if (order === 'chapter') return numbered;
  const year = q => !q.isBlank && /^(?:19|20)\d{2}$/.test(chapterQuestionYear(q)) ? Number(chapterQuestionYear(q)) : 0;
  const direction = order === 'year-asc' ? 1 : -1;
  return numbered.map(item => ({ ...item, year: year(item.question) }))
    .sort((a, b) => a.year && b.year ? (a.year - b.year) * direction : Number(Boolean(b.year)) - Number(Boolean(a.year)));
}

export async function loadChapterPages(readPage, { offset = 0, count = Infinity, expectedRevision } = {}) {
  let result = null;
  do {
    const received = result?.questions.length || 0;
    const next = await readPage(offset + received, Math.min(CHAPTER_LOAD_BATCH, count - received));
    if (!next && !result && expectedRevision === undefined) return null;
    if (!next || (expectedRevision !== undefined && next.updatedAt !== expectedRevision)
      || (result && (next.updatedAt !== result.updatedAt || next.totalQuestions !== result.totalQuestions))) {
      throw new Error('This chapter changed in the database. Reload the chapter before loading more.');
    }
    if (!Array.isArray(next.questions) || (!next.questions.length && offset + received < next.totalQuestions)) {
      throw new Error('Could not load the requested questions.');
    }
    result ||= { ...next, questions: [] };
    result.questions.push(...next.questions);
  } while (result.questions.length < count && offset + result.questions.length < result.totalQuestions);
  return result;
}

export function chapterQuestionWindow(searchParams) {
  const rawLimit = searchParams.get('limit');
  const limit = rawLimit === null || rawLimit === 'all' ? null : Number(rawLimit);
  const offset = Number(searchParams.get('offset') ?? 0);
  if ((limit !== null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000))
    || !Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Choose a question count between 1 and 1000, or all, and a valid offset.');
  }
  return { limit, offset };
}

// Replace the loaded prefix while keeping every question outside that prefix.
export function mergeLoadedChapter(existing, { questions, lockCount }, loadedCount) {
  if (!Number.isSafeInteger(loadedCount) || loadedCount < 0 || loadedCount > existing.questions.length) {
    throw new Error('The loaded question range is invalid. Reload the chapter before saving.');
  }
  const mergedQuestions = [...questions, ...existing.questions.slice(loadedCount)];
  if (mergedQuestions.length > 1000) throw new Error('A maximum of 1000 questions is allowed.');
  return {
    questions: mergedQuestions,
    lockCount: existing.lockCount > loadedCount
      ? existing.lockCount + questions.length - loadedCount
      : lockCount,
  };
}
