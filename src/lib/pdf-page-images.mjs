import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function pdfPageImages(directory) {
  return (await fs.readdir(directory)).filter(file => /^page-\d+\.png$/.test(file))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0])).map(file => path.join(directory, file));
}

export async function renderPdfPageImages(filename, directory, pageCount, signal) {
  await fs.mkdir(directory, { recursive: true });
  try {
    await run(process.env.PDFTOPPM_BIN || 'pdftoppm', ['-scale-to', '1920', '-png', filename, path.join(directory, 'page')],
      { windowsHide: true, timeout: 180_000, signal, maxBuffer: 5 * 1024 * 1024 });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Page image export failed. Install Poppler pdftoppm or set PDFTOPPM_BIN, then retry the saved export.', { cause: error });
  }
  const files = await pdfPageImages(directory);
  if (files.length !== pageCount) throw new Error('The page image count does not match the PDF.');
  return files;
}

export const pdfPageImageName = (number, continuation = 0) =>
  `Question_${String(number).padStart(3, '0')}${continuation ? '-continued' : ''}.png`;
