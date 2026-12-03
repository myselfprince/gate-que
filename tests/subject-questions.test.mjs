import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import { TCP_UDP_IP_IMPORT } from '../data/imports/cn-tcp-udp-ip.mjs';
import { chapterQuestionOrder } from '../src/lib/chapter-loading.mjs';
import { buildSubjectQuestionIndex } from '../src/lib/subject-question-index.mjs';
import { DEFAULT_SUBJECT_QUESTION_ORDER, subjectExportRange, subjectPdfPlan } from '../src/lib/subject-questions.mjs';
import { buildQuestionPages } from '../src/lib/question-pages.mjs';
import { exportLatexZip } from '../src/lib/latex-export.mjs';
import { DEFAULT_PDF_SETTINGS } from '../src/lib/pdf-settings.mjs';
import { pdfPreviewPayload } from '../src/lib/pdf-live-preview.mjs';

const { subject, chapter } = TCP_UDP_IP_IMPORT;
const iso = '1. ISO-OSI Stack and SWP';
const companion = TCP_UDP_IP_IMPORT.questions[11];
const reviewed = TCP_UDP_IP_IMPORT.questions[12];
const legacy = {
  ...reviewed, id: 'legacy-q18', source: undefined, marks: '1', diagram: 'audit-cn-ip-networks',
  text: reviewed.text.replace(/^.+\n/, '').replaceAll('$H_A$', 'HA').replaceAll('$H_C$', 'HC')
    .replace('networks A and B', 'network A and B').replace('acknowledgments', 'acknowledgements')
    .replace('[IMG_1]', '[DIAGRAM_PLACEHOLDER]'),
};

test('whole-subject splits cover each question once and leave the remainder in the final PDF', () => {
  const automatic = subjectPdfPlan(342, 150);
  assert.equal(automatic.partSize, 50);
  assert.deepEqual(automatic.parts.map(part => part.count), [50, 50, 50, 50, 50, 50, 42]);
  assert.deepEqual(automatic.parts.at(-1), { first: 301, last: 342, count: 42 });
  const custom = subjectPdfPlan(342, 150, { multiple: 70, customSize: 40 });
  assert.deepEqual(custom.parts.map(part => part.count), [40, 40, 40, 40, 40, 40, 40, 40, 22]);
  assert.deepEqual(subjectPdfPlan(342, 150, { multiple: 70 }).parts.map(part => part.count), [70, 70, 70, 70, 62]);
  assert.equal(subjectPdfPlan(980, 150).partSize, 100);
  assert.equal(subjectPdfPlan(1300, 150).partSize, 150);
  assert.equal(subjectPdfPlan(12, 25).parts[0].count, 12);
  assert.throws(() => subjectPdfPlan(0, 150), /saved questions/);
  for (const value of [0, -5, 40.5, '40', null, 151]) {
    assert.throws(() => subjectPdfPlan(342, 150, { customSize: value }), /Custom questions per PDF/);
  }
  assert.throws(() => subjectPdfPlan(342, 150, { multiple: 170 }), /Auto split multiple/);
});

test('bundle footers count across PDFs while each generated part retains the first-page title', () => {
  const payload = { subject, chapter, pdfSettings: DEFAULT_PDF_SETTINGS,
    questions: [{ text: 'A sample question.', printedLabel: 'Q51' }] };
  const tex = buildQuestionPages(payload, { pageOffset: 50, totalQuestions: 342 });
  assert.match(tex, /51 \/ 342/);
  assert.match(tex, /GATEQUESTION:1/);
  assert.match(tex, /Q51/);
  assert.match(tex, /Computer Networks - TCP, UDP and IP/);
});

test('subject index merges differently edited copies but keeps the other question in the shared passage', async () => {
  const readHash = async (_chapter, file) => ['audit-cn-ip-networks.png', 'cn-tcp-ip-3-12-network.png'].includes(file) ? 'same-network-diagram' : file;
  const entries = await buildSubjectQuestionIndex([
    { chapter, questions: [companion, reviewed] },
    { chapter: iso, questions: [{ isBlank: true }, legacy] },
  ], { assetHash: readHash });
  assert.deepEqual(entries.map(({ chapter, position }) => ({ chapter, position })), [{ chapter, position: 1 }, { chapter, position: 0 }]);
});

test('one subject index supports oldest first by default, newest first, and chapter order', async () => {
  const early = '2. Early topic', late = '10. Late topic';
  const entries = await buildSubjectQuestionIndex([
    { chapter: late, questions: [
      { text: 'Newest question across chapters', year: '2026' },
      { text: 'Second question from 2024', year: 2024 },
      { text: 'Incorrect saved year', year: '2025' },
    ] },
    { chapter: early, questions: [
      { text: 'No recorded year' },
      { text: 'First question from 2024', year: '2024' },
      { text: 'Oldest question', year: ' 1997 ' },
      { text: 'Blank slot', year: '2026', isBlank: true },
    ] },
  ], { withReferences: async questions => questions.map(question => question.text === 'Incorrect saved year'
    ? { ...question, paperReference: { year: '2002' } } : question) });
  assert.deepEqual(entries, [
    { chapter: early, position: 0, year: '' }, { chapter: early, position: 1, year: '2024' }, { chapter: early, position: 2, year: '1997' },
    { chapter: late, position: 0, year: '2026' }, { chapter: late, position: 1, year: '2024' }, { chapter: late, position: 2, year: '2002' },
  ]);
  const positions = order => chapterQuestionOrder(entries, order).map(({ index }) => index);
  assert.deepEqual(positions(DEFAULT_SUBJECT_QUESTION_ORDER), [2, 5, 1, 4, 3, 0]);
  assert.deepEqual(positions('year-desc'), [3, 1, 4, 5, 2, 0]);
  assert.deepEqual(positions('chapter'), [0, 1, 2, 3, 4, 5]);
});

test('different figures and different exam sessions keep separate question numbers', async () => {
  const original = { id: 'a', year: '2004', setNum: '1', text: 'Identify the network shown.', optA: 'X', diagram: 'one' };
  assert.equal((await buildSubjectQuestionIndex([
    { chapter: iso, questions: [original] },
    { chapter, questions: [
      { ...original, id: 'b', diagram: 'two' },
      { ...original, id: 'c', setNum: '2' },
    ] },
  ], { assetHash: async (_chapter, file) => file })).length, 3);
});

test('word agreement can vary, while a changed value or condition remains distinct', async () => {
  const text = 'A group of 15 routers is interconnected in a complete binary tree with one router per node. Each sends its message through the root. What is the average number of hops for all possible pairs of routers?';
  const base = { year: '2007', optA: '3', optB: '4.26', optC: '4.53', optD: '5.26' };
  const questions = [text, text.replace('routers is', 'routers are'), text.replace('15', '16'), text.replace('is interconnected', 'is not interconnected')]
    .map(question => ({ ...base, text: question }));
  const entries = await buildSubjectQuestionIndex([{ chapter, questions }]);
  assert.deepEqual(entries.map(entry => entry.position), [0, 2, 3]);
});

test('range LaTeX and preview preserve subject numbering and package chapter-specific diagrams', async t => {
  const range = subjectExportRange(51, 52, 512);
  assert.deepEqual(range, { first: 51, last: 52, count: 2 });
  assert.throws(() => subjectExportRange(51, 513, 512));
  const questions = [[legacy, iso], [companion, chapter]].map(([question, assetChapter], index) => ({
    ...question, assetChapter, diagram: 'network', printedLabel: `Q${range.first + index}`, exportNumber: String(range.first + index),
  }));
  const projectRoot = await mkdtemp(path.join(os.tmpdir(), 'subject-latex-test-'));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  for (const [index, question] of questions.entries()) {
    const directory = path.join(projectRoot, 'public', subject, question.assetChapter);
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: index ? '#eeffcc' : '#ccffee' } }).png().toBuffer();
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'network.png'), image);
  }
  const payload = { subject, chapter: 'All questions', questions, pdfSettings: { ...DEFAULT_PDF_SETTINGS, includeAnswerKey: true } };
  const zip = new AdmZip(await exportLatexZip(payload, { projectRoot }));
  const main = zip.readAsText('main.tex');
  const images = zip.getEntries().filter(entry => entry.entryName.startsWith('images/'));
  assert.equal(images.length, 2);
  for (const image of images) assert.ok(main.includes(image.entryName));
  for (const number of ['Q51', 'Q52']) {
    assert.ok(main.includes(number));
    assert.ok(zip.readAsText('answer-key.tex').includes(number));
  }
  assert.equal(pdfPreviewPayload(payload, companion.id).questions[0].exportNumber, '52');
});
