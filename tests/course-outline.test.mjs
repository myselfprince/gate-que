import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCourseHtml } from '../src/lib/course-html.mjs';
import { addedOutlineCounts, CourseOutlineError, formatCourseOutline, mergeCourseOutline } from '../src/lib/course-outline.mjs';
import { buildTopicwisePyqPrompt, madeEasyChapterSource } from '../src/lib/course-outline-pyq-prompt.mjs';

const topic = (title, sourceId, type = 'video') => `<div class="courseSubItem courseItem__id" data-id="${sourceId}" data-type="${type}" data-title="${title}"></div>`;
const chapter = (title, sourceId, ...items) => `<div class="accordion courseItem" data-id="${sourceId}" data-title="${title}">
  <div class="courseSubItems">${items.join('')}</div></div>`;
const wrap = (...modules) => `<div class="courseItems accordion-container">${modules.join('')}</div>`;

test('extracts titled and unnumbered lessons, skips resources, and keeps modules with the same number distinct', () => {
  const html = wrap(
    chapter('NEW Module 4: Syntax Directed Translation &amp; SDD', 'mod-a',
      topic('Lecture 1A - Semantic Analysis', 'lecture-1'),
      topic('Lecture 1 Annotated Notes for Semantic Analysis', 'notes', 'pdf'),
      topic('Annotated Slides of Lecture 1A', 'slides', 'article'),
      topic('Lecture 2 b. Syntax Directed Definitions', 'lecture-2', 'liveclass'),
      topic('Practice &amp; GATE PYQs of SDD', 'practice', 'article'),
      topic('Compiler Design 2026 Quiz 1 Solution', 'quiz', 'liveclass')),
    chapter('Module 4 - Intermediate Code &amp; Code Optimization', 'mod-b',
      topic('8a. Directed Acyclic Graph', 'dag'), topic('Lecture: Liveness Analysis [Recording]', 'liveness'),
      topic(' Liveness Analysis ', 'liveness-replay'), topic('Code Optimization', 'optimization', 'article')),
    chapter('(OLD) Module 3: Syntax Directed Translation (CAN SKIP)', 'legacy', topic('SDT', 'old-lecture')),
    chapter('Toppers\' Handwritten Notes', 'notes', topic('Detailed Notes', 'topper', 'article')),
    '<template><div class="courseItem" data-title="Hidden module"></div></template>',
  );
  const result = parseCourseHtml(html);
  assert.deepEqual(result.counts, { chapters: 2, topics: 5 });
  assert.equal(result.skippedLegacyChapters, 1);
  assert.deepEqual(result.chapters.map(row => row.title), ['Syntax Directed Translation & SDD', 'Intermediate Code & Code Optimization']);
  assert.deepEqual(result.chapters.flatMap(row => row.topics.map(topic => topic.title)), [
    'Semantic Analysis', 'Syntax Directed Definitions', 'Directed Acyclic Graph', 'Liveness Analysis', 'Code Optimization',
  ]);
  assert.deepEqual(parseCourseHtml(html, { includeLegacy: true }).counts, { chapters: 3, topics: 6 });
});

test('reads title markup as text and rejects unsupported and empty outlines', () => {
  const html = `<div class="courseItem"><div class="title">Application Layer</div>
    <div class="courseSubItem"><div class="title"><strong>DNS</strong> &amp; HTTP<script>bad</script></div></div></div>`;
  assert.deepEqual(parseCourseHtml(html).chapters, [{ title: 'Application Layer', sourceId: '', topics: [{ title: 'DNS & HTTP', sourceId: '' }] }]);
  assert.throws(() => parseCourseHtml('<section>Something else</section>'), CourseOutlineError);
  assert.throws(() => parseCourseHtml(wrap(chapter('Lecture Notes', 'notes', topic('Short Notes', 'note', 'pdf')))), /No chapters/);
});

test('repeat imports are unchanged and partial imports add and rename without removing saved topics', () => {
  const initial = parseCourseHtml(wrap(chapter('Compiler Overview', 'compiler',
    topic('Lecture 1 - Tokenization', 'one'), topic('Lecture 2 - Compiler Phases', 'two')),
  chapter('Parsing', 'parsing', topic('LR(0)', 'lr0')))).chapters;
  const first = mergeCourseOutline([], initial);
  assert.equal(first.changes.length, 2);
  assert.deepEqual(addedOutlineCounts(first.changes), { chapters: 2, topics: 3 });
  assert.deepEqual(mergeCourseOutline(first.chapters, initial).changes, []);

  const partial = parseCourseHtml(wrap(chapter('Compiler Overview and Lexical Analysis', 'compiler',
    topic('Lecture 3 - Lexical Tokenization', 'one'), topic('DFA-based Lexers', 'three')))).chapters;
  const second = mergeCourseOutline(first.chapters, partial);
  assert.deepEqual(second.counts, { chapters: 2, topics: 4 });
  assert.deepEqual(addedOutlineCounts(second.changes), { chapters: 0, topics: 1 });
  assert.deepEqual(second.changes, [{ title: 'Compiler Overview and Lexical Analysis', status: 'updated', previousTitle: 'Compiler Overview', topics: [
    { title: 'Lexical Tokenization', status: 'updated', previousTitle: 'Tokenization' }, { title: 'DFA-based Lexers', status: 'added' },
  ] }]);
  assert.deepEqual(second.chapters[0].topics.map(row => row.title), ['Lexical Tokenization', 'Compiler Phases', 'DFA-based Lexers']);
  assert.deepEqual(mergeCourseOutline(second.chapters, partial).changes, []);
  assert.equal(formatCourseOutline('Compiler Design', second.chapters), [
    'Compiler Design', '', '1. Compiler Overview and Lexical Analysis', '   - Lexical Tokenization', '   - Compiler Phases',
    '   - DFA-based Lexers', '', '2. Parsing', '   - LR(0)',
  ].join('\n'));
  assert.throws(() => mergeCourseOutline(initial, parseCourseHtml(wrap(chapter('Compiler Overview', 'compiler',
    topic('Compiler Phases', 'one')))).chapters), /conflicts with another saved entry/);
});

test('generates a subject-specific PYQ prompt from the saved topics and GATE Overflow folder', () => {
  const prompt = buildTopicwisePyqPrompt('7. Algorithms', [
    { title: 'Design Techniques', topics: [{ title: 'Optimal Substructure' }, { title: 'State Transitions' }] },
    { title: 'Complexity', topics: [{ title: 'Reductions' }] },
  ], 'http://localhost:4017');
  assert.match(prompt, /for Algorithms to http:\/\/localhost:4017\/topicwise/);
  assert.match(prompt, /SAVED COURSE OUTLINE \(http:\/\/localhost:4017\/course-outline\)/);
  assert.doesNotMatch(prompt, /localhost:3001/);
  assert.ok(prompt.includes(String.raw`Work in D:\Projects\All Projects and Data\gate-pyq-YT-app.`));
  assert.ok(prompt.includes(String.raw`D:\Gateoverflow pyq pdfs`));
  assert.doesNotMatch(prompt, /MadeEasy|G\.7z|extract/i);
  assert.match(prompt, /1\. Design Techniques\n   - Optimal Substructure\n   - State Transitions\n\n2\. Complexity\n   - Reductions/);
});

test('uses the existing CN implementation and supports General Aptitude prompts', () => {
  const chapters = [{ title: 'Sample chapter', topics: [{ title: 'Sample topic' }] }];
  const origin = 'https://workspace.example.com';
  const cnPrompt = buildTopicwisePyqPrompt('3. Computer Networks', chapters, origin);
  assert.match(cnPrompt, /Verify its current distribution/);
  assert.match(cnPrompt, /https:\/\/workspace\.example\.com\/topicwise/);
  assert.match(cnPrompt, /https:\/\/workspace\.example\.com\/course-outline/);
  assert.equal(madeEasyChapterSource('13. General Aptitude'), undefined);
  const aptitudePrompt = buildTopicwisePyqPrompt('13. General Aptitude', chapters, origin);
  assert.match(aptitudePrompt, /for General Aptitude/);
  assert.doesNotMatch(aptitudePrompt, /MadeEasy/i);
});
