import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { jobDirectory, readJob } from '@/lib/pdf-jobs.mjs';
import { jsonError, requireReadAccess } from '@/lib/api-utils';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';

export const runtime = 'nodejs';
export async function GET(request, { params }) {
  const denied = requireReadAccess(request);
  if (denied) return denied;
  try {
    const { id } = await params;
    const job = await readJob(id);
    if (!job) return jsonError('Export not found.', 404);
    if (job.status !== 'completed') return jsonError('This export is not ready.', 409);
    const query = new URL(request.url).searchParams;
    const bundle = job.kind === SUBJECT_PDF_BUNDLE;
    const kind = query.get('kind') || (bundle ? 'zip' : 'pdf');
    const files = { pdf: ['complete.pdf', 'application/pdf'], zip: ['parts.zip', 'application/zip'], report: ['report.json', 'application/json'], images: ['images.zip', 'application/zip'], answers: ['answer-key.pdf', 'application/pdf'] };
    if (!Object.hasOwn(files, kind) || (bundle && !['zip', 'report', 'images'].includes(kind))) return jsonError('Unknown download format.');
    const [file, type] = files[kind];
    const inline = kind === 'pdf' && query.get('inline') === '1';
    const range = job.subjectQuestionRange;
    const prefix = /^[a-z0-9-]+$/i.test(job.downloadName || '') ? job.downloadName
      : range ? `${job.subject.replace(/[^a-z0-9]+/gi, '-')}-Q${range.first}-Q${range.last}` : `G4Gate-${job.total}`;
    const suffix = { pdf: 'questions.pdf', zip: bundle ? 'all-pdfs.zip' : range ? 'parts.zip' : 'questions.zip', report: range ? 'report.json' : 'questions.json',
      images: range ? 'page-images.zip' : 'questions.zip', answers: 'answer-key.pdf' };
    const handle = await fs.open(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ jobDirectory(id), file), 'r');
    try {
      const { size } = await handle.stat();
      const stream = Readable.toWeb(handle.createReadStream(), {
        strategy: { highWaterMark: 256 * 1024, size: chunk => chunk.byteLength },
      });
      return new NextResponse(stream, { headers: { 'Content-Type': type, 'Content-Length': String(size),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${prefix}-${suffix[kind]}"`,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    } catch (error) {
      await handle.close();
      throw error;
    }
  } catch { return jsonError('Export file unavailable.', 404); }
}
