import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { ValidationError } from './api-utils';
import dbConnect from './mongodb.js';
import { PENDING_TOPIC_IMAGE, TOPIC_IMAGE_MAX_BYTES, TOPIC_IMAGE_MAX_FILES, topicImageNames } from './topic-question-edit.mjs';
import { publishPaperAssets, readPaperAsset } from './year-paper-assets-server.mjs';

async function collection() {
  await dbConnect();
  return mongoose.connection.db.collection('topicquestionimages');
}

export async function prepareTopicImages(form, question) {
  const uploads = [...form].filter(([name]) => name !== 'edit');
  if (uploads.length > TOPIC_IMAGE_MAX_FILES || new Set(uploads.map(([name]) => name)).size !== uploads.length) {
    throw new ValidationError(`Upload up to ${TOPIC_IMAGE_MAX_FILES} images per save.`);
  }
  const names = topicImageNames(question);
  const optionFields = ['optA', 'optB', 'optC', 'optD', 'optE'];
  const optionImage = value => /^IMG:/i.test(value || '') ? value.slice(4).trim() : '';
  const references = new Set([...names, ...optionFields.map(field => optionImage(question[field])).filter(Boolean)]);
  if ([...references].some(name => !/^[A-Za-z0-9 .()_-]{1,190}$/.test(name) || ['.', '..'].includes(name))) {
    throw new ValidationError('A diagram name is invalid.');
  }
  const mapped = new Map();
  for (const [name, file] of uploads) {
    if (!PENDING_TOPIC_IMAGE.test(name) || !references.has(name) || typeof file === 'string' || !file.size || file.size > TOPIC_IMAGE_MAX_BYTES) {
      throw new ValidationError('Choose an attached PNG, JPEG, WebP or GIF image up to 2 MB.');
    }
    let data;
    try {
      const image = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 16_000_000 });
      const { format } = await image.metadata();
      if (!['png', 'jpeg', 'webp', 'gif'].includes(format)) throw new Error('Unsupported image format');
      data = await image.rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    } catch { throw new ValidationError('An attachment could not be read as a PNG, JPEG, WebP or GIF image.'); }
    if (data.length > TOPIC_IMAGE_MAX_BYTES) throw new ValidationError('An attachment exceeds 2 MB after conversion. Choose a smaller image.');
    mapped.set(name, { _id: createHash('sha256').update(data).digest('hex'), data, byteLength: data.length, contentType: 'image/png' });
  }
  if ([...references].some(name => PENDING_TOPIC_IMAGE.test(name) && !mapped.has(name))) {
    throw new ValidationError('Attach each new image before saving.');
  }
  const replace = name => mapped.has(name) ? `topic-upload-${mapped.get(name)._id}` : name;
  const fields = {};
  if (names.some(name => mapped.has(name))) fields.diagram = names.map(replace).join(', ');
  for (const field of optionFields) {
    const name = optionImage(question[field]);
    if (mapped.has(name)) fields[field] = `IMG:${replace(name)}`;
  }
  return { fields, images: [...mapped.values()] };
}

export async function saveTopicImages(images) {
  if (images.length) await publishPaperAssets(await collection(), images);
}

export async function readTopicImage(id) {
  return readPaperAsset(await collection(), id);
}
