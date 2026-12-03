export const MAX_COURSE_HTML_BYTES = 8 * 1024 * 1024;
export const MAX_OUTLINE_CHAPTERS = 200;
export const MAX_OUTLINE_TOPICS = 3000;
export const MAX_OUTLINE_TITLE = 500;

export class CourseOutlineError extends Error {}

export const cleanCourseTitle = value => String(value ?? '').normalize('NFC')
  .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '').replace(/\s+/g, ' ').trim();

export const courseTitleKey = title => cleanCourseTitle(title).normalize('NFKC').toLowerCase()
  .replace(/[‐‑‒–—−]/g, '-').replace(/\s*-\s*/g, '-');

export function outlineCounts(chapters) {
  return { chapters: chapters.length, topics: chapters.reduce((total, chapter) => total + chapter.topics.length, 0) };
}

export function formatCourseOutline(subject, chapters) {
  return [subject, ...chapters.map(({ title, topics }, index) => [
    `${index + 1}. ${title}`, ...topics.map(topic => `   - ${topic.title}`),
  ].join('\n'))].join('\n\n');
}

export function addedOutlineCounts(changes) {
  return {
    chapters: changes.filter(chapter => chapter.status === 'added').length,
    topics: changes.reduce((total, chapter) => total + chapter.topics.filter(topic => topic.status === 'added').length, 0),
  };
}

function matchRow(rows, incoming) {
  const bySource = incoming.sourceId ? rows.findIndex(row => row.sourceId === incoming.sourceId) : -1;
  const key = courseTitleKey(incoming.title);
  const byTitle = rows.findIndex(row => courseTitleKey(row.title) === key);
  if (bySource >= 0 && byTitle >= 0 && bySource !== byTitle) {
    throw new CourseOutlineError(`The title “${incoming.title}” conflicts with another saved entry.`);
  }
  return bySource >= 0 ? bySource : byTitle;
}

function updatedRow(previous, incoming) {
  return { title: incoming.title, sourceId: incoming.sourceId || previous.sourceId || '' };
}

function mergeTopics(previous, incoming) {
  const topics = [...previous];
  const changes = [];
  for (const candidate of incoming) {
    const index = matchRow(topics, candidate);
    if (index === -1) {
      topics.push(candidate);
      changes.push({ title: candidate.title, status: 'added' });
      continue;
    }
    const existing = topics[index];
    const next = updatedRow(existing, candidate);
    if (existing.title === next.title && (existing.sourceId || '') === next.sourceId) continue;
    topics[index] = next;
    changes.push({ title: next.title, status: 'updated', ...(existing.title !== next.title && { previousTitle: existing.title }) });
  }
  return { topics, changes };
}

export function mergeCourseOutline(previous, incoming) {
  const chapters = [...previous];
  const changes = [];
  for (const candidate of incoming) {
    const index = matchRow(chapters, candidate);
    if (index === -1) {
      chapters.push(candidate);
      changes.push({ title: candidate.title, status: 'added', topics: candidate.topics.map(({ title }) => ({ title, status: 'added' })) });
      continue;
    }
    const existing = chapters[index];
    const next = updatedRow(existing, candidate);
    const { topics, changes: topicChanges } = mergeTopics(existing.topics, candidate.topics);
    const chapterChanged = existing.title !== next.title || (existing.sourceId || '') !== next.sourceId;
    if (!chapterChanged && !topicChanges.length) continue;
    chapters[index] = { ...next, topics };
    changes.push({ title: next.title, status: chapterChanged ? 'updated' : 'topics-updated',
      ...(existing.title !== next.title && { previousTitle: existing.title }), topics: topicChanges });
  }
  const counts = outlineCounts(chapters);
  if (counts.chapters > MAX_OUTLINE_CHAPTERS || counts.topics > MAX_OUTLINE_TOPICS) {
    throw new CourseOutlineError(`An outline can contain up to ${MAX_OUTLINE_CHAPTERS} chapters and ${MAX_OUTLINE_TOPICS} topics.`);
  }
  return { chapters, changes, counts };
}
