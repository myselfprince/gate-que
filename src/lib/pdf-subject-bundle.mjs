import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';
import { exportQuestionPdf, PdfExportError, validPageCounts } from './pdf-export.mjs';
import { publishPdfFile } from './pdf-jobs.mjs';
import { pdfPageImageName, pdfPageImages, renderPdfPageImages } from './pdf-page-images.mjs';
import { pdfBundleRanges } from './subject-questions.mjs';

export const SUBJECT_BUNDLE_WORK = 'bundle-work';

async function writeZip(filename, files, signal) {
  const temporary = filename + '.tmp';
  try {
    const zip = new ZipFile();
    zip.on('error', error => zip.outputStream.destroy(error));
    // PDFs and PNGs are already compressed. Stream them directly from disk.
    for (const { file, name } of files) zip.addFile(file, name, { compress: false });
    const writing = pipeline(zip.outputStream, createWriteStream(temporary), { signal });
    zip.end();
    await writing;
    signal?.throwIfAborted();
    await publishPdfFile(temporary, filename);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function readCompletedPart(directory, range, settings) {
  try {
    const checkpoint = JSON.parse(await fs.readFile(path.join(directory, 'report.json'), 'utf8'));
    if (!validPageCounts(checkpoint.report?.questionPageCounts, range.count, checkpoint.report?.pages) || !checkpoint.report.pageCountVerified
      || !checkpoint.report.linksVerified || !Array.isArray(checkpoint.report.warnings)) return null;
    const pdf = await fs.stat(path.join(directory, 'questions.pdf'));
    if (!pdf.isFile() || pdf.size !== checkpoint.pdfBytes) return null;
    if (settings.includeAnswerKey) {
      const answer = await fs.stat(path.join(directory, 'answers.pdf'));
      if (!answer.isFile() || answer.size !== checkpoint.answerBytes) return null;
    }
    const images = settings.includePageImages ? await pdfPageImages(path.join(directory, 'images')) : [];
    return !settings.includePageImages || images.length === checkpoint.report.pages ? { report: checkpoint.report, images } : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function buildPart(payload, range, directory, options) {
  const questions = payload.questions.slice(range.first - 1, range.last);
  const pdfSettings = range.title ? { ...payload.pdfSettings, titleText: range.title } : payload.pdfSettings;
  const result = await exportQuestionPdf({ ...payload, questions, pdfSettings }, {
    ...options,
    pageOffset: range.pageOffset ?? range.first - 1, pageTotal: range.pageTotal ?? payload.questions.length,
    checkpointDirectory: path.join(directory, 'checkpoints'),
  });
  const filename = path.join(directory, 'questions.pdf');
  await fs.writeFile(filename, result.pdf);
  if (result.answerKey) await fs.writeFile(path.join(directory, 'answers.pdf'), result.answerKey);
  let images = [];
  if (payload.pdfSettings.includePageImages) {
    await options.onProgress({ completed: range.count, phase: 'images' });
    images = await renderPdfPageImages(filename, path.join(directory, 'images'), result.report.pages, options.signal);
  }
  options.signal?.throwIfAborted();
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify({
    report: result.report, pdfBytes: result.pdf.length, answerBytes: result.answerKey?.length,
  }));
  return { report: result.report, images };
}

export async function exportSubjectPdfBundle(payload, { directory, signal, onProgress }) {
  const { questions, partSize, pdfSettings } = payload;
  if (!Number.isSafeInteger(partSize) || partSize < 1 || partSize > 150 || !questions.length) {
    throw new PdfExportError('Saved PDF bundle has an invalid split size or question count.');
  }
  const ranges = pdfBundleRanges(questions.length, partSize, payload.sections);
  const files = [], images = [], parts = [], warnings = [];
  const width = Math.max(3, String(questions.length).length);
  const questionLabel = number => 'Q' + String(number).padStart(width, '0');
  let reusedParts = 0;
  for (const [index, range] of ranges.entries()) {
    signal?.throwIfAborted();
    const currentPart = index + 1;
    const partDirectory = path.join(directory, SUBJECT_BUNDLE_WORK, 'part-' + currentPart);
    const filename = range.filename || `Part-${String(currentPart).padStart(String(ranges.length).length, '0')}-${questionLabel(range.first)}-${questionLabel(range.last)}.pdf`;
    const progress = ({ completed, phase = 'compiling' }) => onProgress({
      currentPart, completedParts: index, completed: range.first - 1 + completed, phase,
    });
    await progress({ completed: 0 });
    let part = await readCompletedPart(partDirectory, range, pdfSettings);
    if (part) reusedParts++;
    else {
      try {
        part = await buildPart(payload, range, partDirectory, { assetDirectory: path.join(directory, 'images'), signal, onProgress: progress });
      } catch (error) {
        if (signal?.aborted) throw error;
        throw new PdfExportError(`Part ${currentPart} (Q${range.first}–Q${range.last}): ${error.message}`,
          { ...error.details, bundlePart: currentPart, range }, error);
      }
    }
    files.push({ file: path.join(partDirectory, 'questions.pdf'), name: filename });
    if (pdfSettings.includeAnswerKey) files.push({ file: path.join(partDirectory, 'answers.pdf'), name: 'Answer-keys/' + filename });
    if (part.images.length) {
      let page = 0;
      for (const [i, count] of part.report.questionPageCounts.entries()) {
        for (let continuation = 0; continuation < count; continuation++) {
          images.push({ file: part.images[page++], name: pdfPageImageName(range.first + i, continuation) });
        }
      }
    }
    const continuedQuestions = part.report.questionPageCounts.flatMap((count, i) => count === 2 ? [range.first + i] : []);
    parts.push({ number: currentPart, ...range, filename, pages: part.report.pages,
      textBoundsChecked: part.report.textBoundsChecked, ...(continuedQuestions.length && { continuedQuestions }),
      ...(part.report.answerKeyPages && { answerKeyPages: part.report.answerKeyPages }) });
    warnings.push(...part.report.warnings.map(warning => ({ ...warning, bundlePart: currentPart })));
    await onProgress({ currentPart, completedParts: currentPart, completed: range.last, phase: 'compiling' });
  }

  await onProgress({ completedParts: parts.length, completed: questions.length, phase: 'packaging' });
  const report = {
    questions: questions.length, pages: parts.reduce((sum, part) => sum + part.pages, 0), partSize, parts, reusedParts, warnings,
    pageCountVerified: true, linksVerified: true, textBoundsChecked: parts.every(part => part.textBoundsChecked),
    imagesAvailable: images.length > 0,
  };
  if (images.length) await writeZip(path.join(directory, 'images.zip'), images, signal);
  const reportFile = path.join(directory, 'report.json');
  await fs.writeFile(reportFile, JSON.stringify(report, null, 2));
  await writeZip(path.join(directory, 'parts.zip'), [...files, { file: reportFile, name: 'export-qa.json' }], signal);
  return report;
}
