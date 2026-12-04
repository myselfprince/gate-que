import { UNCATEGORIZED_PLACEMENT } from './topic-subjects.mjs';

export function transferTopicPlacements(placements, source, destination, action) {
  if (action === 'copy') return placements.includes(destination) ? placements : [...placements, destination];
  const remaining = placements.filter(placement => placement !== source && !placement.startsWith(`${source}/`));
  if (action === 'delete') return remaining.length ? remaining : [UNCATEGORIZED_PLACEMENT];
  return remaining.includes(destination) ? remaining : [...remaining, destination];
}

export function applyTopicEvents(events, previous = { edits: new Map(), deleted: new Set(), sequence: 0 }) {
  const { sequence } = events.at(-1) || previous;
  const edits = new Map(previous.edits);
  const deleted = new Set(previous.deleted);
  for (const event of events) {
    if (event.action === 'delete') deleted.add(event.source);
    for (const question of event.questions) {
      const current = edits.get(question.id);
      const fields = Object.fromEntries(Object.entries(question.fields || {}).flatMap(([key, { after }]) =>
        question.inheritedFields?.includes(key) ? [] : [[key, after]]));
      edits.set(question.id, {
        ...current, fields: { ...current?.fields, ...fields },
        ...(question.placements && { placements: question.placements.after }),
      });
    }
  }
  return { edits, deleted, sequence };
}
