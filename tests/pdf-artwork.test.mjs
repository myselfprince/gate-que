import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { preparePdfArtwork } from '../src/lib/pdf-artwork.mjs';

test('dark export tones and trims exposed paper while retaining the drawing and enclosed white', async () => {
  const width = 24, height = 24, channels = 4;
  const pixels = Buffer.alloc(width * height * channels, 255);
  for (let y = 8; y < 16; y++) {
    for (let x = 8; x < 16; x++) {
      const offset = (y * width + x) * channels;
      if (x === 8 || x === 15 || y === 8 || y === 15) pixels.fill(0, offset, offset + 3);
    }
  }
  const original = await sharp(pixels, { raw: { width, height, channels } }).withMetadata({ density: 144 }).png().toBuffer();
  const prepared = await preparePdfArtwork('diagram.png', original, 'dark');
  const { data, info } = await sharp(prepared).raw().toBuffer({ resolveWithObject: true });
  const sample = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  assert.equal(info.width, 12);
  assert.equal(info.height, 12);
  assert.equal((await sharp(prepared).metadata()).density, (await sharp(original).metadata()).density);
  assert.deepEqual(sample(0, 0), [192, 196, 202]);
  assert.deepEqual(sample(2, 2), [0, 0, 0]);
  assert.deepEqual(sample(3, 3), [255, 255, 255]);
  assert.equal(await preparePdfArtwork('diagram.png', original, 'light'), original);
});

test('dark export preserves transparent artwork and pictures with no paper border', async () => {
  const transparent = await sharp({ create: { width: 6, height: 6, channels: 4,
    background: { r: 20, g: 30, b: 40, alpha: 0.5 } } }).png().toBuffer();
  const painted = await sharp({ create: { width: 6, height: 6, channels: 3, background: '#267070' } }).png().toBuffer();
  assert.equal(await preparePdfArtwork('diagram.png', transparent, 'dark'), transparent);
  assert.equal(await preparePdfArtwork('diagram.png', painted, 'dark'), painted);
});
