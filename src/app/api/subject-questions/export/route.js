import { NextResponse } from 'next/server';
import { jsonError, parseJson, rateLimit, requireMutationAccess, validateExportPayload, ValidationError } from '@/lib/api-utils';
import { exportLatexZip } from '@/lib/latex-export.mjs';
import { exportQuestionPdf, PdfExportError } from '@/lib/pdf-export.mjs';
import { createJob } from '@/lib/pdf-jobs.mjs';
import { exportSubjectQuestions, readSubject, subjectExportLimit, subjectIndex, subjectPdfBundleLimit, SubjectRevisionError } from '@/lib/subject-questions-server';
import { ALL_QUESTIONS_CHAPTER, subjectExportRange, SUBJECT_PDF_BUNDLE, subjectPdfPlan } from '@/lib/subject-questions.mjs';

export const runtime = 'nodejs';

const formats = { pdf: 15, 'pdf-bundle': 8, latex: 10, preview: 40, json: 10 };
const attachment = (bytes, filename, type) => new NextResponse(new Uint8Array(bytes), { headers: {
  'Content-Disposition': `attachment; filename="${filename}"`, 'Content-Type': type, 'Cache-Control': 'no-store',
} });

function pdfPayload(subject, questions, pdfSettings, range, order) {
  // The export asset locations come from saved chapters, never browser input.
  const payload = validateExportPayload({ subject, chapter: ALL_QUESTIONS_CHAPTER, questions, pdfSettings });
  payload.questions.forEach((question, i) => {
    question.assetChapter = questions[i].assetChapter;
    if (questions[i].paperReference) question.paperReference = questions[i].paperReference;
  });
  return { ...payload, subjectQuestionRange: range, subjectQuestionOrder: order };
}

async function queuePdf(payload, signal) {
  return NextResponse.json({ job: await createJob(payload, { signal }) }, { status: 202, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  const denied = requireMutationAccess(request);
  if (denied) return denied;
  try {
    const body = await parseJson(request, 16 * 1024);
    const format = body?.format;
    if (typeof format !== 'string' || !Object.hasOwn(formats, format)) throw new ValidationError('Choose an export format.');
    const limit = rateLimit(request, 'subject-question-export-' + format, { limit: formats[format], windowMs: 60_000 });
    if (limit) return limit;
    const subject = readSubject(body.subject);
    if (typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.revision)) throw new ValidationError('Load the subject before exporting.');
    if (!['editable', 'verified'].includes(body.sourceMode)) throw new ValidationError('Choose a question version.');
    const index = await subjectIndex(subject, body.revision, body.order);
    if (format === 'pdf-bundle') {
      let plan;
      try { plan = subjectPdfPlan(index.total, subjectPdfBundleLimit(), { multiple: body.multiple, customSize: body.customSize }); }
      catch (error) { throw new ValidationError(error.message); }
      const questions = await exportSubjectQuestions(index, 1, index.total, body.sourceMode, request.signal);
      // Validate each part with the same PDF limits and settings as a standalone export.
      const parts = plan.parts.map(range => pdfPayload(subject, questions.slice(range.first - 1, range.last), body.pdfSettings, range, index.order));
      return await queuePdf({
        ...parts[0],
        kind: SUBJECT_PDF_BUNDLE,
        partSize: plan.partSize,
        questions: parts.flatMap(part => part.questions),
        subjectQuestionRange: subjectExportRange(1, index.total, index.total),
      }, request.signal);
    }
    let range;
    try { range = subjectExportRange(body.first, body.last, index.total); }
    catch (error) { throw new ValidationError(error.message); }
    const { first, last, count } = range;
    if (format === 'preview' && count !== 1) throw new ValidationError('Choose one preview question.');
    const max = subjectExportLimit();
    if (format !== 'json' && count > max) throw new ValidationError(`Choose up to ${max} questions for each PDF or LaTeX export.`);

    const questions = await exportSubjectQuestions(index, first, count, body.sourceMode, request.signal);
    const filename = `${subject.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'GATE'}-Q${first}-Q${last}`;
    if (format === 'json') return attachment(Buffer.from(JSON.stringify({
      subject, revision: index.revision, order: index.order, sourceMode: body.sourceMode, total: index.total, range, questions,
    }, null, 2)), filename + '.json', 'application/json');

    const payload = pdfPayload(subject, questions, body.pdfSettings, range, index.order);
    if (format === 'pdf') return await queuePdf(payload, request.signal);
    if (format === 'latex') return attachment(await exportLatexZip(payload, { signal: request.signal }), filename + '-LaTeX.zip', 'application/zip');
    payload.pdfSettings = { ...payload.pdfSettings, includeAnswerKey: false, includePageImages: false };
    const result = await exportQuestionPdf(payload, { signal: request.signal });
    return new NextResponse(new Uint8Array(result.pdf), { headers: {
      'Content-Type': 'application/pdf', 'Cache-Control': 'no-store',
      'X-PDF-Warnings': encodeURIComponent(JSON.stringify(result.report.warnings)),
    } });
  } catch (error) {
    if (request.signal.aborted) return jsonError('Export cancelled.', 499);
    if (error instanceof SubjectRevisionError) return jsonError(error.message, 409);
    if (error instanceof ValidationError || error instanceof PdfExportError || error.code === 'ENOENT'
      || /^(?:An image is missing|The export queue is full|An image reference is invalid)/.test(error.message)) return jsonError(error.message, 422);
    console.error('Subject export failed:', error);
    return jsonError('Subject export failed. Please try again.', 500);
  }
}
