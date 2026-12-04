import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { paperDiscussionId, printedPaperLabel } from './paper-reference.mjs';
import { readYearwiseArchive } from './yearwise-server.mjs';
import { questionContentHash } from './topic-answers.mjs';
import { reconcileQuestionExamMetadata } from './question-exam-metadata.mjs';
import { latexSegments } from './latex-segments.mjs';

const readJson = async (...parts) => JSON.parse(await readFile(path.join(process.cwd(), 'data', ...parts), 'utf8'));
const letters = ['A', 'B', 'C', 'D', 'E'];
const key = (...values) => JSON.stringify(values);
const samePaper = (a, b) => a.examPaper === b.examPaper && a.year === b.year && a.setNum === b.setNum;
const referenceKey = reference => key(reference.examPaper, reference.year, reference.setNum, reference.number || reference.gateOverflowNumber);
const setNumber = value => String(value || '').match(/\d+/)?.[0] || '';
const append = (map, id, row) => {
  if (!id) return;
  if (!map.has(id)) map.set(id, []);
  map.get(id).push(row);
};
const unique = rows => {
  const distinct = new Map(rows.map(row => [referenceKey(row), row]));
  return distinct.size === 1 ? distinct.values().next().value : null;
};

function normalized(value) {
  return (String(value || '').normalize('NFKC')
    .replace(/^\s*(?:common data for|statement for linked answer)\s+[^:\n]{1,75}:\s*/i, '')
    .replace(/\[(?:IMG_\d+|MATH_\d+|CODE|DIAGRAM_PLACEHOLDER)\]/gi, ' ')
    .replace(/\\(?:left|right|displaystyle|textstyle)\b/g, '')
    .replace(/\\(?:begin|end)\{(?:array|aligned|matrix|[bpvBV]matrix|cases)\}(?:\{[lcr| ]+\})?/g, ' ')
    .replace(/\\(?:mathrm|texttt|text|mathbf)\s*\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:rightarrow|to)\b/g, '→').replace(/\\(?:mid|vert)\b/g, '|')
    .replace(/([A-Za-z])_\{?([A-Za-z0-9])\}?/g, '$1$2')
    .replace(/\\(b?mod)\s*/g, ' mod ').replace(/\\[,;! ]/g, ' ')
    .replace(/acknowledgements/gi, 'acknowledgments').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
    .toLowerCase().match(/[\p{L}\p{N}]+(?:\.\d+)*|[+*/=<>!%]|-(?=\s*\d)/gu) || []).join(' ');
}

function evidence(question) {
  const text = normalized(question.text);
  const words = text.split(' ');
  const pairs = new Set(words.slice(1).map((word, i) => words[i] + ' ' + word));
  const options = new Set(letters.map(letter => question['opt' + letter])
    .filter(option => typeof option === 'string' && !/^IMG:/i.test(option)).map(normalized).filter(Boolean));
  return { text, words, pairs, options, code: String(question.code || '').replace(/\s+/g, ''),
    numbers: text.match(/\b\d+(?:\.\d+)*\b/g)?.join(' ') || '',
    conditions: words.filter(word => /^(?:not|no|least|most|minimal|maximal|minimum|maximum|true|false|except|without)$/.test(word)).join(' '),
    figure: Boolean(question.diagram || /\[(?:IMG|MATH)_|\[DIAGRAM_PLACEHOLDER\]/i.test(question.text || '')),
  };
}

function overlap(left, right) {
  let count = 0;
  for (const item of left) if (right.has(item)) count++;
  return count;
}

function bodyMatch(a, b) {
  if (a.code && b.code && a.code !== b.code) return 0;
  const shared = overlap(a.options, b.options);
  const confirmsOptions = shared >= Math.max(2, Math.ceil(Math.min(a.options.size, b.options.size) * .75));
  const confirmsCode = a.code.length >= 15 && a.code === b.code;
  if (a.text === b.text) {
    if (a.words.length < 7 && !confirmsOptions && !confirmsCode) return 0;
    if ((a.figure || b.figure) && !confirmsOptions && !confirmsCode && a.words.length < 19) return 0;
    if (a.options.size >= 2 && b.options.size >= 2 && !shared && !confirmsCode) return 0;
    return 2 + shared / 10 + Number(confirmsCode) / 2;
  }
  if (a.words.length < 14 || b.words.length < 14 || a.numbers !== b.numbers || a.conditions !== b.conditions) return 0;
  if (!confirmsOptions && !confirmsCode) return 0;
  if (Math.min(a.pairs.size, b.pairs.size) / Math.max(a.pairs.size, b.pairs.size) < .74) return 0;
  const similarity = 2 * overlap(a.pairs, b.pairs) / (a.pairs.size + b.pairs.size);
  return similarity >= .81 ? similarity + shared / 100 : 0;
}

// The PDFs render many formulas as images. Compare the prose that survives
// extraction, and use independently matching choices for short prompts.
function pdfProse(text) {
  return latexSegments(text).map(({ text, math }) => math
    ? [...text.matchAll(/\\(?:text|textit|texttt)\{([^{}]+)\}/g)].map(match => match[1]).join(' ')
    : text).join(' ');
}

function pdfQuestionEvidence(question) {
  const [beforeCode, afterCode] = pdfProse(question.text).split('[CODE]');
  const text = afterCode !== undefined ? [beforeCode, question.code, afterCode].join(' ') : [beforeCode, question.code].join(' ');
  return evidence({ ...question, text });
}

function extractedPdfEvidence(text) {
  const markers = [...text.matchAll(/(?:^|\s)([A-E])\.\s/g)];
  const c = markers.findLastIndex(marker => marker[1] === 'C');
  const b = markers.findLastIndex((marker, i) => marker[1] === 'B' && i < c);
  const a = markers.findLastIndex((marker, i) => marker[1] === 'A' && i < b);
  if (a < 0 || c !== b + 1 || b !== a + 1) return evidence({ text });
  const options = {};
  for (const [i, marker] of markers.slice(a).entries()) {
    if (marker[1] !== letters[i]) break;
    options['opt' + marker[1]] = text.slice(marker.index + marker[0].length, markers[a + i + 1]?.index);
  }
  return evidence({ text: text.slice(0, markers[a].index), ...options });
}

function pdfBodyMatch(question, source) {
  const shared = overlap(question.options, source.options);
  const sharedTextOptions = [...question.options].filter(option => option.length > 12 && source.options.has(option)).length;
  if (sharedTextOptions >= 2 && (question.text === source.text || overlap(question.pairs, source.pairs) >= 4)) {
    return 2 + shared / 10;
  }
  // Differences in extracted numbers or negation can indicate distinct
  // questions with largely identical wording.
  if (question.numbers && source.numbers && question.numbers !== source.numbers) return 0;
  if (question.conditions !== source.conditions) return 0;
  if (question.options.size >= 3 && source.options.size >= 3 && !shared) return 0;
  const common = overlap(question.pairs, source.pairs);
  const similarity = 2 * common / (question.pairs.size + source.pairs.size);
  if (common >= 9 && similarity >= .80) return similarity + shared / 25;
  if (question.text === source.text && common >= 7 && (shared >= 2 || question.code)) return 1.2;
  return 0;
}

function bestBodyMatch(rows, shape, setNum) {
  const matches = rows.flatMap(row => {
    if (setNum && row.reference.setNum !== setNum) return [];
    const score = bodyMatch(shape, row.evidence);
    return score ? [{ ...row, score }] : [];
  }).sort((a, b) => b.score - a.score);
  const [first, second] = matches;
  return first && (!second || first.score - second.score >= .065) ? first : null;
}

export function buildPaperReferenceLookup(index, papers) {
  const overflow = new Map(), byLink = new Map(), byYear = new Map(), byCopy = new Map(), bySlug = new Map(), byTopic = new Map(), pdfByYear = new Map();
  const reviewedById = new Map((index.reviewed || []).map(([id, hash, slug, position, gateOverflowNumber]) =>
    [id, { hash, slug, position, gateOverflowNumber }]));
  for (const [id, examPaper, year, setNum, gateOverflowNumber] of index.links) {
    append(overflow, id, { examPaper, year, setNum, gateOverflowNumber });
  }
  for (const [examPaper, year, setNum, gateOverflowNumber, id, text] of index.evidence || []) {
    append(pdfByYear, key(examPaper, year), {
      reference: { examPaper, year, setNum, gateOverflowNumber }, id, evidence: extractedPdfEvidence(text),
    });
  }
  for (const paper of papers) {
    for (const question of paper.questions) {
      const number = printedPaperLabel(question.originalLabel || question.number);
      if (!number) continue;
      const reference = { examPaper: paper.examPaper, year: paper.year, setNum: paper.setNum || '', number, paperSlug: paper.slug };
      const ids = [...new Set([question.gateOverflowUrl, ...(question.gateOverflowKey || []).map(row => row.url)].map(paperDiscussionId).filter(Boolean))];
      const source = unique(ids.flatMap(id => overflow.get(id) || []).filter(row => samePaper(row, reference)));
      if (source) reference.gateOverflowNumber = source.gateOverflowNumber;
      const row = { reference, evidence: evidence(question) };
      bySlug.set(key(paper.slug, question.number), reference);
      append(byYear, key(reference.examPaper, reference.year), row);
      for (const id of ids) append(byLink, id, reference);
    }
  }
  for (const [id, subject, chapter, slug, position] of index.copies) {
    const reference = bySlug.get(key(slug, position));
    if (reference) append(byCopy, key(id, subject, chapter), reference);
  }
  for (const [id, subject, chapter, hash, archive, discussions] of index.topics || []) {
    byTopic.set(key(id, subject, chapter), {
      hash, discussions, references: archive.map(([slug, position]) => bySlug.get(key(slug, position))).filter(Boolean),
    });
  }

  return function resolve(question, subject, chapter) {
    if (question.isBlank) return null;
    const [slug, position] = (question.syncKey || '').split(':');
    const synchronized = bySlug.get(key(slug, Number(position)));
    if (synchronized) return synchronized;
    const { question: recorded } = reconcileQuestionExamMetadata(question);
    const examPaper = recorded.examPaper || 'CS';
    const year = String(recorded.year || '');
    const setNum = setNumber(recorded.setNum);
    const paper = { examPaper, year, setNum };
    const number = printedPaperLabel(question.paperQuestionNumber);
    const official = number && /^(?:19|20)\d{2}$/.test(year) ? { ...paper, number } : null;
    const checked = reviewedById.get(question.id);
    if (!official && checked && checked.hash === questionContentHash(question)) {
      const reference = bySlug.get(key(checked.slug, checked.position));
      if (reference?.year === year && (!setNum || setNum === reference.setNum)) {
        return { ...reference, ...(checked.gateOverflowNumber && { gateOverflowNumber: checked.gateOverflowNumber }) };
      }
    }
    const id = paperDiscussionId(question.gateOverflowUrl);
    const eligible = rows => rows.filter(row => row.examPaper === examPaper && row.year === year && (!setNum || row.setNum === setNum));
    const identity = key(question.id, subject, chapter);
    const review = byTopic.get(identity);
    const reviewed = review && review.hash === questionContentHash(question);
    const ids = id ? [id] : reviewed ? review.discussions : [];
    const linked = ids.flatMap(id => byLink.get(id) || []);
    const copied = [...(byCopy.get(identity) || []), ...(reviewed ? review.references : [])];
    const known = unique([...eligible(copied), ...eligible(linked)]) || unique([...copied, ...linked]);
    const goRows = ids.flatMap(id => overflow.get(id) || []);
    const go = unique(eligible(goRows)) || unique(goRows);
    if (official) {
      const corroborated = known && eligible([known]).length && known.number.replace(/^(?:CS|GA) /, '') === number;
      const reference = corroborated ? known : official;
      return { ...reference, ...(go && samePaper(go, reference) && { gateOverflowNumber: go.gateOverflowNumber }) };
    }
    if (known) return known;

    const shape = evidence(recorded);
    const matches = byYear.get(key(examPaper, year)) || [];
    const alternatePaper = !recorded.examPaper && examPaper === 'CS' ? byYear.get(key('IT', year)) || [] : [];
    const matching = bestBodyMatch([...matches, ...alternatePaper], shape, setNum);
    if (matching && (!go || (samePaper(go, matching.reference)
      && (!matching.reference.gateOverflowNumber || matching.reference.gateOverflowNumber === go.gateOverflowNumber)))) {
      return go ? { ...matching.reference, gateOverflowNumber: go.gateOverflowNumber } : matching.reference;
    }
    if (go) return go;

    const prose = pdfQuestionEvidence(recorded);
    const candidates = new Map();
    for (const row of pdfByYear.get(key(examPaper, year)) || []) {
      if (setNum && row.reference.setNum !== setNum) continue;
      const score = pdfBodyMatch(prose, row.evidence);
      if (!score) continue;
      const identity = referenceKey(row.reference);
      if (score > (candidates.get(identity)?.score || 0)) candidates.set(identity, { ...row, score });
    }
    const [best, alternate] = [...candidates.values()].sort((a, b) => b.score - a.score);
    if (!best || alternate && best.score - alternate.score < .08) return null;
    const original = unique((byLink.get(best.id) || []).filter(row => samePaper(row, best.reference)
      && (!row.gateOverflowNumber || row.gateOverflowNumber === best.reference.gateOverflowNumber)));
    return original ? { ...original, gateOverflowNumber: best.reference.gateOverflowNumber } : best.reference;
  };
}

let lookupPromise;
export function loadPaperReferences() {
  lookupPromise ||= (async () => {
    const [index, papers] = await Promise.all([readJson('gate-paper-references.json'), readYearwiseArchive()]);
    return buildPaperReferenceLookup(index, papers);
  })().catch(error => { lookupPromise = null; throw error; });
  return lookupPromise;
}

export async function withPaperReferences(questions, subject, chapter) {
  if (!questions.length) return questions;
  const resolve = await loadPaperReferences();
  return questions.map(question => {
    const paperReference = resolve(question, subject, question.assetChapter || chapter);
    if (paperReference) return { ...question, paperReference };
    if (!question.paperReference) return question;
    const { paperReference: stale, ...original } = question;
    return original;
  });
}

export async function withExportPaperReferences(payload) {
  if (payload.subject !== 'yearwise' && payload.kind !== 'book') payload.questions = await withPaperReferences(payload.questions, payload.subject, payload.chapter);
  return payload;
}
