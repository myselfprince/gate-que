import { canSyncQuestions } from '@/lib/auth';
import { jsonError, parseJson, rateLimit, requireMutationAccess, unexpectedError, ValidationError } from '@/lib/api-utils';
import { commitQuestionSync, previewQuestionSync, QuestionSyncConflict, readSyncSource } from '@/lib/question-sync-server';
import { SubjectRevisionError } from '@/lib/subject-questions-server';

export const runtime = 'nodejs';

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  if (!canSyncQuestions(request)) return jsonError('An administrator session is required.', 403);
  const limited = rateLimit(request, 'question-sync', { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const { signal } = request;
  try {
    const { action, source, draft, token } = await parseJson(request, 256 * 1024) || {};
    if (action !== 'preview' && action !== 'apply') throw new ValidationError('Choose whether to preview or update the question.');
    if (action === 'apply' && (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))) {
      throw new ValidationError('Review the proposed changes before updating the question.');
    }
    const plan = await previewQuestionSync(readSyncSource(source), draft, signal);
    signal.throwIfAborted();
    if (action === 'preview') return Response.json(plan.preview);
    if (plan.preview.token !== token) throw new QuestionSyncConflict();
    if (plan.preview.validationError) throw new ValidationError(plan.preview.validationError);
    if (plan.preview.changedCount) await commitQuestionSync(plan);
    return Response.json({ success: true, changedCount: plan.preview.changedCount });
  } catch (error) {
    if (signal.aborted && (error === signal.reason || error instanceof ValidationError)) return new Response(null, { status: 499 });
    if (error instanceof ValidationError) return jsonError(error.message, 422);
    if (error instanceof QuestionSyncConflict || error instanceof SubjectRevisionError) return jsonError(error.message, 409);
    if (error.code === 20) return jsonError('Question sync needs a MongoDB deployment that supports transactions.', 503);
    console.error('Question sync failed:', error);
    return unexpectedError();
  }
}
