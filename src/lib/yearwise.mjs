export const YEARWISE_SLUG = /^gate-(?:cs|it)-\d{4}(?:-[1-9]\d*)?$/;

export function selectYearwisePaper(papers, filters = {}) {
  const years = [...new Set(papers.map(paper => paper.year))].sort().reverse();
  const year = years.includes(filters.year) ? filters.year : years[0];
  const choices = papers.filter(paper => paper.year === year);
  const exams = [...new Set(choices.map(paper => paper.examPaper))].sort();
  const exam = exams.includes(filters.paper) ? filters.paper : exams[0];
  const sets = choices.filter(paper => paper.examPaper === exam).sort((a, b) => Number(a.setNum) - Number(b.setNum));
  const selected = sets.find(paper => paper.setNum === filters.set) ?? sets[0];
  return { years, exams, sets, selected };
}

export function yearwiseHref({ year, examPaper, setNum }, questionNumber) {
  const params = new URLSearchParams({ year, paper: examPaper });
  if (setNum) params.set('set', setNum);
  if (questionNumber !== undefined) params.set('question', String(questionNumber));
  return '/yearwise?' + params.toString();
}

export function yearwiseQuestionIndex(questions, number) {
  if (typeof number !== 'string' || !/^[1-9]\d{0,2}$/.test(number)) return -1;
  return questions.findIndex(question => question.number === Number(number));
}

export function questionLabel(question) {
  const label = question.printedLabel || question.originalLabel || String(question.number);
  return /^[0-9]/.test(label) ? 'Q' + label : label;
}

export function yearwiseAnswerLabel(question) {
  switch (question.answerStatus) {
    case 'reference':
      return 'Written response';
    case 'disputed':
      return question.answer ? 'Source key · ' + question.answer : 'Key disputed';
    case 'partial':
      return 'Available key · ' + question.answer;
    case 'edited':
      if (question.questionType === 'SUBJECTIVE') return 'Written response';
      return question.answer || 'Answer unverified';
    default:
      return question.answer || (question.referenceAnswer ? 'Written response' : 'Answer unverified');
  }
}

export function correctYearwiseOption(question, letter) {
  if ((question.answerDisposition ?? 'standard') !== 'standard' || question.manualReview || question.awardMarksToAll) return false;
  const sets = question.acceptedOptionSets;
  if (sets?.length > 1) return question.questionType === 'MCQ' && sets.some(set => set.includes(letter));
  return (sets?.[0] ?? question.correctOptions)?.includes(letter) ?? false;
}

export function toYearwiseQuestion(paper, question) {
  const id = paper.slug + '-q-' + question.number;
  return {
    ...question, id, key: id, datasetId: paper.slug,
    year: paper.year, examPaper: paper.examPaper, setNum: paper.setNum,
    assetSubject: 'yearwise', assetChapter: paper.slug,
    printedLabel: questionLabel(question),
    text: question.text,
    isProof: question.questionType === 'SUBJECTIVE',
    manualReview: question.manualReview || ['disputed', 'unverified'].includes(question.answerStatus),
    ...(question.sourceNote && question.specialNote === undefined ? { specialNote: question.sourceNote } : {}),
  };
}
