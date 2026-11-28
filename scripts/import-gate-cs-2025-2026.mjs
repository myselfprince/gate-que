import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { GATE_SYLLABUS } from '../src/lib/syllabus.js';
import { normalizeQuestionMetadata } from '../src/lib/question-metadata.mjs';
import { numericAnswerRange, storedAnswerText } from '../src/lib/question-answers.mjs';
import { questionContentHash } from '../src/lib/topic-answers.mjs';
import { questionAssetPaths } from '../src/lib/year-paper-assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readImport = async (file) => JSON.parse(await fs.readFile(path.join(root, 'data', 'imports', file), 'utf8'));
const [dataset, aptitude] = await Promise.all([readImport('gate-cs-2025-2026.json'), readImport('general-aptitude.json')]);
const sessions = ['2025-1', '2025-2', '2026-1', '2026-2'];
const isRecentCS = (q) => ['2025', '2026'].includes(String(q.year)) && (q.examPaper ?? 'CS') === 'CS' && !q.isBlank;
const sessionOf = (q) => q.year + '-' + q.setNum;
const slotOf = (q) => sessionOf(q) + '/' + q.paperQuestionNumber;
const chapterKey = ({ subject, chapter }) => JSON.stringify([subject, chapter]);
const rows = [
  ...aptitude.questions.filter(isRecentCS).map(question => ({ subject: aptitude.subject, chapter: aptitude.chapter, question })),
  ...dataset.technical,
];

function answerMatches(q, [type, marks, key]) {
  if (q.questionType !== type || q.marks !== marks || !storedAnswerText(q)
    || q.awardMarksToAll || q.manualReview || q.isProof || !['standard', undefined].includes(q.answerDisposition)) return false;
  if (type !== 'NAT') return q.correctOptions?.join(';') === key;
  const range = numericAnswerRange(q);
  const [min, max] = key.split(' to ').map(Number);
  return range?.min === min && range?.max === max;
}

function officialAnswer(q) {
  return dataset.papers[sessionOf(q)]?.answers[Number(q.paperQuestionNumber) - 1];
}

const differences = [];
const assets = new Set();
const slots = new Map();
const lookup = new Map();
assert.deepEqual(Object.keys(dataset.papers), sessions);
assert.equal(dataset.technical.length, 220);
assert.equal(rows.length, 260);
for (const row of rows) {
  const { question: q, subject, chapter, legacy } = row;
  const slot = slotOf(q);
  const paper = dataset.papers[sessionOf(q)];
  assert.ok(paper && q.examPaper === 'CS' && GATE_SYLLABUS[subject]?.includes(chapter), slot);
  assert.ok(!slots.has(slot) && !lookup.has(q.id), slot);
  const isAptitude = Number(q.paperQuestionNumber) <= 10;
  // The 2025 aptitude import used byte-identical copies with different filenames.
  if (!isAptitude) assert.equal(q.source.file, paper.file, slot);
  assert.equal(q.source.sha256, paper.sha256, slot);
  assert.equal(q.source.questionNumber, q.paperQuestionNumber, slot);
  assert.equal(q.source.answerKeyPdfPage, officialAnswer(q)[3], slot);
  assert.equal(subject === aptitude.subject && chapter === aptitude.chapter, isAptitude, slot);
  assert.ok(q.source.notes.some(note => note.includes(paper.answerKeyUrl)), slot);
  assert.ok(answerMatches(q, officialAnswer(q)), slot);
  normalizeQuestionMetadata(q);
  const options = ['A', 'B', 'C', 'D'].map(letter => q['opt' + letter].trim());
  assert.ok(q.text.trim() && (q.questionType === 'NAT' ? !options.some(Boolean) : options.every(Boolean)), slot);
  assert.equal(q.text.match(/\[CODE\]/g)?.length ?? 0, q.code ? 1 : 0, slot);
  const names = (q.diagram || '').split(',').filter(Boolean);
  for (const marker of q.text.matchAll(/\[IMG_(\d+)\]/g)) {
    assert.ok(names[Number(marker[1]) - 1], slot);
  }
  for (const asset of questionAssetPaths({ ...q, subject, chapter })) assets.add(asset);
  slots.set(slot, row);
  lookup.set(q.id, row);
  if (legacy) {
    assert.ok(!lookup.has(legacy.id) && /^[0-9a-f]{64}$/.test(legacy.contentSha256), slot);
    assert.ok(GATE_SYLLABUS[legacy.subject]?.includes(legacy.chapter), slot);
    lookup.set(legacy.id, row);
  }
}
for (const session of sessions) {
  const { answers } = dataset.papers[session];
  assert.equal(answers.length, 65);
  let marksInPaper = 0;
  for (const [index, [type, marks, official, page, overflow, volume, id, questionPage, keyPage]] of answers.entries()) {
    const slot = session + '/' + (index + 1);
    assert.ok(slots.has(slot), slot);
    assert.equal(marks, index < 5 || (index >= 10 && index < 35) ? '1' : '2', slot);
    assert.ok([1, 2].includes(page) && /^filter1_volume[123]\.pdf$/.test(volume) && /^\d+\.\d+\.\d+$/.test(id)
      && Number.isInteger(questionPage) && questionPage > 0 && Number.isInteger(keyPage) && keyPage > 0, slot);
    marksInPaper += Number(marks);
    if (type === 'NAT') {
      const [min, max] = official.split(' to ').map(Number);
      const [goMin, goMax = goMin] = overflow.split(':').map(Number);
      assert.ok(Number.isFinite(min) && Number.isFinite(max) && min <= max
        && Number.isFinite(goMin) && Number.isFinite(goMax) && goMin <= goMax, slot);
      if (min !== goMin || max !== goMax) differences.push(slot);
    } else if (official !== overflow) differences.push(slot);
  }
  assert.equal(marksInPaper, 100, session);
}
assert.deepEqual(differences, ['2025-1/65']);
for (const asset of assets) {
  const bytes = await fs.readFile(path.join(root, 'public', asset));
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', asset);
}

const validated = { questions: rows.length, aptitude: rows.length - dataset.technical.length,
  technical: dataset.technical.length, papers: sessions.length, images: assets.size, answerKeyDifferences: differences };

function plan(chapters) {
  const byChapter = new Map(chapters.map(chapter => [chapterKey(chapter), chapter]));
  const existing = new Map();
  for (const chapter of chapters) {
    for (const q of chapter.questions ?? []) {
      if (!isRecentCS(q)) continue;
      const row = lookup.get(q.id);
      assert.ok(row, 'Review the unmatched recent question before importing: ' + q.id);
      const slot = slotOf(row.question);
      assert.ok(!existing.has(slot), 'Duplicate source question ' + slot);
      existing.set(slot, { chapter, q });
    }
  }

  const additions = new Map();
  const counts = Object.fromEntries(sessions.map(session => [session, { previouslyPresent: 0, added: 0, moved: 0 }]));
  for (const row of slots.values()) {
    const { question: expected, legacy } = row;
    const slot = slotOf(expected);
    const destination = chapterKey(row);
    const current = existing.get(slot);
    assert.ok(byChapter.has(destination), 'Missing destination chapter for ' + slot);
    let q = expected;
    if (current) {
      const { chapter, q: prior } = current;
      const inPlace = chapterKey(chapter) === destination;
      const sameSource = prior.source?.sha256 === expected.source.sha256
        && prior.source?.questionNumber === expected.paperQuestionNumber && slotOf(prior) === slot;
      counts[sessionOf(expected)].previouslyPresent++;
      if (!inPlace) counts[sessionOf(expected)].moved++;
      if (sameSource) {
        assert.ok(inPlace && answerMatches(prior, officialAnswer(expected)), 'Review existing source or answer edits for ' + slot);
        q = prior;
      } else {
        assert.ok(legacy && prior.id === legacy.id && chapterKey(chapter) === chapterKey(legacy)
          && questionContentHash(prior) === legacy.contentSha256 && !prior.isPosLocked, 'Review changed legacy content for ' + slot);
        q = {
          ...prior,
          ...(legacy.usePaperContent && {
            text: expected.text, code: expected.code, diagram: expected.diagram, ext: expected.ext,
            optA: expected.optA, optB: expected.optB, optC: expected.optC, optD: expected.optD,
            isCodeOptions: expected.isCodeOptions ?? false,
          }),
          year: expected.year, setNum: expected.setNum, examPaper: expected.examPaper,
          paperQuestionNumber: expected.paperQuestionNumber, marks: expected.marks,
          questionType: expected.questionType, correctOptions: expected.correctOptions,
          natAnswer: expected.natAnswer, natRange: expected.natRange ?? null,
          answerDisposition: 'standard', specialNote: '', isProof: false, manualReview: false,
          gateOverflowUrl: expected.gateOverflowUrl, source: expected.source,
        };
      }
    } else {
      counts[sessionOf(expected)].added++;
    }
    const group = additions.get(destination) ?? [];
    group.push(q);
    additions.set(destination, group);
  }

  const updates = [];
  for (const [key, before] of byChapter) {
    const original = before.questions ?? [];
    const prior = original.filter(q => !isRecentCS(q));
    const recent = (additions.get(key) ?? []).sort((a, b) => sessionOf(a).localeCompare(sessionOf(b))
      || Number(a.paperQuestionNumber) - Number(b.paperQuestionNumber));
    if (!recent.length && prior.length === original.length) continue;
    const questions = [...prior, ...recent];
    assert.equal(new Set(questions.map(q => q.id)).size, questions.length, key);
    original.forEach((q, index) => {
      if (q.isPosLocked || index < (before.lockCount ?? 0)) assert.equal(questions[index]?.id, q.id, key);
    });
    if (JSON.stringify(questions) !== JSON.stringify(original)) updates.push({ before, questions });
  }
  return { counts, updates };
}

if (process.argv.includes('--validate')) {
  console.log(JSON.stringify({ mode: 'validate', ...validated }, null, 2));
} else {
  const require = createRequire(import.meta.url);
  require('@next/env').loadEnvConfig(root);
  assert.ok(process.env.MONGODB_URI, 'Configure the editor database in .env.local.');
  const { MongoClient, BSON } = require('mongoose').mongo;
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  const apply = process.argv.includes('--apply');
  try {
    await client.connect();
    const collection = client.db().collection('chapters');
    const { counts, updates } = plan(await collection.find({}).toArray());
    let backup;
    if (apply && updates.length) {
      const directory = path.join(root, 'data', 'backups', 'gate-cs-2025-2026');
      await fs.mkdir(directory, { recursive: true });
      backup = path.join(directory, 'before-' + new Date().toISOString().replace(/[:.]/g, '-') + '.ejson');
      await fs.writeFile(backup, BSON.EJSON.stringify(updates.map(u => u.before), { relaxed: false }), { flag: 'wx' });
      await client.withSession(session => session.withTransaction(async () => {
        const updatedAt = new Date();
        for (const { before, questions } of updates) {
          const result = await collection.updateOne(
            { _id: before._id, updatedAt: before.updatedAt ?? { $exists: false } },
            { $set: { questions, updatedAt } }, { session },
          );
          assert.equal(result.matchedCount, 1, 'Chapter changed during import: ' + chapterKey(before));
        }
      }));
    }
    if (apply) {
      const saved = await collection.find({}).toArray();
      assert.equal(plan(saved).updates.length, 0, 'The re-read did not verify all 260 questions.');
      const byChapter = new Map(saved.map(chapter => [chapterKey(chapter), chapter]));
      for (const { before, questions } of updates) {
        const chapter = byChapter.get(chapterKey(before));
        assert.deepEqual(chapter.questions, questions, chapterKey(before));
        assert.equal(chapter.lockCount, before.lockCount, chapterKey(before));
      }
    }
    console.log(JSON.stringify({
      mode: apply ? 'apply' : 'dry-run', ...validated, sessions: counts, changedChapters: updates.length, backup,
    }, null, 2));
  } finally {
    await client.close();
  }
}
