import { load } from 'cheerio';
import { cleanCourseTitle, courseTitleKey, CourseOutlineError, MAX_COURSE_HTML_BYTES, MAX_OUTLINE_CHAPTERS,
  MAX_OUTLINE_TITLE, MAX_OUTLINE_TOPICS, outlineCounts } from './course-outline.mjs';

const chapterSelector = '.courseItem';
const topicSelector = '.courseSubItem';
const legacyChapter = /^(?:\(\s*old\s*\)|old\b|\[\s*old\s*\])|\(\s*can skip\s*\)/i;
const extraChapter = /^(?:toppers?\b.*notes|handwritten notes|feedback\b|course discussions?\b)/i;
const notes = /\b(?:annotated (?:notes|slides)|handwritten notes)\b|^(?:notes|slides|detailed notes|short notes|feedback|please give us feedback|about module)\b/i;
const practice = /\bquiz\b|^(?:(?:more )?practice(?:\b|\s*&)|(?:gate\s+\d{4}\s+)?(?:homework|question homework)|(?:all\s+)?(?:gate\s+)?pyqs?\b|true\s*[/ -]?\s*false\b|on youtube\b)/i;
const lecturePrefix = /^(?:lecture\s*[:–—-]\s*|(?:lecture[\s_]*\d+\s*[a-z]?(?=\s|[.:_–—-]|$)|\d+[a-z]?(?=\s*[.:–—-]))(?:(?:\s*[.:_–—-])+\s*|\s+|$))/i;
const stem = value => cleanCourseTitle(value.replace(lecturePrefix, '').replace(/^\[optional(?:[^\]]*)\]\s*/i, '')
  .replace(/\s*\[(?:recording|recorded)\]\s*$/i, ''));

function titleOf($, element) {
  const row = $(element);
  return cleanCourseTitle(row.attr('data-title') || row.find('.title').filter((_, title) =>
    $(title).closest(`${chapterSelector}, ${topicSelector}`)[0] === element).first().text());
}

function rowFor($, element, title) {
  if (title.length > MAX_OUTLINE_TITLE) throw new CourseOutlineError(`Chapter and topic titles can contain up to ${MAX_OUTLINE_TITLE} characters.`);
  const id = $(element).attr('data-id') || '';
  return { title, sourceId: /^[a-z0-9_-]{1,100}$/i.test(id) ? id : '' };
}

export function parseCourseHtml(html, { includeLegacy = false } = {}) {
  if (typeof html !== 'string' || !html.trim()) throw new CourseOutlineError('Paste or upload a course outline in HTML format.');
  if (Buffer.byteLength(html, 'utf8') > MAX_COURSE_HTML_BYTES) throw new CourseOutlineError('The course HTML must be 8 MB or smaller.');
  const $ = load(html, {}, false);
  $('script, style, template, noscript').remove();
  const roots = $('.courseItems');
  const rows = roots.length ? roots.find(chapterSelector) : $(chapterSelector);
  const chapters = [];
  const chapterKeys = new Set();
  const chapterIds = new Set();
  let skippedLegacyChapters = 0;

  for (const element of rows) {
    const original = titleOf($, element);
    if (!original || extraChapter.test(original)) continue;
    const legacy = legacyChapter.test(original);
    if (legacy && !includeLegacy) { skippedLegacyChapters++; continue; }
    const title = cleanCourseTitle(original.replace(/^\(?\s*(?:new|old)\b\s*\)?\s*|^\[old\]\s*/i, '')
      .replace(/^(?:module|chapter|unit)\s*\d+\s*[:.–—-]?\s*/i, '').replace(/\s*\(can skip\)\s*$/i, ''));
    if (!title) continue;
    const chapter = rowFor($, element, legacy ? `${title} (old version)` : title);
    const key = courseTitleKey(chapter.title);
    if (chapterKeys.has(key) || (chapter.sourceId && chapterIds.has(chapter.sourceId))) continue;

    const topics = [];
    const topicKeys = new Set();
    const topicIds = new Set();
    for (const entry of $(element).find(topicSelector)) {
      if ($(entry).closest(chapterSelector)[0] !== element) continue;
      const raw = titleOf($, entry);
      const label = stem(raw);
      const type = ($(entry).attr('data-type') || '').toLowerCase();
      if (!label || notes.test(raw) || notes.test(label) || practice.test(label) || /^(?:quiz|test|assignment|discussion|survey)$/.test(type)) continue;
      const topic = rowFor($, entry, label);
      const key = courseTitleKey(label);
      if (topicKeys.has(key) || (topic.sourceId && topicIds.has(topic.sourceId))) continue;
      topicKeys.add(key);
      if (topic.sourceId) topicIds.add(topic.sourceId);
      topics.push(topic);
    }
    if (!topics.length) continue;
    chapterKeys.add(key);
    if (chapter.sourceId) chapterIds.add(chapter.sourceId);
    chapters.push({ ...chapter, topics });
  }

  const counts = outlineCounts(chapters);
  if (!chapters.length) throw new CourseOutlineError(skippedLegacyChapters
    ? 'Only old modules were found. Enable Include old modules to import them.'
    : 'No chapters with learning topics were found. Copy the course outline with its expanded module contents.');
  if (counts.chapters > MAX_OUTLINE_CHAPTERS || counts.topics > MAX_OUTLINE_TOPICS) {
    throw new CourseOutlineError(`An outline can contain up to ${MAX_OUTLINE_CHAPTERS} chapters and ${MAX_OUTLINE_TOPICS} topics.`);
  }
  return { chapters, counts, skippedLegacyChapters };
}
