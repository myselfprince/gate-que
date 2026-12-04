import { questionType, storedAnswerText } from './question-answers.mjs';
import { transferTopicPlacements } from './topic-placements.mjs';

export const TOPIC_EDIT_FIELDS = ['text', 'code', 'marks', 'diagram', 'optA', 'optB', 'optC', 'optD', 'optE',
  'isCodeOptions', 'questionType', 'isProof', 'correctOptions', 'natAnswer', 'natRange', 'acceptedOptionSets',
  'acceptedNatRanges', 'answer', 'referenceAnswer', 'answerDisposition', 'manualReview', 'specialNote',
  'solutionUrl', 'gateOverflowUrl'];
export const TOPIC_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const TOPIC_IMAGE_MAX_FILES = 4;
export const TOPIC_UPLOAD_PATTERN = /^topic-upload-([a-f0-9]{64})$/;
export const PENDING_TOPIC_IMAGE = /^pending-topic-image-\d+$/;
export const topicImageNames = question => (question.diagram || '').split(',').map(name => name.trim()).filter(Boolean);

export function topicAnswerText(question) {
  return storedAnswerText(question) || (questionType(question) === 'SUBJECTIVE' ? question.answer || question.referenceAnswer || '' : '');
}

export function topicAnswerStatus(question) {
  if (question.answerDisposition === 'disputed') return 'review';
  return topicAnswerText(question) ? 'answered' : 'missing';
}

export function changeTopicPlacements(placements, source, destination, action) {
  if (action === 'edit') return placements;
  if (placements.includes(destination)) throw new Error('This question is already in the selected subtopic.');
  return transferTopicPlacements(placements, source, destination, action);
}

export function applyTopicFields(question, fields) {
  const result = { ...question, ...fields };
  for (const field of ['acceptedOptionSets', 'acceptedNatRanges']) {
    if (result[field] === null) delete result[field];
  }
  return result;
}

export function changeTopicDiagram(question, index, name) {
  const names = topicImageNames(question);
  const original = names[index];
  names.splice(index, 1, ...(name ? [name] : []));
  const patch = { diagram: names.join(', ') };
  for (const field of ['text', 'optA', 'optB', 'optC', 'optD', 'optE']) {
    const value = question[field];
    if (!value) continue;
    if (/^IMG:/i.test(value) && value.slice(4).trim() === original) patch[field] = name ? `IMG:${name}` : '';
    else if (!name) patch[field] = value.replace(/\[DIAGRAM_PLACEHOLDER\]|\[(IMG|MATH)_(\d+)\]/g, (token, type, number) => {
      const position = type ? Number(number) - 1 : 0;
      if (position === index) return '';
      return position > index ? `[${type}_${position}]` : token;
    });
  }
  return patch;
}
