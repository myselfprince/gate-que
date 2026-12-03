import { CN_TOPICS } from './cn-topics.mjs';
import { chapterQuestionOrder, chapterQuestionYear } from './chapter-loading.mjs';
import { printedPaperLabel, questionPaperReference } from './paper-reference.mjs';

const other = 'misc/review';
const numberOrder = new Intl.Collator('en', { numeric: true });
const paperKey = ({ examPaper = 'CS', year, setNum, number }) => JSON.stringify([
  examPaper, String(year), String(setNum || 1).replace(/^Set[\s-]*/i, ''), printedPaperLabel(number).replace(/^(?:CS|GA) /, ''),
]);

function paperKeys(question) {
  const reference = questionPaperReference(question);
  if (!reference) return [];
  return [reference.number, reference.gateOverflowNumber, ...(!question.datasetId ? [] :
    (question.gateOverflowKey || []).map(row => row.question))].filter(Boolean).map(number => paperKey({ ...reference, number }));
}

export function groupTopicQuestions(saved, archive, data) {
  const savedTopics = new Map();
  const archiveTopics = new Map();
  for (const [topic, assignments] of Object.entries(data.assignments)) {
    for (const id of assignments.saved || []) savedTopics.set(id, topic);
    for (const id of assignments.archive || []) archiveTopics.set(id, topic);
  }

  const byPaper = new Map();
  const rows = new Map();
  const put = (question, topic) => rows.set(question.id, { question, topic });
  for (const question of archive) {
    const id = `${question.datasetId}:${question.number}`;
    for (const key of paperKeys(question)) {
      if (!byPaper.has(key)) byPaper.set(key, id);
      else if (byPaper.get(key) !== id) byPaper.set(key, null);
    }
    put(question, archiveTopics.get(id));
  }

  const archiveById = new Map(archive.map(question => [`${question.datasetId}:${question.number}`, question]));
  const accepted = new Set();
  for (const question of saved) {
    const keys = paperKeys(question);
    const archiveMatches = [...new Set(keys.map(key => byPaper.get(key)).filter(Boolean))];
    const match = data.archiveMatches[question.id] || (archiveMatches.length === 1 ? archiveMatches[0] : null);
    const original = archiveById.get(match);
    const reference = questionPaperReference(question);
    const paperId = original?.id || (reference && paperKey({ ...reference, number: reference.number || reference.gateOverflowNumber }));
    if (paperId && accepted.has(paperId)) continue;
    if (paperId) accepted.add(paperId);
    if (original) rows.delete(original.id);
    // Keep the editor version, with the original paper identity for matched copies.
    const content = original && !reference ? { ...question, paperReference: original.paperReference } : question;
    put(content, savedTopics.get(question.id) || archiveTopics.get(match) || other);
  }

  const sections = new Map(CN_TOPICS.map(topic => [topic.id, []]));
  for (const { question, topic } of rows.values()) {
    const [id, subtopic] = topic.split('/');
    sections.get(id).push({ ...question, subtopic });
  }
  return sections;
}

export function topicCatalog(sections) {
  return CN_TOPICS.map(topic => {
    const questions = sections.get(topic.id);
    const counts = {};
    for (const { subtopic } of questions) counts[subtopic] = (counts[subtopic] || 0) + 1;
    return {
      id: topic.id, title: topic.title, count: questions.length,
      subtopics: Object.entries(topic.subtopics).map(([id, title]) => ({ id, title, count: counts[id] || 0 })),
    };
  });
}

export function orderedTopicQuestions(questions, order, subtopicId) {
  const selected = questions.filter(question => !subtopicId || question.subtopic === subtopicId).map(question => {
    const year = chapterQuestionYear(question).trim();
    const paperReference = question.paperReference;
    return { ...question, year: /^(?:19|20)\d{2}$/.test(year) ? year : '',
      ...(paperReference && { paperReference: { ...paperReference, year } }) };
  });
  selected.sort((a, b) => {
    const left = questionPaperReference(a) || a;
    const right = questionPaperReference(b) || b;
    return numberOrder.compare(left.examPaper || 'CS', right.examPaper || 'CS')
      || numberOrder.compare(left.setNum || '1', right.setNum || '1')
      || numberOrder.compare(left.number || left.gateOverflowNumber || '', right.number || right.gateOverflowNumber || '')
      || numberOrder.compare(a.id, b.id);
  });
  return chapterQuestionOrder(selected, order).map(({ question }, index) => ({
    ...question, exportNumber: String(index + 1), printedLabel: `Q${index + 1}`,
  }));
}
