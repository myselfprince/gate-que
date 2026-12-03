import AdmZip from 'adm-zip';
import { buildAnswerKey } from './answer-key.mjs';
import { collectLatexImageEntries } from './latex-source.mjs';
import { preparePdfArtwork } from './pdf-artwork.mjs';
import { buildQuestionPages } from './question-pages.mjs';
import { readQuestionExportImage } from './question-export-assets.mjs';
import { pdfFontFiles } from './pdf-fonts.mjs';
import { normalizePdfSettings } from './pdf-settings.mjs';

export async function exportLatexZip(payload, { signal, projectRoot } = {}) {
  const { fontFamily, theme, includeAnswerKey } = normalizePdfSettings(payload.pdfSettings);
  const zip = new AdmZip();
  for (const [file, bytes] of await pdfFontFiles(fontFamily)) zip.addFile('fonts/' + file, bytes);
  for (const asset of collectLatexImageEntries(payload.questions)) {
    signal?.throwIfAborted();
    let buffer;
    try { buffer = await readQuestionExportImage(payload, asset, { projectRoot }); }
    catch (error) {
      if (error.code === 'ENOENT') error.message = `An image is missing: ${asset.chapter ? asset.chapter + ' / ' : ''}${asset.source}`;
      throw error;
    }
    zip.addFile(`images/${asset.file}`, await preparePdfArtwork(asset.file, buffer, theme));
  }
  zip.addFile('main.tex', Buffer.from(buildQuestionPages(payload), 'utf8'));
  if (includeAnswerKey) zip.addFile('answer-key.tex', Buffer.from(buildAnswerKey(payload), 'utf8'));
  zip.addFile('chapter.json', Buffer.from(JSON.stringify(payload, null, 2), 'utf8'));
  zip.addFile('README.txt', Buffer.from('Extract the ZIP, then compile main.tex with pdflatex from the extracted directory. Keep the images and fonts folders next to main.tex when present. Compile answer-key.tex separately when included. chapter.json contains editable question data and source references.\n', 'utf8'));
  return zip.toBuffer();
}
