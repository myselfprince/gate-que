import { CN_SUBJECT } from './cn-topics.mjs';
import { formatCourseOutline } from './course-outline.mjs';
import { PDF_SUBJECTS, PROJECT_PATH } from './pdf-tracker.mjs';
import { GATEOVERFLOW_ROOT } from './topic-answer-prompt.mjs';

export function madeEasyChapterSource(subject) {
  // The syllabus includes General Aptitude, but the supplied MadeEasy folder does not.
  return subject === '13. General Aptitude' ? undefined : PDF_SUBJECTS.find(row => row.name === subject);
}

export function buildTopicwisePyqPrompt(subject, chapters, origin) {
  const courseOutlineUrl = new URL('/course-outline', origin).href;
  const topicwiseUrl = new URL('/topicwise', origin).href;
  const subjectName = subject.replace(/^\d+\.\s*/, '');
  const madeEasy = madeEasyChapterSource(subject);
  const madeEasyOutline = madeEasy
    ? [madeEasy.path, ...madeEasy.files.map(({ filename }) => `- ${filename}`)].join('\n')
    : 'No MadeEasy chapter list was supplied for this subject. Use the saved course outline and the available PYQ sources.';
  const cnContext = subject === CN_SUBJECT
    ? 'Computer Networks (CN) is already implemented. Verify its current distribution and downloads against the outlines below and fill any confirmed gaps.'
    : 'Computer Networks (CN) is already implemented. Use its chapter and subtopic browsing, year sorting, and downloads as the working example.';

  return `Add topic-wise GATE previous-year questions (PYQs) for ${subjectName} to ${topicwiseUrl}.

Work in ${PROJECT_PATH}. Read AGENTS.md and the relevant installed Next.js docs before changing code. Use the app's current host and port if it has moved since this prompt was copied. Limit the PYQ work to the workspace subject "${subject}". ${cnContext}

1. Compare the saved course outline and the MadeEasy chapter PDFs below. Choose whichever distribution best fits the actual questions, or combine them into a practical chapter and subtopic hierarchy. Treat alternate PDF filenames for the same chapter as one chapter. Briefly explain the distribution you chose.
2. Review the app's existing subject questions and year papers. Use the GATE Overflow PYQ PDFs for all years at ${GATEOVERFLOW_ROOT} if you need to check coverage, classify questions, or verify their exam year, set, or question number. Reuse existing question records and PDF export helpers. Match duplicate copies by question and paper identity, and report uncertain assignments or years.
3. Implement the selected distribution on ${topicwiseUrl}. Make this subject browsable by chapter and subtopic, with questions grouped and sorted by exam year within each. Make each chapter and subtopic downloadable as a PDF in the selected year order. Keep the existing subjects and downloads working.
4. Verify the subject's coverage, chapter and subtopic assignments, year ordering, and downloads. Report the implemented distribution, question counts, and any unresolved items.

SAVED COURSE OUTLINE (${courseOutlineUrl})

${formatCourseOutline(subjectName, chapters)}

MADEEASY CHAPTER DISTRIBUTION (chapter PDF filenames)

${madeEasyOutline}`;
}
