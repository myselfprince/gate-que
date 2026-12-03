import { NextResponse } from 'next/server';
import { jsonError, parseJson, rateLimit, requireMutationAccess, requireReadAccess, unexpectedError, ValidationError } from '@/lib/api-utils';
import { parseCourseHtml } from '@/lib/course-html.mjs';
import { CourseOutlineError, MAX_COURSE_HTML_BYTES } from '@/lib/course-outline.mjs';
import { CourseOutlineConflict, listCourseOutlines, readCourseOutline, saveCourseOutline } from '@/lib/course-outline-server';
import { readSubject, subjectNames } from '@/lib/subject-questions-server';

export const runtime = 'nodejs';

function handleError(error) {
  if (error instanceof CourseOutlineError || error instanceof ValidationError) return jsonError(error.message, 422);
  if (error instanceof CourseOutlineConflict) return jsonError(error.message, 409);
  console.error('Course outline request failed:', error);
  return unexpectedError();
}

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const subject = request.nextUrl.searchParams.get('subject');
    let result;
    if (subject === null) {
      const [subjects, savedOutlines] = await Promise.all([subjectNames(), listCourseOutlines()]);
      result = { subjects, savedOutlines };
    } else {
      result = { outline: await readCourseOutline(readSubject(subject)) };
    }
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return handleError(error); }
}

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'course-outline', { limit: 24, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const body = await parseJson(request, MAX_COURSE_HTML_BYTES + 1024 * 1024);
    const { subject, html, includeLegacy = false, action } = body || {};
    if (!['preview', 'save'].includes(action) || typeof includeLegacy !== 'boolean') throw new ValidationError('Choose a valid import action.');
    const name = readSubject(subject);
    const extracted = parseCourseHtml(html, { includeLegacy });
    if (action === 'preview') return NextResponse.json(extracted);
    if (!(await subjectNames()).includes(name)) throw new ValidationError('Choose a subject from the workspace.');
    return NextResponse.json(await saveCourseOutline(name, extracted.chapters));
  } catch (error) { return handleError(error); }
}
