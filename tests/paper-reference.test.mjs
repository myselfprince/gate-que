import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildPaperReferenceLookup, loadPaperReferences } from '../src/lib/paper-reference-server.mjs';
import { printedPaperLabel, questionHeaderLabel, questionPaperNumberLabel } from '../src/lib/paper-reference.mjs';
import { questionFingerprint } from '../src/lib/chapter-sync.mjs';
import { buildQuestionPages } from '../src/lib/question-pages.mjs';
import { TCP_UDP_IP_IMPORT } from '../data/imports/cn-tcp-udp-ip.mjs';
import { COMPILER_LEXICAL_IMPORT } from '../data/imports/compiler-lexical.mjs';

test('the chapter and paper numbers identify different things, and the shared-passage questions map separately', async () => {
  const resolve = await loadPaperReferences();
  const { subject, chapter, questions } = TCP_UDP_IP_IMPORT;
  const subnet = questions[2];
  const throughput = questions[12], fragments = questions[11];
  const subnetReference = resolve(subnet, subject, chapter);
  assert.equal(subnetReference.number, 'Q82');
  assert.equal(questionHeaderLabel({ ...subnet, paperReference: subnetReference }), '[GATE CS 2003 | 2 Marks | MCQ] · Q82 · Set 1');
  assert.equal(resolve(throughput, subject, chapter).number, 'Q57');
  assert.equal(resolve(fragments, subject, chapter).number, 'Q56');
  const annotated = { ...throughput, paperReference: resolve(throughput, subject, chapter) };
  assert.equal(questionFingerprint(annotated), questionFingerprint(throughput));
  assert.match(buildQuestionPages({ subject, chapter, questions: [annotated] }), /\[GATE CS 2004 \| 2 Marks \| MCQ\] · Q57 · Set 1/);
});

test('official 2025 set 1 Q65 and GateOverflow Q55 are both retained', async () => {
  const resolve = await loadPaperReferences();
  const file = JSON.parse(await readFile(new URL('../data/yearwise/papers/gate-cs-2025-1.json', import.meta.url)));
  const q = { ...file.questions[64], year: '2025', setNum: '1' };
  const reference = resolve(q, '', '');
  assert.deepEqual([reference.year, reference.examPaper, reference.setNum, reference.number, reference.gateOverflowNumber], ['2025', 'CS', '1', 'CS Q65', 'Q55']);
  assert.match(questionPaperNumberLabel({ ...q, paperReference: reference }), /Paper CS Q65 \| GateOverflow Q55/);
  assert.equal(questionHeaderLabel({ ...q, paperReference: reference }), '[GATE CS 2025 | 2 Marks | NAT] · Q65 · Set 1');
  assert.equal(printedPaperLabel('81(a)'), 'Q81(a)');
  assert.equal(printedPaperLabel('2.17'), 'Q2.17');
});

test('ambiguous versions, changed numbers and unmatched questions do not get a paper label', () => {
  const q = { text: 'The packet data is sent from the first station to its partner over a 20 Mbps link. Find the transmission delay.', optA: '10', optB: '20', optC: '30', optD: '40' };
  const papers = ['1', '2'].map(setNum => ({
    slug: 'gate-cs-2025-' + setNum, setNum, examPaper: 'CS', year: '2025',
    questions: [{ ...q, originalLabel: 'Q51', number: 51 }],
  }));
  const resolve = buildPaperReferenceLookup({ links: [], copies: [] }, papers);
  assert.equal(resolve({ ...q, year: '2025' }), null);
  assert.equal(resolve({ ...q, year: '2025', setNum: '2' }).number, 'Q51');
  assert.equal(questionHeaderLabel({ ...q, year: '2025', marks: '1', setNum: '2', paperReference: { year: '2025', examPaper: 'CS', setNum: '2', gateOverflowNumber: 'Q51' } }), '[GATE CS 2025 | 1 Mark | MCQ] · Q51 · Set 2');
  assert.equal(resolve({ ...q, text: q.text.replace('20 Mbps', '21 Mbps'), year: '2025', setNum: '2' }), null);
  assert.equal(resolve({ ...q, year: '2017' }), null);
});

test('Compiler Design references distinguish the year-paper and GateOverflow numbering', async () => {
  const resolve = await loadPaperReferences();
  const { subject, chapter, questions } = COMPILER_LEXICAL_IMPORT;
  const identifier = resolve(questions[1], subject, chapter);
  const tokens = resolve(questions[3], subject, chapter);
  assert.deepEqual([identifier.number, identifier.gateOverflowNumber], ['Q9', 'Q1.9']);
  assert.deepEqual([tokens.number, tokens.gateOverflowNumber], ['Q39', 'Q2.14']);
  assert.match(questionHeaderLabel({ ...questions[3], paperReference: tokens }), /Q39 · Set 1$/);
});

test('PDF prose can identify an unlinked question only when its set and number are unambiguous', () => {
  const text = 'In a packet switched network, what is the minimum delay for sending a packet of 160 bits across two links?';
  const rows = [['CS', '2015', '1', 'Q19', '', text], ['CS', '2015', '2', 'Q33', '', text]];
  const resolve = buildPaperReferenceLookup({ links: [], copies: [], evidence: rows }, []);
  const q = { text, year: '2015' };
  assert.equal(resolve(q), null);
  assert.equal(resolve({ ...q, setNum: '2' }).gateOverflowNumber, 'Q33');
  assert.equal(resolve({ ...q, text: text.replace('160', '180'), setNum: '2' }), null);
});
