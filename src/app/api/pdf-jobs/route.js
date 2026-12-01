import { NextResponse } from 'next/server';
import { createJob, createBookJob, listJobs } from '@/lib/pdf-jobs.mjs';
import { withExportPaperReferences } from '@/lib/paper-reference-server.mjs';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';
import { jsonError, parseJson, rateLimit, requireMutationAccess, requireReadAccess, validateExportPayload } from '@/lib/api-utils';

export const runtime = 'nodejs';
export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  const subject = request.nextUrl.searchParams.get('subjectQuestions');
  const jobs = await listJobs();
  const visible = subject === null ? jobs.filter(job => job.kind !== SUBJECT_PDF_BUNDLE)
    : jobs.filter(job => job.subject === subject && job.subjectQuestionRange);
  return NextResponse.json({ jobs: visible.slice(0, 30) },
    { headers: { 'Cache-Control': 'no-store' } });
}
export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'pdf-jobs', { limit: 8, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const body = await parseJson(request);
    if (body.mode === 'book') {
      const job = await createBookJob(body.exportIds, body.title);
      return NextResponse.json({ job }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
    }
    const payload = validateExportPayload(body);
    if (!payload.questions.length) return jsonError('At least one question is required.');
    const job = await createJob(await withExportPaperReferences(payload));
    return NextResponse.json({ job }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Export job creation failed:', error);
    return jsonError(error.code === 'ENOENT' ? 'A question image is missing. Check the diagram references.' : error.message, 400);
  }
}
