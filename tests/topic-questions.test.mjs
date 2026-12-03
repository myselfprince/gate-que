import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CN_TOPICS, cnSelection } from '../src/lib/cn-topics.mjs';
import { collectLatexImageEntries } from '../src/lib/latex-source.mjs';
import { readQuestionExportImage } from '../src/lib/question-export-assets.mjs';
import { pdfBundleRanges } from '../src/lib/subject-questions.mjs';
import { groupTopicQuestions, orderedTopicQuestions, topicCatalog } from '../src/lib/topic-questions.mjs';
import { readYearwisePaper } from '../src/lib/yearwise-server.mjs';

const data = JSON.parse(await readFile(new URL('../data/topicwise/computer-networks.json', import.meta.url), 'utf8'));

test('the curated CN chapters cover each assigned question once and point to real archive entries', async () => {
  assert.equal(CN_TOPICS.length, 13);
  assert.equal(CN_TOPICS[0].id, 'ipv4-addressing');
  const assignedSaved = new Set();
  const paperNumbers = new Map();
  for (const [key, row] of Object.entries(data.assignments)) {
    assert.ok(cnSelection(...key.split('/')), key);
    for (const id of row.saved || []) {
      assert.ok(!assignedSaved.has(id), id);
      assignedSaved.add(id);
    }
    for (const key of row.archive || []) {
      const [slug, number] = key.split(':');
      if (!paperNumbers.has(slug)) paperNumbers.set(slug, new Set());
      const numbers = paperNumbers.get(slug);
      assert.ok(!numbers.has(number), key);
      numbers.add(number);
    }
  }
  for (const [slug, numbers] of paperNumbers) {
    const paper = await readYearwisePaper(slug);
    for (const number of numbers) assert.ok(paper.questions.some(question => String(question.number) === number), `${slug}:${number}`);
  }
});

test('deduplicates edited copies within the same paper, preserves distinct sets and orders within chapters by year', () => {
  const archiveQuestion = (id, datasetId, setNum) => ({ id, datasetId, number: 4,
    paperReference: { examPaper: 'CS', year: '2026', setNum, number: 'CS Q4' } });
  const archive = [archiveQuestion('first', 'gate-cs-2026-1', '1'), archiveQuestion('second', 'gate-cs-2026-2', '2')];
  const saved = [
    { id: 'edited', year: '2025', text: 'My edit', paperReference: { examPaper: 'CS', year: '2026', setNum: '2', number: 'Q4' } },
    { id: 'copy', paperReference: { examPaper: 'CS', year: '2026', setNum: '2', number: 'Q4' } },
    { id: 'earliest', year: ' 1998 ' }, { id: 'year-unknown' }, { id: 'uncategorized', year: '2000' },
  ];
  const sections = groupTopicQuestions(saved, archive, { assignments: {
    'ipv4-addressing/prefix': { saved: ['edited', 'copy'], archive: ['gate-cs-2026-1:4', 'gate-cs-2026-2:4'] },
    'ipv4-addressing/subnetting': { saved: ['earliest', 'year-unknown'] },
  }, archiveMatches: {} });
  const ipv4 = sections.get('ipv4-addressing');
  assert.deepEqual(orderedTopicQuestions(ipv4, 'year-asc').map(q => q.id), ['earliest', 'first', 'edited', 'year-unknown']);
  assert.deepEqual(orderedTopicQuestions(ipv4, 'year-desc').map(q => q.id), ['first', 'edited', 'earliest', 'year-unknown']);
  assert.deepEqual(orderedTopicQuestions(ipv4, 'year-asc', 'prefix').map(q => [q.id, q.printedLabel]), [['first', 'Q1'], ['edited', 'Q2']]);
  assert.equal(sections.get('misc')[0].subtopic, 'review');
  assert.equal(topicCatalog(sections)[0].count, 4);
});

test('a mixed-source PDF resolves archive images and assigns each chapter its own file', async () => {
  const paper = await readYearwisePaper('gate-cs-2025-1');
  const q = paper.questions.find(row => row.number === 57);
  const [asset] = collectLatexImageEntries([{ ...q, assetSubject: 'yearwise', assetChapter: paper.slug }]);
  assert.equal(asset.subject, 'yearwise');
  assert.equal(asset.chapter, paper.slug);
  assert.ok((await readQuestionExportImage({ subject: '3. Computer Networks', chapter: 'IPv4 Header and Fragmentation' }, asset)).length > 0);

  const sections = [{ count: 3, name: '01-ipv4-addressing', title: 'IPv4 Addressing' }, { count: 1, name: '02-error-control', title: 'Error Control' }];
  assert.deepEqual(pdfBundleRanges(4, 2, sections).map(range => [range.first, range.last, range.filename, range.pageOffset, range.pageTotal]), [
    [1, 2, '01-ipv4-addressing-part-1.pdf', 0, 3], [3, 3, '01-ipv4-addressing-part-2.pdf', 2, 3], [4, 4, '02-error-control.pdf', 0, 1],
  ]);
});
