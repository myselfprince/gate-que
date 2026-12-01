import { NextResponse } from 'next/server';
import { jsonError, rateLimit, requireMutationAccess, requireReadAccess, unexpectedError } from '@/lib/api-utils';
import { subjectCounts, SubjectRevisionError } from '@/lib/subject-questions-server';

export const runtime = 'nodejs';

async function counts(refresh) {
  try {
    return NextResponse.json({ subjects: await subjectCounts(refresh) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof SubjectRevisionError) return jsonError('Questions changed while counting. Try updating the counts again.', 409);
    console.error('Subject counts could not be loaded:', error);
    return unexpectedError();
  }
}

export async function GET(request) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  return counts(false);
}

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'subject-question-counts', { limit: 5, windowMs: 60_000 });
  if (limited) return limited;
  return counts(true);
}
