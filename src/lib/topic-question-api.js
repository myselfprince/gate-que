import { jsonError, unexpectedError, ValidationError } from './api-utils';
import { SubjectRevisionError } from './subject-questions-server';
import { TOPIC_SUBJECTS, topicSelection } from './topic-subjects.mjs';

export function readTopicSubject(subject) {
  if (typeof subject !== 'string' || !Object.hasOwn(TOPIC_SUBJECTS, subject)) throw new ValidationError('Choose a subject from the list.');
  return TOPIC_SUBJECTS[subject];
}

export function readTopicSelection(topics, topic, subtopic) {
  const selection = topicSelection(topics, topic, subtopic);
  if (!selection) throw new ValidationError('Choose a chapter and subtopic from the list.');
  return selection;
}

export function requireTopicRevision(revision, message = 'Reload the topics before making changes.') {
  if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw new ValidationError(message);
}

export function handleTopicError(error) {
  if (error instanceof ValidationError) return jsonError(error.message, 422);
  if (error instanceof SubjectRevisionError) return jsonError(error.message, 409);
  console.error('Topic-wise questions:', error);
  return unexpectedError();
}
