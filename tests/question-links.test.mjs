import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chapterQuestionHref, findChapterQuestionLink, findTopicQuestionPlacements, questionLoginDestination,
  questionLoginHref, readChapterQuestionLink, topicQuestionHref,
} from '../src/lib/question-links.mjs';
import { yearwiseHref, yearwiseQuestionIndex } from '../src/lib/yearwise.mjs';
import { readYearwisePaper } from '../src/lib/yearwise-server.mjs';

const location = { subject: '3. Computer Networks', chapter: '3. TCP, UDP and IP', position: 36 };
const original = { id: 'cn-2004-55', text: 'Routing table', optA: 'Eth0', optB: 'Eth1', correctOptions: ['A'] };
const parse = href => new URL(href, 'https://workspace.example').searchParams;

test('chapter links keep the saved row across content edits and reordering', () => {
  for (const view of ['dashboard', 'subject']) {
    const href = chapterQuestionHref(view, location, original);
    const params = parse(href);
    assert.equal(params.get('subject'), location.subject);
    assert.equal(params.get('chapter'), location.chapter);
    const link = readChapterQuestionLink(params);
    const updated = { ...original, text: 'Corrected wording' };
    assert.deepEqual(findChapterQuestionLink([{ id: 'other' }, updated], link), { question: updated, position: 1 });
    assert.equal(findChapterQuestionLink([{ ...original, id: 'another-copy' }], link), null);
  }
});

test('old links to duplicate or missing IDs identify only the reviewed version', () => {
  const duplicate = { ...original, correctOptions: ['B'] };
  const href = chapterQuestionHref('dashboard', location, original, true);
  const link = readChapterQuestionLink(parse(href));
  assert.deepEqual(findChapterQuestionLink([duplicate, original], link), { question: original, position: 1 });
  assert.equal(findChapterQuestionLink([duplicate], link), null);

  const legacy = { text: 'Older question without an ID', natAnswer: '3' };
  const legacyLink = readChapterQuestionLink(parse(chapterQuestionHref('subject', location, legacy)));
  assert.equal(findChapterQuestionLink([original, legacy], legacyLink).question, legacy);
  assert.equal(findChapterQuestionLink([legacy, legacy], legacyLink), null);
});

test('yearwise uses the archived question number and retains the exam and session', async () => {
  const paper = await readYearwisePaper('gate-cs-2004');
  const href = yearwiseHref(paper, 55);
  assert.equal(href, '/yearwise?year=2004&paper=CS&question=55');
  const index = yearwiseQuestionIndex(paper.questions, parse(href).get('question'));
  assert.equal(index, 54);
  assert.match(paper.questions[index].text, /routing table of a router/);
  assert.equal(yearwiseQuestionIndex(paper.questions, '999'), -1);
  assert.equal(yearwiseHref(await readYearwisePaper('gate-cs-2015-2'), 12), '/yearwise?year=2015&paper=CS&set=2&question=12');
});

test('topic links retain the placement and find the stable archive identity after the backing copy changes', () => {
  const topic = { subject: location.subject, topic: 'ip-routing', subtopic: 'tables', id: 'gate-cs-2004-q-55' };
  const href = topicQuestionHref(topic);
  assert.equal(parse(href).get('question'), topic.id);
  assert.equal(parse(href).get('subtopic'), 'tables');
  const question = { id: 'chapter-copy-now-displayed', topicQuestionId: topic.id, subtopic: 'general' };
  assert.deepEqual(findTopicQuestionPlacements(new Map([['ip-routing', [question]]]), topic.id),
    [{ topic: 'ip-routing', subtopic: 'general', question }]);
});

test('login returns to a local question link and rejects external destinations', () => {
  const href = chapterQuestionHref('dashboard', location, original);
  assert.equal(questionLoginDestination(parse(questionLoginHref(href)).get('next')), href);
  for (const unsafe of ['//elsewhere.example/?question=55', '/\\elsewhere.example/?question=55',
    'https://elsewhere.example/topicwise?question=55', '/api/chapters?question=55']) {
    assert.equal(questionLoginDestination(unsafe), '/');
  }
});
