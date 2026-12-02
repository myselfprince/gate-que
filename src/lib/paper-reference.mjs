import { questionType } from './question-answers.mjs';

export const paperDiscussionId = value => typeof value === 'string'
  ? value.match(/^https:\/\/(?:www\.)?gateoverflow\.in\/(?:questions?\/)?([1-9]\d+)(?=[/?#]|$)/i)?.[1] || '' : '';

export function printedPaperLabel(value) {
  const text = String(value ?? '').trim();
  const composite = text.match(/^(Q\d{1,3})\s+\(CS Q\d{1,3}\)$/i);
  if (composite) return composite[1].toUpperCase();
  if (/^(?:CS|GA) Q\d{1,3}$/i.test(text)) return text.toUpperCase();
  const label = text.replace(/^Q[.\s]*/i, '');
  if (!/^\d{1,3}(?:[.\-]\d{1,3})?(?:\([a-zivx]+\)|-?(?:[a-z]|[ivx]{2,5}))?$/i.test(label)) return '';
  return 'Q' + label.replace(/^0+(?=\d)/, '');
}

export function questionPaperReference(question) {
  if (question.isBlank) return null;
  if (question.paperReference) return question.paperReference;
  const number = printedPaperLabel(question.paperQuestionNumber);
  if (!number || !/^(?:19|20)\d{2}$/.test(String(question.year))) return null;
  return { examPaper: question.examPaper || 'CS', year: String(question.year), setNum: question.setNum || '', number };
}

export function questionExamLabel(question) {
  const paper = questionPaperReference(question) || question;
  return `GATE ${paper.examPaper || 'CS'} ${paper.year || ''}`.trim() + (paper.setNum ? ` (Set-${paper.setNum})` : '');
}

export function questionHeaderLabel(question) {
  const reference = questionPaperReference(question);
  const paper = reference || question;
  const exam = `GATE ${paper.examPaper || 'CS'} ${paper.year || ''}`.trim();
  const marks = String(question.marks ?? '').trim();
  const markLabel = marks && `${marks} ${marks === '1' ? 'Mark' : 'Marks'}`;
  const type = !question.isBlank && questionType(question);
  const number = (reference?.number || reference?.gateOverflowNumber)?.replace(/^(?:CS|GA) /, '');
  const setNum = String(paper.setNum || question.setNum || '').trim().replace(/^Set[\s-]+/i, '') || (number ? '1' : '');
  const heading = [exam, markLabel, type].filter(Boolean).join(' | ');
  return [`[${heading}]`, number, setNum && `Set ${setNum}`].filter(Boolean).join(' · ');
}

export function questionPaperNumberLabel(question) {
  const reference = questionPaperReference(question);
  if (!reference) return '';
  const { number, gateOverflowNumber } = reference;
  const print = number ? 'Paper ' + number : '';
  const sameNumber = number?.replace(/^(?:CS|GA) /, '') === gateOverflowNumber?.replace(/^(?:CS|GA) /, '');
  const go = gateOverflowNumber && !sameNumber ? 'GateOverflow ' + gateOverflowNumber : '';
  return [print, go].filter(Boolean).join(' | ');
}
