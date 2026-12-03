import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { PDFDocument, PDFName } from 'pdf-lib';
import { load } from 'cheerio';
import { buildQuestionPages } from './question-pages.mjs';
import { collectLatexImageEntries } from './latex-source.mjs';
import { readQuestionExportImage } from './question-export-assets.mjs';
import { preparePdfArtwork } from './pdf-artwork.mjs';
import { normalizePdfSettings, PDF_PAGE_SIZES } from './pdf-settings.mjs';
import { expectedWebsiteLinks, visibleSolutionUrl, visibleGateOverflowUrl } from './pdf-decorations.mjs';
import { addQuestionBookmarks } from './pdf-bookmarks.mjs';
import { buildAnswerKey } from './answer-key.mjs';
import { registerAnswerLayers } from './pdf-answers.mjs';
import { pdfFontFiles } from './pdf-fonts.mjs';
import { runPdfTool } from './pdf-tool.mjs';

export const PDF_BATCH_SIZE = 20;

export function validPageCounts(counts, questions, pages) {
  return Array.isArray(counts) && counts.length === questions && counts.every(count => count === 1 || count === 2)
    && counts.reduce((sum, count) => sum + count, 0) === pages;
}

export class PdfExportError extends Error {
  constructor(message, details = {}, cause) { super(message, { cause }); this.name = 'PdfExportError'; this.details = details; }
}

async function inspectTextBounds(file, count, signal) {
  const { stdout } = await runPdfTool(process.env.PDFTOTEXT_BIN || 'pdftotext', ['-bbox', file, '-'], { timeout: 60_000, maxBuffer: 20 * 1024 * 1024, signal });
  const xml = load(stdout, { xmlMode: true });
  const pages = xml('page').toArray();
  if (pages.length !== count) throw new PdfExportError('Text read-back has an unexpected page count.');
  pages.forEach((page, index) => {
    const width = Number(xml(page).attr('width')), height = Number(xml(page).attr('height'));
    const words = xml(page).find('word').toArray();
    if (!words.length) throw new PdfExportError(`Page ${index + 1} has no readable text.`);
    for (const word of words) {
      const node = xml(word);
      if (Number(node.attr('xMin')) < -1 || Number(node.attr('yMin')) < -1 || Number(node.attr('xMax')) > width + 1 || Number(node.attr('yMax')) > height + 1) throw new PdfExportError(`Text is outside page ${index + 1}. Reduce the font or diagram size.`, { questionIndex: index + 1 });
    }
  });
}

export async function mergeQuestionPdfs(parts, expectedPages, title = 'G4Gate questions', questions = [], questionPageCounts) {
  const merged = await PDFDocument.create();
  for (const part of parts) {
    const document = await PDFDocument.load(part.bytes);
    if (document.getPageCount() !== part.count) throw new PdfExportError(`Part ${part.number} has an unexpected page count.`);
    for (const page of await merged.copyPages(document, document.getPageIndices())) merged.addPage(page);
  }
  if (merged.getPageCount() !== expectedPages) throw new PdfExportError('The completed PDF has an unexpected page count.');
  merged.setTitle(title);
  merged.setAuthor('G4Gate');
  addQuestionBookmarks(merged, questions, questionPageCounts);
  registerAnswerLayers(merged);
  return Buffer.from(await merged.save());
}

// HTTP and CLI share the same compiler. Combining PDF pages does not reflow text.
export async function exportQuestionPdf(payload, {
  projectRoot = process.cwd(), assetDirectory, checkpointDirectory, onProgress = async () => {}, signal,
  pageOffset = 0, pageTotal = payload.questions?.length,
} = {}) {
  const { subject, chapter, questions } = payload;
  if (!Array.isArray(questions) || !questions.length) throw new PdfExportError('At least one question is required.');
  for (const segment of [subject, chapter]) {
    if (typeof segment !== 'string' || !segment.trim() || /[\\/\x00-\x1f]/.test(segment) || segment.includes('..')) throw new PdfExportError('Invalid chapter location.');
  }
  const imageFiles = collectLatexImageEntries(questions);
  const settings = normalizePdfSettings(payload.pdfSettings);
  if (checkpointDirectory) await fs.mkdir(checkpointDirectory, { recursive: true });
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gate-pyq-pdf-'));
  const parts = [];
  const warnings = [];
  const questionPageCounts = [];
  const questionDetails = localIndex => {
    const question = questions[localIndex - 1];
    const questionIndex = question?.assetChapter && Number(question.exportNumber) || pageOffset + localIndex;
    const label = question?.printedLabel || 'Q' + questionIndex;
    return { questionIndex, questionId: question?.id, questionNumber: label.replace(/^Q(?=\d)/, '') };
  };
  let reusedBatches = 0;
  try {
    const preparedImages = path.join(directory, 'images');
    if (imageFiles.length) await fs.mkdir(preparedImages);
    const assetHashes = {};
    const fontFiles = await pdfFontFiles(settings.fontFamily);
    if (fontFiles.length) {
      const fonts = path.join(directory, 'fonts');
      await fs.mkdir(fonts);
      for (const [file, bytes] of fontFiles) {
        signal?.throwIfAborted();
        await fs.writeFile(path.join(fonts, file), bytes);
        assetHashes['fonts/' + file] = createHash('sha256').update(bytes).digest('hex');
      }
    }
    for (const asset of imageFiles) {
      const { file } = asset;
      signal?.throwIfAborted();
      let bytes;
      try { bytes = await readQuestionExportImage(payload, asset, { projectRoot, assetDirectory }); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new PdfExportError(`An image is missing: ${asset.chapter ? asset.chapter + ' / ' : ''}${asset.source}`, { file: asset.source });
      }
      if (!/\.(png|jpe?g)$/i.test(file)) throw new PdfExportError(`Convert ${file} to PNG or JPEG before PDF export.`, { file });
      const artwork = await preparePdfArtwork(file, bytes, settings.theme);
      assetHashes[file] = createHash('sha256').update(artwork).digest('hex');
      await fs.writeFile(path.join(preparedImages, file), artwork);
    }
    for (let index = 0; index < questions.length; index += PDF_BATCH_SIZE) {
      signal?.throwIfAborted();
      const number = parts.length + 1;
      const batch = questions.slice(index, index + PDF_BATCH_SIZE);
      const batchDirectory = path.join(directory, `part-${number}`);
      await fs.mkdir(batchDirectory);
      const tex = buildQuestionPages({ ...payload, questions: batch }, {
        startIndex: index, pageOffset, totalQuestions: pageTotal, imageRoot: '../images', fontRoot: '../fonts',
      });
      const digest = createHash('sha256').update(tex).update(JSON.stringify(assetHashes)).digest('hex');
      const checkpoint = checkpointDirectory && path.join(checkpointDirectory, `part-${number}`);
      if (checkpoint) {
        try {
          const saved = JSON.parse(await fs.readFile(`${checkpoint}.json`, 'utf8'));
          const bytes = await fs.readFile(`${checkpoint}.pdf`);
          const document = await PDFDocument.load(bytes);
          if (saved.digest === digest && validPageCounts(saved.pageCounts, batch.length, document.getPageCount())) {
            parts.push({ number, count: document.getPageCount(), bytes });
            questionPageCounts.push(...saved.pageCounts);
            warnings.push(...saved.warnings);
            reusedBatches++;
            await onProgress({ completed: Math.min(index + batch.length, questions.length), total: questions.length, part: number, reused: true });
            continue;
          }
        } catch { /* incomplete/stale checkpoints are compiled again */ }
      }
      await fs.writeFile(path.join(batchDirectory, 'main.tex'), tex);
      let output;
      try {
        const result = await runPdfTool(process.env.PDFLATEX_BIN || 'pdflatex', ['-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', '-file-line-error', 'main.tex'], {
          cwd: batchDirectory, timeout: 60_000, maxBuffer: 10 * 1024 * 1024, signal,
        });
        output = result.stdout;
      } catch (error) {
        if (signal?.aborted) throw error;
        const markers = [...(error.stdout || '').matchAll(/GATEQUESTION:(\d+)/g)];
        const questionIndex = markers.length ? Number(markers.at(-1)[1]) : index + 1;
        const toolOutput = `${error.stdout || ''}\n${error.stderr || ''}`;
        const reason = error.code === 'ENOENT' ? 'pdflatex is not installed or PDFLATEX_BIN is incorrect.'
          : /locked the package database/i.test(toolOutput) ? 'MiKTeX is busy with another process. Close MiKTeX Console or wait for its updates, then retry.'
          : /fresh TeX installation|The required file could not be found|LaTeX Error: File .+\.sty.+not found/i.test(toolOutput) ? 'The TeX installation needs setup or a missing package. Check MiKTeX Console before retrying.'
          : /Access is denied/i.test(error.stdout || '') ? 'The TeX installation cannot access its configuration folders.'
          : /does not fit at minimum font/.test(error.stdout || '') ? 'This question does not fit at the minimum font size. Reduce its text or diagram size in PDF settings.'
          : error.killed ? 'Compilation timed out.' : 'Check this question’s math, code and image references.';
        const details = questionDetails(questionIndex);
        throw new PdfExportError('PDF failed near export question ' + details.questionNumber + '. ' + reason, { ...details, part: number }, error);
      }
      const batchWarnings = [], pageCounts = [];
      let localIndex = index + 1;
      for (const line of output.split(/\r?\n/)) {
        const current = line.match(/^GATEQUESTION:(\d+)$/);
        if (current) localIndex = Number(current[1]);
        const fit = line.match(/^GATEFIT:(\d+):FONT:(\d+):PAGES:([12])$/);
        const details = questionDetails(localIndex);
        const prefix = 'Question ' + details.questionNumber;
        if (fit) {
          if (Number(fit[1]) !== index + pageCounts.length + 1) throw new PdfExportError('The PDF question layout markers are out of order.');
          pageCounts.push(Number(fit[3]));
          if (Number(fit[2]) < 12) batchWarnings.push({ part: number, ...details, message: prefix + ' uses ' + fit[2] + 'pt body text. Review readability.' });
        } else if (line.startsWith('GATEFITWARNING:')) {
          batchWarnings.push({ part: number, ...details, message: prefix + ' was shrunk below the configured minimum. Review readability.' });
        } else if (line.startsWith('Overfull')) {
          batchWarnings.push({ part: number, ...details, message: prefix + ' has a layout warning (' + line + ').' });
        }
      }
      warnings.push(...batchWarnings);
      const bytes = await fs.readFile(path.join(batchDirectory, 'main.pdf'));
      const count = (await PDFDocument.load(bytes)).getPageCount();
      if (!validPageCounts(pageCounts, batch.length, count)) throw new PdfExportError('PDF part ' + number + ' has an unexpected page count.');
      questionPageCounts.push(...pageCounts);
      if (checkpoint) {
        await fs.writeFile(`${checkpoint}.pdf`, bytes);
        await fs.writeFile(`${checkpoint}.json`, JSON.stringify({ digest, pageCounts, warnings: batchWarnings }));
      }
      parts.push({ number, count, bytes });
      await onProgress({ completed: Math.min(index + batch.length, questions.length), total: questions.length, part: number });
    }
    await onProgress({ completed: questions.length, total: questions.length, phase: 'checking' });
    const pageCount = parts.reduce((total, part) => total + part.count, 0);
    const pdf = await mergeQuestionPdfs(parts, pageCount, subject + ' - ' + chapter, questions, questionPageCounts);
    const document = await PDFDocument.load(pdf);
    const { widthPt, heightPt } = PDF_PAGE_SIZES[settings.pageSize];
    let websiteLinks = 0, solutionLinks = 0;
    const pageQuestions = questions.flatMap((question, i) => Array(questionPageCounts[i]).fill(question));
    for (const [index, page] of document.getPages().entries()) {
      if (Math.abs(page.getWidth() - widthPt) > 1 || Math.abs(page.getHeight() - heightPt) > 1) throw new PdfExportError('Page ' + (index + 1) + ' has unexpected dimensions.');
      const annotations = page.node.Annots();
      const urls = [];
      for (let i = 0; annotations && i < annotations.size(); i++) {
        const annotation = annotations.lookup(i);
        const action = annotation.lookup(PDFName.of('A'));
        if (action?.lookup(PDFName.of('S'))?.toString() === '/URI') urls.push(action.lookup(PDFName.of('URI')).decodeText());
      }
      const websiteCount = expectedWebsiteLinks(settings);
      if (websiteCount) {
        if (urls.filter(url => url === settings.websiteUrl).length < websiteCount) throw new PdfExportError(`Website link missing on page ${index + 1}.`);
        websiteLinks += websiteCount;
      }
      const solutions = [visibleSolutionUrl(pageQuestions[index], settings), visibleGateOverflowUrl(pageQuestions[index], settings)].filter(Boolean);
      for (const solution of solutions) {
        if (!urls.includes(solution)) throw new PdfExportError(`Solution link missing on page ${index + 1}.`);
        solutionLinks++;
      }
    }
    let textBoundsChecked = false;
    await fs.writeFile(path.join(directory, 'complete.pdf'), pdf);
    try {
      await inspectTextBounds(path.join(directory, 'complete.pdf'), pageCount, signal);
      textBoundsChecked = true;
    } catch (error) {
      if (error instanceof PdfExportError || signal?.aborted) throw error;
      warnings.push({ message: 'Text bounds could not be checked. Install Poppler pdftotext or set PDFTOTEXT_BIN, then retry.' });
    }
    let answerKey, answerKeyPages, answerKeyBoundsChecked;
    if (settings.includeAnswerKey) {
      await onProgress({ completed: questions.length, total: questions.length, phase: 'answers' });
      await fs.writeFile(path.join(directory, 'answer-key.tex'), buildAnswerKey(payload));
      try {
        const result = await runPdfTool(process.env.PDFLATEX_BIN || 'pdflatex', ['-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', 'answer-key.tex'], { cwd: directory, timeout: 60_000, maxBuffer: 10 * 1024 * 1024, signal });
        for (const line of result.stdout.split(/\r?\n/).filter(line => /Overfull/.test(line))) warnings.push({ message: `Answer key: ${line}` });
      } catch (error) {
        if (signal?.aborted) throw error;
        const markers = [...(error.stdout || '').matchAll(/GATEANSWER:(\d+)/g)];
        const index = Number(markers.at(-1)?.[1] || 1);
        const question = questions[index - 1];
        const label = question?.assetChapter && question.printedLabel ? question.printedLabel : index;
        throw new PdfExportError(`Answer key failed near question ${label}. Check the stored answer’s math.`, {}, error);
      }
      answerKey = await fs.readFile(path.join(directory, 'answer-key.pdf'));
      answerKeyPages = (await PDFDocument.load(answerKey)).getPageCount();
      answerKeyBoundsChecked = false;
      try { await inspectTextBounds(path.join(directory, 'answer-key.pdf'), answerKeyPages, signal); answerKeyBoundsChecked = true; }
      catch (error) { if (error instanceof PdfExportError || signal?.aborted) throw error; warnings.push({ message: 'Answer-key text bounds could not be checked. Install Poppler pdftotext and retry.' }); }
    }
    return { pdf, parts, answerKey, report: { questions: questions.length, pages: pageCount, questionPageCounts, batches: parts.length, reusedBatches, warnings, pageCountVerified: true, textBoundsChecked, linksVerified: true, websiteLinks, solutionLinks, openLinksInNewTab: settings.openLinksInNewTab, ...(answerKey ? { answerKeyPages, answerKeyBoundsChecked } : {}) } };
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
