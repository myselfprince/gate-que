import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export async function readQuestionExportImage({ subject, chapter }, asset, { projectRoot = process.cwd(), assetDirectory, readUploadedImage } = {}) {
  if (assetDirectory) return fs.readFile(path.join(assetDirectory, asset.file));
  if (asset.uploadId) {
    const reader = readUploadedImage || (await import('./topic-question-images.js')).readTopicImage;
    const uploaded = await reader(asset.uploadId);
    if (!uploaded) throw new Error(`An image is missing: ${asset.chapter || chapter} / ${asset.file}`);
    return uploaded.data;
  }
  const folders = [asset.subject || subject, asset.chapter || chapter];
  if (folders.some(folder => typeof folder !== 'string' || !folder.trim()
    || /[\\/\x00-\x1f]/.test(folder) || ['.', '..'].includes(folder))) throw new Error('An image chapter is invalid.');
  const bytes = await fs.readFile(path.join(projectRoot, 'public', ...folders, asset.source));
  return asset.chapter && /\.(gif|webp)$/i.test(asset.source) ? sharp(bytes).png().toBuffer() : bytes;
}
