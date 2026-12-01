import { NextResponse } from 'next/server';
import { exportLatexZip } from '@/lib/latex-export.mjs';
import { withExportPaperReferences } from '@/lib/paper-reference-server.mjs';
import { jsonError, parseJson, rateLimit, requireMutationAccess, validateExportPayload, ValidationError } from '@/lib/api-utils';

export const runtime = 'nodejs';

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  const limited = rateLimit(request, 'export-latex', { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  try {
    const payload = validateExportPayload(await parseJson(request));
    if (!payload.questions.length) return jsonError('At least one question is required for export.');
    return new NextResponse(await exportLatexZip(await withExportPaperReferences(payload), { signal: request.signal }), {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="gate-pyqs-latex.zip"', 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof ValidationError || error.code === 'ENOENT') return jsonError(error.message);
    console.error('LaTeX source export failed:', error);
    return jsonError('LaTeX source export failed. Check the question image references.', 500);
  }
}
