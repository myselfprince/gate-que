import fs from 'node:fs/promises';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { exportQuestionPdf } from '../src/lib/pdf-export.mjs';
import { exportPdfBook } from '../src/lib/pdf-book.mjs';
import { jobDirectory, jobsRoot, writeJobStatus, isProcessAlive } from '../src/lib/pdf-jobs.mjs';
import { snapshotPageSize } from '../src/lib/pdf-settings.mjs';
import { exportSubjectPdfBundle, SUBJECT_BUNDLE_WORK } from '../src/lib/pdf-subject-bundle.mjs';
import { pdfPageImageName, renderPdfPageImages } from '../src/lib/pdf-page-images.mjs';
import { SUBJECT_PDF_BUNDLE } from '../src/lib/subject-questions.mjs';

const id = process.argv[2];
const root = jobsRoot();
const directory = jobDirectory(id, root);
const lockPath = path.join(root, '.compile.lock');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const cancelled = async () => { try { await fs.access(path.join(directory, 'cancel')); return true; } catch { return false; } };

async function exportSinglePdf(payload, options) {
  const isBook = payload.kind === 'book';
  const { directory, signal, onProgress } = options;
  const result = await (isBook ? exportPdfBook : exportQuestionPdf)(payload, options);
  signal.throwIfAborted();
  const pdfFile = path.join(directory, 'complete.pdf');
  await fs.writeFile(pdfFile, result.pdf);
  if (result.answerKey) await fs.writeFile(path.join(directory, 'answer-key.pdf'), result.answerKey);
  if (payload.pdfSettings?.includePageImages) {
    await onProgress({ phase: 'images' });
    const imageDirectory = path.join(directory, 'page-images');
    const files = await renderPdfPageImages(pdfFile, imageDirectory, result.report.pages, signal);
    const images = new AdmZip();
    let page = 0;
    const pageCounts = result.report.questionPageCounts || Array(files.length).fill(1);
    for (const [index, count] of pageCounts.entries()) {
      const question = payload.questions?.[index];
      const number = question?.assetChapter ? question.exportNumber : index + 1;
      for (let continuation = 0; continuation < count; continuation++) {
        images.addFile(pdfPageImageName(number, continuation), await fs.readFile(files[page++]));
      }
    }
    await fs.writeFile(path.join(directory, 'images.zip'), images.toBuffer());
    result.report.imagesAvailable = true;
    await fs.rm(imageDirectory, { recursive: true, force: true });
  }
  const zip = new AdmZip();
  for (const part of result.parts) zip.addFile(`${isBook ? 'Chapter' : 'PYQs_Part'}${part.number}.pdf`, part.bytes);
  if (result.answerKey) zip.addFile('Answer-Key.pdf', result.answerKey);
  zip.addFile('export-qa.json', Buffer.from(JSON.stringify(result.report, null, 2)));
  await fs.writeFile(path.join(directory, 'parts.zip'), zip.toBuffer());
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(result.report, null, 2));
  return result.report;
}

let status;
let lock;
const controller = new AbortController();
let poll;
let completedBundle = false;
try {
  for (let attempt = 0; ; attempt++) {
    try { await fs.access(path.join(directory, 'ready')); break; }
    catch { if (attempt > 100) throw new Error('Export launch was not acknowledged.'); await sleep(100); }
  }
  status = JSON.parse(await fs.readFile(path.join(directory, 'status.json'), 'utf8'));
  for (let attempt = 0; ; attempt++) {
    if (await cancelled()) throw new Error('Export cancelled.');
    try { lock = await fs.open(lockPath, 'wx'); await lock.writeFile(JSON.stringify({ pid: process.pid, id })); break; }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let recovery;
      try {
        recovery = await fs.open(`${lockPath}.recovery`, 'wx');
        const raw = await fs.readFile(lockPath, 'utf8');
        if (raw) {
          const owner = JSON.parse(raw);
          if (!isProcessAlive(owner.pid)) await fs.rm(lockPath, { force: true });
        } else if (Date.now() - (await fs.stat(lockPath)).mtimeMs > 30_000) await fs.rm(lockPath, { force: true });
      } catch { /* another worker is creating/removing/recovering the lock */ }
      finally { if (recovery) { await recovery.close(); await fs.rm(`${lockPath}.recovery`, { force: true }); } }
      if (attempt > 1800) throw new Error('The export queue timed out. Retry when the active job finishes.');
      await sleep(500);
    }
  }
  status = { ...status, status: 'running' };
  await writeJobStatus(directory, status);
  poll = setInterval(async () => { if (await cancelled()) controller.abort(); }, 500);
  const payload = JSON.parse(await fs.readFile(path.join(directory, 'request.json'), 'utf8'));
  // Retry older snapshots with the page size and font that were active at creation.
  if (payload.kind !== 'book') payload.pdfSettings = {
    ...payload.pdfSettings,
    pageSize: snapshotPageSize(payload.pdfSettings),
    fontFamily: payload.pdfSettings?.fontFamily ?? 'latin-modern',
  };
  const options = {
    directory,
    assetDirectory: path.join(directory, 'images'), checkpointDirectory: path.join(directory, 'parts'), signal: controller.signal,
    onProgress: async progress => { status = { ...status, ...progress, phase: progress.phase || 'compiling' }; await writeJobStatus(directory, status); },
  };
  const isBundle = payload.kind === SUBJECT_PDF_BUNDLE;
  const report = await (isBundle ? exportSubjectPdfBundle : exportSinglePdf)(payload, options);
  controller.signal.throwIfAborted();
  if (await cancelled()) throw new Error('Export cancelled.');
  status = { ...status, status: 'completed', completed: status.total, report, finishedAt: new Date().toISOString() };
  await writeJobStatus(directory, status);
  completedBundle = isBundle;
} catch (error) {
  if (status) {
    await writeJobStatus(directory, { ...status, status: await cancelled() ? 'cancelled' : 'failed',
      error: error.message, details: error.details, finishedAt: new Date().toISOString() })
      .catch(writeError => console.error('Could not save PDF export status:', writeError));
  }
  console.error(error);
  process.exitCode = 1;
} finally {
  clearInterval(poll);
  if (lock) { await lock.close(); await fs.rm(lockPath, { force: true }); }
  if (completedBundle) await fs.rm(path.join(directory, SUBJECT_BUNDLE_WORK), { recursive: true, force: true })
    .catch(error => console.error('Could not remove completed PDF bundle checkpoints:', error));
}
