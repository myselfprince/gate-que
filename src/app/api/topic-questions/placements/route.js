import { NextResponse } from 'next/server';
import { parseJson, rateLimit, requireMutationAccess, ValidationError } from '@/lib/api-utils';
import { SubjectRevisionError } from '@/lib/subject-questions-server';
import { handleTopicError, readTopicSelection, readTopicSubject, requireTopicRevision } from '@/lib/topic-question-api';
import { appendTopicEvent, topicQuestionChange } from '@/lib/topic-question-journal';
import { readTopicQuestions } from '@/lib/topic-questions-server';
import { transferTopicPlacements } from '@/lib/topic-placements.mjs';
import { topicPath, UNCATEGORIZED_PLACEMENT, UNCATEGORIZED_TOPIC } from '@/lib/topic-subjects.mjs';

export const runtime = 'nodejs';

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'topic-question-placements', { limit: 45, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const { subject, topic, subtopic, destination, action, id, revision } = await parseJson(request, 4096) || {};
    requireTopicRevision(revision);
    readTopicSubject(subject);
    if (!['move', 'copy', 'delete'].includes(action)) throw new ValidationError('Choose a topic action.');
    if (id !== undefined && (action !== 'copy' || typeof id !== 'string' || !id || id.length > 150 || !subtopic)) {
      throw new ValidationError('Choose a question from the current subtopic.');
    }
    const { sections, chapters, sequence } = await readTopicQuestions(subject, revision);
    const source = readTopicSelection(chapters, topic, subtopic);
    const sourceKey = topicPath(source);
    const deleting = action === 'delete';
    if (deleting && topic === UNCATEGORIZED_TOPIC) throw new ValidationError('Uncategorized is available for questions without a topic.');
    const target = deleting ? null : readTopicSelection(chapters, destination?.topic, destination?.subtopic);
    const targetKey = target && topicPath(target);
    if (target && (!target.subtopicId || sourceKey === targetKey || (!subtopic && topic === target.topic.id))) {
      throw new ValidationError('Choose a different destination subtopic.');
    }
    const byId = new Map();
    for (const question of sections.get(topic)) {
      if (subtopic && subtopic !== question.subtopic) continue;
      if (id !== undefined && id !== question.id) continue;
      byId.set(question.topicQuestionId, question);
    }
    if (id !== undefined && !byId.size) throw new SubjectRevisionError();
    const questions = [];
    for (const question of byId.values()) {
      const placements = transferTopicPlacements(question.placements, sourceKey, targetKey, action);
      if (placements !== question.placements) questions.push(topicQuestionChange(question, placements));
    }
    const skipped = byId.size - questions.length;
    const uncategorized = deleting ? questions.filter(question => question.placements.after.includes(UNCATEGORIZED_PLACEMENT)
      && !question.placements.before.includes(UNCATEGORIZED_PLACEMENT)).length : 0;
    if (deleting || questions.length) await appendTopicEvent(subject, sequence, {
      action, scope: id === undefined ? 'topic' : 'question', source: sourceKey, ...(targetKey && { destination: targetKey }),
      questions, ...(skipped && { skipped }), ...(deleting && { uncategorized }),
    });
    return NextResponse.json({ changed: questions.length, skipped, uncategorized, title: source.title,
      destination: target && { topic: target.topic.id, subtopic: target.subtopicId, title: target.title },
    });
  } catch (error) { return handleTopicError(error); }
}
