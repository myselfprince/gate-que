import { NextResponse } from 'next/server';
import { jsonError, requireReadAccess, unexpectedError, ValidationError } from '@/lib/api-utils';
import { readSubject, subjectExportLimit, subjectIndex, subjectNames, subjectPdfBundleLimit, subjectQuestions, SubjectRevisionError } from '@/lib/subject-questions-server';
import { SUBJECT_QUESTION_BATCH } from '@/lib/subject-questions.mjs';

export const runtime = 'nodejs';

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const params = request.nextUrl.searchParams;
    const subjectName = params.get('subject');
    if (subjectName === null) return NextResponse.json({ subjects: await subjectNames() }, { headers: { 'Cache-Control': 'no-store' } });
    const subject = readSubject(subjectName);
    const offset = Number(params.get('offset') ?? 0);
    const revision = params.get('revision');
    if (!Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && !revision)) {
      throw new ValidationError('Choose a valid question page.');
    }
    const index = await subjectIndex(subject, revision, params.get('order') ?? undefined);
    if (offset > index.total) throw new ValidationError('Choose a valid question page.');
    const questions = await subjectQuestions(index, offset + 1, SUBJECT_QUESTION_BATCH, { browse: true });
    return NextResponse.json({ questions, total: index.total, revision: index.revision, order: index.order, exportLimit: subjectExportLimit(), bundleLimit: subjectPdfBundleLimit() },
      { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ValidationError) return jsonError(error.message);
    if (error instanceof SubjectRevisionError) return jsonError(error.message, 409);
    console.error('Subject questions could not be loaded:', error);
    return unexpectedError();
  }
}
