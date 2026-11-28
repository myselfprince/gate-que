import sharp from 'sharp';

// Only the exposed paper is toned down. Leave the original drawing, enclosed
// light areas, antialiased lines, and transparent artwork as supplied.
const paperTone = [192, 196, 202];
const pixelLimit = 12_000_000;

function softenPaper(pixels, width, height, channels) {
  const isPaper = index => {
    const offset = index * channels;
    const red = pixels[offset], green = pixels[offset + 1], blue = pixels[offset + 2];
    const low = Math.min(red, green, blue);
    return low >= 248 && Math.max(red, green, blue) - low <= 4;
  };
  const length = width * height;
  const paper = new Uint8Array(length);
  const queue = new Uint32Array(length);
  let end = 0;
  const visit = index => {
    if (paper[index] || !isPaper(index)) return;
    paper[index] = 1;
    queue[end++] = index;
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit(length - width + x);
  }
  for (let y = 1; y + 1 < height; y++) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  // A paper crop has a mostly light outer border. A picture with a small
  // white patch at an edge should keep its original tones.
  if (end < 0.7 * (2 * width + 2 * height - 4)) return null;
  for (let start = 0; start < end; start++) {
    const index = queue[start];
    const col = index % width;
    if (col > 0) visit(index - 1);
    if (col < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index + width < length) visit(index + width);
  }
  if (end === length) return null;

  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x;
      if (paper[index]) {
        const offset = index * channels;
        for (let channel = 0; channel < 3; channel++) pixels[offset + channel] -= 255 - paperTone[channel];
      } else {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  const padding = Math.max(2, Math.round(0.025 * Math.min(right - left + 1, bottom - top + 1)));
  left = Math.max(0, left - padding);
  top = Math.max(0, top - padding);
  right = Math.min(width - 1, right + padding);
  bottom = Math.min(height - 1, bottom + padding);
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export async function preparePdfArtwork(file, bytes, theme) {
  if (theme !== 'dark' || !/\.png$/i.test(file)) return bytes;
  const image = sharp(bytes, { limitInputPixels: pixelLimit });
  const metadata = await image.metadata().catch(() => null);
  if (!metadata || metadata.format !== 'png' || metadata.width < 2 || metadata.height < 2) return bytes;
  const decoded = await image.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!decoded || ![3, 4].includes(decoded.info.channels)) return bytes;
  const { width, height, channels } = decoded.info;
  if (channels === 4) {
    for (let i = 3; i < decoded.data.length; i += 4) if (decoded.data[i] !== 255) return bytes;
  }
  const region = softenPaper(decoded.data, width, height, channels);
  if (!region) return bytes;
  return sharp(decoded.data, { raw: { width, height, channels } })
    .extract(region).removeAlpha().withMetadata({ density: metadata.density || 72 }).png().toBuffer();
}
