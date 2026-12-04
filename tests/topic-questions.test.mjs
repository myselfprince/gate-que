import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CN_TOPICS } from '../src/lib/cn-topics.mjs';
import { DISCRETE_MATHS_TOPICS } from '../src/lib/discrete-maths-topics.mjs';
import { availableTopicChapters, TOPIC_SUBJECTS, topicSelection, UNCATEGORIZED_PLACEMENT } from '../src/lib/topic-subjects.mjs';
import { collectLatexImageEntries } from '../src/lib/latex-source.mjs';
import { printedPaperLabel } from '../src/lib/paper-reference.mjs';
import { readQuestionExportImage } from '../src/lib/question-export-assets.mjs';
import { pdfBundleRanges } from '../src/lib/subject-questions.mjs';
import { changeTopicDiagram, changeTopicPlacements, topicAnswerStatus } from '../src/lib/topic-question-edit.mjs';
import { applyTopicEvents, transferTopicPlacements } from '../src/lib/topic-placements.mjs';
import { groupTopicQuestions, orderedTopicQuestions, topicCatalog } from '../src/lib/topic-questions.mjs';
import { readYearwisePaper } from '../src/lib/yearwise-server.mjs';
import { toYearwiseQuestion } from '../src/lib/yearwise.mjs';

const data = JSON.parse(await readFile(new URL('../data/topicwise/computer-networks.json', import.meta.url), 'utf8'));

test('the curated CN chapters cover each assigned question once and point to real archive entries', async () => {
  assert.equal(CN_TOPICS.length, 13);
  assert.equal(CN_TOPICS[0].id, 'ipv4-addressing');
  const assignedSaved = new Set();
  const paperNumbers = new Map();
  for (const [key, row] of Object.entries(data.assignments)) {
    assert.ok(topicSelection(CN_TOPICS, ...key.split('/')), key);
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

test('every Discrete Maths assignment has a chapter, subtopic and valid archive record', async () => {
  const data = JSON.parse(await readFile(new URL('../data/topicwise/discrete-maths.json', import.meta.url), 'utf8'));
  const saved = new Set();
  const archive = new Map();
  const papers = new Map();
  for (const [path, assignment] of Object.entries(data.assignments)) {
    assert.ok(topicSelection(DISCRETE_MATHS_TOPICS, ...path.split('/')), path);
    for (const id of assignment.saved || []) {
      assert.ok(!saved.has(id), id);
      saved.add(id);
    }
    for (const id of assignment.archive || []) {
      assert.ok(!archive.has(id), id);
      const [slug, number] = id.split(':');
      if (!papers.has(slug)) papers.set(slug, await readYearwisePaper(slug));
      const paper = papers.get(slug);
      const record = paper?.questions.find(question => String(question.number) === number);
      assert.ok(record, id);
      archive.set(id, { ...toYearwiseQuestion(paper, record), paperReference: {
        year: paper.year, examPaper: paper.examPaper, setNum: paper.setNum,
        number: printedPaperLabel(record.originalLabel || record.number),
        gateOverflowNumber: data.archiveLabels[id],
      } });
    }
  }
  assert.equal(saved.size, 279);
  assert.equal(archive.size, 337);
  for (const [id, match] of Object.entries(data.archiveMatches)) assert.ok(saved.has(id) && archive.has(match), id);
  for (const id of data.preferArchive) assert.ok(saved.has(id), id);
  for (const id of Object.keys(data.archiveLabels)) assert.ok(archive.has(id), id);

  const edited = { id: '92yjva4kx', year: '1999', text: 'Older transcription' };
  const sections = groupTopicQuestions([edited], [...archive.values()], data, DISCRETE_MATHS_TOPICS, 'review/unassigned');
  const catalog = topicCatalog(sections, DISCRETE_MATHS_TOPICS);
  assert.equal(catalog.length, 8);
  assert.equal(catalog.reduce((sum, topic) => sum + topic.count, 0), 337);
  const distributions = orderedTopicQuestions(sections.get('combinatorics'), 'year-asc', 'distributions');
  assert.ok(distributions.some(question => question.id === 'gate-cs-1999-q-27' && question.paperReference.gateOverflowNumber === 'Q2.2'));
  assert.ok(distributions.every(question => question.id !== edited.id));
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

test('topic edits attach to the matched paper and copies stay visible in each assigned subtopic', () => {
  const archive = { id: 'paper-q-4', datasetId: 'paper', number: 4, text: 'Original' };
  const saved = { id: 'edited', text: 'Saved text', correctOptions: ['A'], optA: 'First', optB: 'Second' };
  const original = 'ipv4-addressing/prefix';
  const moved = 'ipv4-addressing/subnetting';
  const copied = 'misc/review';
  const placements = changeTopicPlacements(changeTopicPlacements([original], original, moved, 'move'), moved, copied, 'copy');
  assert.throws(() => changeTopicPlacements(placements, moved, copied, 'copy'), /already/);
  const edits = new Map([[archive.id, { placements, fields: { text: 'Corrected', correctOptions: ['B'] } }]]);
  const sections = groupTopicQuestions([saved], [archive], {
    assignments: { [original]: { archive: ['paper:4'] } }, archiveMatches: { edited: 'paper:4' },
  }, CN_TOPICS, copied, edits);
  assert.deepEqual(sections.get('ipv4-addressing').map(q => [q.id, q.subtopic, q.text, topicAnswerStatus(q)]),
    [['edited', 'subnetting', 'Corrected', 'answered']]);
  assert.deepEqual(sections.get('misc').map(q => [q.id, q.correctOptions]), [['edited', ['B']]]);
  assert.equal(saved.text, 'Saved text');
});

test('replacing or removing diagrams preserves inline positions and existing image exports', async () => {
  const question = { text: '[DIAGRAM_PLACEHOLDER] then [IMG_2]', optA: '[MATH_2]', optB: 'IMG:first', diagram: 'first, second' };
  const uploadId = 'a'.repeat(64);
  const name = `topic-upload-${uploadId}`;
  assert.deepEqual(changeTopicDiagram(question, 0, name), { diagram: `${name}, second`, optB: `IMG:${name}` });
  assert.deepEqual(changeTopicDiagram(question, 0, ''), { diagram: 'second', text: ' then [IMG_1]', optA: '[MATH_1]', optB: '' });
  const [asset] = collectLatexImageEntries([{ diagram: name, ext: '.jpg', assetChapter: 'Original topic', topicImages: true }]);
  assert.equal(asset.file, name + '.png');
  assert.equal(asset.uploadId, uploadId);
  const bytes = Buffer.from('saved image');
  assert.equal(await readQuestionExportImage({}, asset, { readUploadedImage: async id => id === uploadId ? { data: bytes } : null }), bytes);
});

test('bulk transfer collapses source placements and preserves other topics and existing destination copies', () => {
  const placements = ['tcp/header', 'tcp/flow', 'udp/uses', 'udp/header'];
  assert.equal(transferTopicPlacements(placements, 'tcp', 'udp/uses', 'copy'), placements);
  assert.deepEqual(transferTopicPlacements(placements, 'tcp', 'udp/comparison', 'copy'), [...placements, 'udp/comparison']);
  assert.deepEqual(transferTopicPlacements(placements, 'tcp', 'udp/uses', 'move'), ['udp/uses', 'udp/header']);
  assert.deepEqual(transferTopicPlacements(placements, 'tcp/header', 'tcp/wrap', 'move'), ['tcp/flow', 'udp/uses', 'udp/header', 'tcp/wrap']);
  assert.deepEqual(transferTopicPlacements(placements, 'tcp', null, 'delete'), ['udp/uses', 'udp/header']);
  assert.deepEqual(transferTopicPlacements(['tcp/header', 'tcp/flow'], 'tcp', null, 'delete'), [UNCATEGORIZED_PLACEMENT]);
});

test('a restarted journal preserves edits, and deleted topics reroute later source questions', () => {
  const events = [
    { sequence: 1, action: 'edit', source: 'tcp/header', questions: [{ id: 'edited', fields: { text: { before: 'Old text', after: 'New text' } } }] },
    { sequence: 2, action: 'delete', source: 'tcp/header', questions: [{ id: 'edited', placements: { before: ['tcp/header', 'udp/header'], after: ['udp/header'] } }] },
  ];
  const initial = applyTopicEvents(events.slice(0, 1));
  const replay = applyTopicEvents(events);
  assert.deepEqual(applyTopicEvents(events.slice(1), initial), replay);
  assert.equal(initial.deleted.size, 0);
  const active = availableTopicChapters(TOPIC_SUBJECTS['3. Computer Networks'].topics, replay.deleted);
  const sections = groupTopicQuestions([{ id: 'edited' }, { id: 'later' }, { id: 'unassigned' }], [], {
    assignments: { 'tcp/header': { saved: ['edited', 'later'] } }, archiveMatches: {},
  }, active, UNCATEGORIZED_PLACEMENT, replay.edits);
  assert.deepEqual(sections.get('udp').map(question => [question.id, question.text]), [['edited', 'New text']]);
  assert.deepEqual(sections.get('uncategorized').map(question => question.id), ['later', 'unassigned']);
  const deleted = availableTopicChapters(active, new Set(['tcp']));
  assert.equal(deleted.some(chapter => chapter.id === 'tcp'), false);
});
