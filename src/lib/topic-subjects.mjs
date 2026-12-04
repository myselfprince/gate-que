import { CN_SUBJECT, CN_TOPICS } from './cn-topics.mjs';
import { DISCRETE_MATHS_SUBJECT, DISCRETE_MATHS_TOPICS } from './discrete-maths-topics.mjs';

export const TOPIC_YEAR_ORDER = {
  'year-asc': 'Oldest first',
  'year-desc': 'Newest first',
};

export const DEFAULT_TOPIC_SUBJECT = CN_SUBJECT;
export const UNCATEGORIZED_TOPIC = 'uncategorized';
export const UNCATEGORIZED_PLACEMENT = `${UNCATEGORIZED_TOPIC}/unassigned`;
export const GENERAL_SUBTOPIC = 'general';

function workspaceTopics(topics) {
  return [...topics.map(topic => ({ ...topic, subtopics: { ...topic.subtopics, [GENERAL_SUBTOPIC]: 'General' } })),
    { id: UNCATEGORIZED_TOPIC, title: 'Uncategorized', subtopics: { unassigned: 'Uncategorized' } }];
}

export const TOPIC_SUBJECTS = {
  [DISCRETE_MATHS_SUBJECT]: {
    label: 'Discrete Maths', topics: workspaceTopics(DISCRETE_MATHS_TOPICS), downloadPrefix: 'Discrete-Maths',
  },
  [CN_SUBJECT]: {
    label: 'Computer Networks', topics: workspaceTopics(CN_TOPICS), downloadPrefix: 'CN',
  },
};

export function topicSelection(topics, topicId, subtopicId) {
  const topic = topics.find(({ id }) => id === topicId);
  if (!topic || typeof subtopicId !== 'string' || (subtopicId && !Object.hasOwn(topic.subtopics, subtopicId))) return null;
  return { topic, subtopicId, title: subtopicId ? topic.subtopics[subtopicId] : topic.title };
}

export function topicPath(selection) {
  return selection.subtopicId ? `${selection.topic.id}/${selection.subtopicId}` : selection.topic.id;
}

export function topicPathLabel(topics, path) {
  const [id, subtopic] = path.split('/');
  const topic = topics.find(item => item.id === id);
  if (!topic) return path;
  const name = topic.subtopics[subtopic];
  return name && name !== topic.title ? `${topic.title} / ${name}` : topic.title;
}

export function availableTopicChapters(topics, deleted) {
  return topics.filter(topic => !deleted.has(topic.id)).map(topic => ({ ...topic,
    subtopics: Object.fromEntries(Object.entries(topic.subtopics).filter(([id]) => !deleted.has(`${topic.id}/${id}`))),
  }));
}
