import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { gradeAttempt } from '../src/lib/gatemock.mjs';
import { buildQuestionPages } from '../src/lib/question-pages.mjs';
import { buildAnswerKey } from '../src/lib/answer-key.mjs';
import { selectPdfQuestions } from '../src/lib/pdf-selection.mjs';
import { questionAssetPaths } from '../src/lib/year-paper-assets.mjs';
import { correctYearwiseOption, questionLabel, selectYearwisePaper, toYearwiseQuestion, yearwiseHref } from '../src/lib/yearwise.mjs';
import { readYearwiseCatalog, readYearwisePaper } from '../src/lib/yearwise-server.mjs';

const sessions = new Map([
  ['2014', 3], ['2015', 3], ['2016', 2], ['2017', 2], ['2021', 2],
  ['2024', 2], ['2025', 2], ['2026', 2],
]);

test('the archive offers a CS paper for each year and all CS sessions and IT papers', async () => {
  const catalog = await readYearwiseCatalog();
  assert.equal(catalog.length, 47);
  assert.equal(new Set(catalog.map(paper => paper.slug)).size, catalog.length);
  for (let year = 1995; year <= 2026; year++) {
    const cs = selectYearwisePaper(catalog, { year: String(year) });
    const count = sessions.get(String(year)) ?? 1;
    assert.equal(cs.selected.year, String(year));
    assert.equal(cs.selected.examPaper, 'CS');
    assert.deepEqual(cs.sets.map(paper => paper.setNum),
      count === 1 ? [''] : Array.from({ length: count }, (_, i) => String(i + 1)));
    assert.deepEqual(cs.exams, year >= 2004 && year <= 2008 ? ['CS', 'IT'] : ['CS']);
  }

  const selected = selectYearwisePaper(catalog, { year: '2014', paper: 'CS', set: '3' }).selected;
  assert.equal(selected.slug, 'gate-cs-2014-3');
  assert.equal(yearwiseHref(selected), '/yearwise?year=2014&paper=CS&set=3');
  const it = selectYearwisePaper(catalog, { year: '2005', paper: 'IT' }).selected;
  assert.equal(it.slug, 'gate-it-2005');
  assert.equal(selectYearwisePaper(catalog, { year: ['2025'], set: '99' }).selected.slug, 'gate-cs-2026-1');
  assert.equal(await readYearwisePaper('../originals/gate-cs-2026-1'), null);
});

test('every paper contains ordered, editable questions and only their required figure assets', async () => {
  const catalog = await readYearwiseCatalog();
  for (const entry of catalog) {
    const paper = await readYearwisePaper(entry.slug);
    assert.equal(paper.sourceSha256, entry.sourceSha256, entry.slug);
    assert.equal(paper.scanPages, undefined, entry.slug);
    const paths = new Set();
    for (const [index, question] of paper.questions.entries()) {
      assert.equal(question.number, index + 1, entry.slug);
      assert.ok(question.originalLabel, entry.slug);
      assert.ok(question.text?.match(/[a-zA-Z]{3}/), entry.slug + ' Q' + question.number);
      assert.equal(question.clearCopies, undefined, entry.slug);
      const exportable = toYearwiseQuestion(paper, question);
      for (const file of questionAssetPaths(exportable)) paths.add(file);
    }
    await Promise.all([...paths].map(path => fs.access('public/' + path)));
  }

  const it2005 = await readYearwisePaper('gate-it-2005');
  assert.equal(it2005.questions.length, 90);
  assert.equal(questionLabel(it2005.questions[80]), 'Q81.1');
  assert.equal(questionLabel(it2005.questions[89]), 'Q85.2');
  const cs2000 = await readYearwisePaper('gate-cs-2000');
  assert.equal(questionLabel(cs2000.questions[23]), 'Q24');
  assert.equal(questionLabel(cs2000.questions.at(-1)), 'Q69');
});

test('the same G4Gate export renders the whole set or one question with its original printed label', async () => {
  const paper = await readYearwisePaper('gate-it-2005');
  const questions = paper.questions.map(question => toYearwiseQuestion(paper, question));
  const payload = { subject: 'yearwise', chapter: paper.slug, questions, pdfSettings: { titleText: paper.title } };
  const source = buildQuestionPages(payload);
  assert.equal((source.match(/GATEQUESTION:/g) || []).length, 90);
  assert.match(source, /GATE IT 2005/);
  const selected = selectPdfQuestions(questions, { scope: 'selected', selectedIds: [questions[80].id] });
  const single = { ...payload, questions: selected };
  assert.equal((buildQuestionPages(single).match(/GATEQUESTION:/g) || []).length, 1);
  assert.match(buildQuestionPages(single), /Q81\.1/);
  assert.match(buildAnswerKey(single), /Q81\.1/);
  const checked = gradeAttempt([questions[1]], { responses: [{ key: questions[1].key, value: ['A'] }] }, 0).entries[0];
  assert.equal(checked.status, 'correct');
});

test('only the chosen paper options are marked as correct', () => {
  const multiple = { correctOptions: ['A', 'D'] };
  assert.equal(correctYearwiseOption(multiple, 'D'), true);
  assert.equal(correctYearwiseOption(multiple, 'B'), false);
  assert.equal(correctYearwiseOption({ ...multiple, manualReview: true }, 'D'), false);
  assert.equal(correctYearwiseOption({ ...multiple, answerDisposition: 'award-all' }, 'D'), false);
  assert.equal(correctYearwiseOption({ questionType: 'MSQ', acceptedOptionSets: [['A', 'D'], ['D']] }, 'D'), false);
  assert.equal(correctYearwiseOption({ questionType: 'MCQ', acceptedOptionSets: [['A'], ['D']] }, 'D'), true);
});

test('practice and exports keep the distinct alternatives accepted by the final keys', async () => {
  const paper = await readYearwisePaper('gate-cs-2023');
  const multiple = toYearwiseQuestion(paper, paper.questions[26]);
  const numerical = toYearwiseQuestion(paper, paper.questions[29]);
  const status = (q, value) => gradeAttempt([q], { responses: [{ key: q.key, value }] }, 0).entries[0].status;
  assert.equal(status(multiple, ['C', 'D']), 'correct');
  assert.equal(status(multiple, ['A', 'C', 'D']), 'correct');
  assert.equal(status(multiple, ['A', 'D']), 'wrong');
  assert.equal(status(numerical, '2'), 'correct');
  assert.equal(status(numerical, '3'), 'wrong');
  assert.equal(status(numerical, '4'), 'correct');
  const key = buildAnswerKey({ subject: 'yearwise', chapter: paper.slug, questions: [multiple, numerical] });
  assert.match(key, /\(A\), \(C\), \(D\) or \(C\), \(D\)/);
  assert.match(key, /2 or 4/);
});

test('the four newest papers agree with the original papers and the verified final keys', async () => {
  const { papers } = JSON.parse(await fs.readFile('data/imports/gate-cs-2025-2026.json', 'utf8'));
  for (const [session, finalKey] of Object.entries(papers)) {
    const paper = await readYearwisePaper('gate-cs-' + session);
    assert.equal(paper.sourceSha256, finalKey.sha256, session);
    assert.equal(paper.officialKeyUrl, finalKey.answerKeyUrl, session);
    for (const [index, [type, marks, answer, page]] of finalKey.answers.entries()) {
      const actual = paper.questions[index];
      const label = session + ' Q' + (index + 1);
      assert.equal(actual.questionType, type, label);
      assert.equal(String(actual.marks), String(marks), label);
      assert.equal(actual.officialKeyPage, page, label);
      if (type === 'NAT') assert.equal(actual.answer, answer, label);
      else assert.deepEqual(actual.correctOptions, answer.match(/[A-E]/g), label);
    }
  }
});
