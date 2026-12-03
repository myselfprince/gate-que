export const SUBJECT_QUESTION_BATCH = 50;
export const ALL_QUESTIONS_CHAPTER = 'All questions';
export const SUBJECT_PDF_BUNDLE = 'subject-bundle';
export const DEFAULT_PDF_MULTIPLE = 50;
export const DEFAULT_SUBJECT_QUESTION_ORDER = 'year-asc';
export const SUBJECT_QUESTION_ORDERS = Object.freeze({
  'year-asc': 'Oldest first',
  'year-desc': 'Newest first',
  chapter: 'Chapter order',
});

export function subjectExportRange(first, last, total) {
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || !Number.isSafeInteger(total)
    || first < 1 || last < first || last > total) {
    throw new Error(`Choose a start and end number between 1 and ${total}.`);
  }
  return { first, last, count: last - first + 1 };
}

export function subjectPdfRanges(total, partSize) {
  return Array.from({ length: Math.ceil(total / partSize) }, (_, index) => {
    const first = index * partSize + 1;
    return subjectExportRange(first, Math.min(total, first + partSize - 1), total);
  });
}

export function subjectPdfPlan(total, limit, { multiple = Math.min(DEFAULT_PDF_MULTIPLE, limit), customSize } = {}) {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error('Choose a subject with saved questions.');
  const custom = customSize !== undefined;
  const unit = custom ? customSize : multiple;
  if (!Number.isSafeInteger(unit) || unit < 1 || unit > limit) {
    throw new Error(`${custom ? 'Custom questions per PDF' : 'Auto split multiple'} must be a whole number from 1 to ${limit}.`);
  }
  // Pick the smallest allowed multiple that keeps the bundle near ten files.
  const partSize = custom ? unit : unit * Math.min(Math.floor(limit / unit), Math.ceil(total / (10 * unit)));
  return { partSize, parts: subjectPdfRanges(total, partSize) };
}
