import assert from 'node:assert/strict';
import test from 'node:test';
import { TCP_UDP_IP_IMPORT } from '../data/imports/cn-tcp-udp-ip.mjs';
import { collectLatexImageEntries } from '../src/lib/latex-source.mjs';
import { loadPaperReferences } from '../src/lib/paper-reference-server.mjs';
import { storedAnswerText } from '../src/lib/question-answers.mjs';
import {
  applyYearwiseQuestionEdit, buildSyncArchive, changedSyncFields, describeSyncCopy, matchSyncCopies,
  questionSyncFields, syncQuestionContent,
} from '../src/lib/question-sync.mjs';
import { applyTopicEvents } from '../src/lib/topic-placements.mjs';
import { applyTopicFields } from '../src/lib/topic-question-edit.mjs';
import { questionDiagramUrl } from '../src/lib/year-paper-assets.mjs';
import { readYearwiseArchive } from '../src/lib/yearwise-server.mjs';

test('a reviewed chapter copy links to the same archived question even after editing the wording', async () => {
  const [papers, resolve] = await Promise.all([readYearwiseArchive(), loadPaperReferences()]);
  const { questions, subject, chapter } = TCP_UDP_IP_IMPORT;
  const [companion, target] = questions.slice(11, 13);
  const archive = buildSyncArchive(papers);
  const reference = resolve(target, subject, chapter);
  const archiveKey = archive.find(target, reference);
  assert.ok(archiveKey.startsWith('gate-cs-2004:'));
  assert.notEqual(archiveKey, archive.find(companion, resolve(companion, subject, chapter)));
  const edited = { ...target, syncKey: archiveKey, text: 'Corrected wording after synchronization.' };
  assert.equal(archive.find(edited, resolve(edited, subject, chapter)), archiveKey);
  assert.equal(resolve(edited, subject, chapter).paperSlug, 'gate-cs-2004');
});

test('matching keeps different sessions and overlapping aptitude and CS printed numbers distinct', async () => {
  const archive = buildSyncArchive(await readYearwiseArchive());
  const unknown = { year: '2015', examPaper: 'CS', setNum: '1', paperQuestionNumber: '1' };
  assert.equal(archive.find(unknown), '');
  const ga = archive.find(unknown, { ...unknown, number: 'GA Q1' });
  const cs = archive.find(unknown, { ...unknown, number: 'CS Q1' });
  assert.notEqual(ga, cs);
  assert.equal(ga, 'gate-cs-2015-1:1');
  assert.equal(cs, 'gate-cs-2015-1:11');
  const origin = { identity: describeSyncCopy({ ...unknown, id: 'same-id' }, null, ga) };
  const otherSection = { identity: describeSyncCopy({ ...unknown, id: 'same-id' }, null, cs) };
  const otherSet = { identity: describeSyncCopy({ ...unknown, id: 'same-id', setNum: '2' }, null, 'gate-cs-2015-2:1') };
  const duplicate = { identity: describeSyncCopy({ ...unknown, id: 'duplicate' }, null, ga) };
  assert.deepEqual([...matchSyncCopies(origin, [otherSection, otherSet, duplicate]).matches], [origin, duplicate]);
  const ambiguous = { identity: describeSyncCopy({ year: '2015', id: 'same-id' }) };
  assert.throws(() => matchSyncCopies(ambiguous, [origin, otherSection]), /multiple exam questions/);
});

test('a synced key supersedes older answer alternatives on the paper and in every topic placement', () => {
  const original = { text: 'Old wording', questionType: 'MCQ', optA: 'A', optB: 'B', correctOptions: ['A'],
    acceptedOptionSets: [['A'], ['B']], answer: '(A) or (B)', answerStatus: 'keyed', number: 8 };
  const proposed = syncQuestionContent({ ...original, text: 'Corrected wording', optB: 'Updated option', correctOptions: ['B'],
    acceptedOptionSets: null });
  assert.deepEqual(changedSyncFields(syncQuestionContent(original), proposed), ['text', 'optB', 'correctOptions', 'acceptedOptionSets']);
  const fields = questionSyncFields(proposed);
  const corrected = applyYearwiseQuestionEdit({ slug: 'gate-cs-2005' }, original, fields);
  assert.equal(corrected.number, original.number);
  assert.equal(corrected.answer, '(B)');
  assert.equal(corrected.acceptedOptionSets, undefined);
  const placements = ['chapter/one', 'chapter/two'];
  const journal = applyTopicEvents([
    { sequence: 1, action: 'copy', questions: [{ id: 'question', placements: { after: placements } }] },
    { sequence: 2, action: 'sync', questions: [{ id: 'question', inheritedFields: ['text'], fields: Object.fromEntries(Object.entries(fields)
      .map(([field, after]) => [field, { after }])) }] },
  ]);
  const topic = journal.edits.get('question');
  assert.deepEqual(topic.placements, placements);
  const inherited = applyTopicFields({ ...original, text: proposed.text }, topic.fields);
  assert.equal(inherited.text, proposed.text);
  assert.equal(topic.fields.text, undefined);
  assert.equal(storedAnswerText(inherited), '(B)');
  const written = syncQuestionContent({ text: 'Prove the claim.', questionType: 'SUBJECTIVE', natAnswer: 'A corrected proof.' });
  assert.equal(applyYearwiseQuestionEdit({ slug: 'gate-cs-2005' }, original, questionSyncFields(written)).answer, 'A corrected proof.');
});

test('copied figures and option images use the original location in previews and exports', () => {
  const assetSource = { subject: 'yearwise', chapter: 'gate-cs-2005' };
  const original = { text: 'Consider [MATH_1].', diagram: 'equation-001', optA: 'IMG:answer-A', ext: '.png' };
  const version = syncQuestionContent(original, assetSource);
  const chapter = { ...version, subject: '3. Computer Networks', assetChapter: '3. TCP, UDP and IP' };
  assert.equal(questionDiagramUrl(chapter, 'answer-A'), '/yearwise/gate-cs-2005/answer-A.png');
  assert.deepEqual(collectLatexImageEntries([chapter]).map(({ subject, chapter, source }) => [subject, chapter, source]),
    [['yearwise', 'gate-cs-2005', 'equation-001.png'], ['yearwise', 'gate-cs-2005', 'answer-A.png']]);
});
