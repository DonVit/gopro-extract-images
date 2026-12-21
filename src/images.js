import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { embedGps } from './exif.js';

export const imageVersions = sharp.versions;
export const qualityResize = { width: 256, height: 256, fit: 'inside', kernel: 'cubic' };

export function rawImage({ pixels, width, height }) {
  return sharp(pixels, { raw: { width, height, channels: 3 } });
}

export async function passesQuality(frame, quality) {
  if (!quality.enabled || (!quality.exposure && !quality.blur)) return true;
  const { data, info } = await rawImage(frame).resize(qualityResize).raw().toBuffer({ resolveWithObject: true });
  const luminance = new Uint8Array(info.width * info.height);
  let dark = 0;
  let bright = 0;
  for (let index = 0; index < luminance.length; index++) {
    const pixel = index * 3;
    const level = Math.round(0.2126 * data[pixel] + 0.7152 * data[pixel + 1] + 0.0722 * data[pixel + 2]);
    luminance[index] = level;
    if (level <= quality.blackLevel) dark++;
    if (level >= quality.whiteLevel) bright++;
  }
  if (quality.exposure && Math.max(dark, bright) / luminance.length >= quality.exposureFraction) return false;
  if (!quality.blur || quality.minSharpness === 0) return true;
  const { width, height } = info;
  let sum = 0;
  let squared = 0;
  const count = (width - 2) * (height - 2);
  if (width < 3 || height < 3) return false;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = y * width + x;
      const laplacian = luminance[index - width] + luminance[index + width] + luminance[index - 1] + luminance[index + 1] - 4 * luminance[index];
      sum += laplacian;
      squared += laplacian * laplacian;
    }
  }
  return squared / count - (sum / count) ** 2 >= quality.minSharpness;
}

export async function saveFrame(file, frame, gps, { imageFormat, jpegQuality }) {
  const input = rawImage(frame);
  const image = await (imageFormat === 'jpeg' ? input.jpeg({ quality: jpegQuality }) : input.png()).toBuffer();
  await writeFile(file, embedGps(image, imageFormat, gps), { flag: 'wx' });
}

const columns = 4;
const pageSize = 24;
const tileWidth = 256;
const imageHeight = 144;
const tileHeight = 174;
const background = '#16191d';

export class ContactSheets {
  #tiles = [];
  paths = [];

  constructor(directory) { this.directory = directory; }

  async add(frame, index) {
    const photo = await rawImage(frame).resize(tileWidth, imageHeight, { fit: 'contain', background }).png().toBuffer();
    const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tileWidth}" height="30"><text x="8" y="20" fill="#ffffff" font-family="sans-serif" font-size="15">${String(index).padStart(6, '0')}  ${frame.timestamp.toFixed(3)} s</text></svg>`);
    const left = (this.#tiles.length / 2 % columns) * tileWidth;
    const top = Math.floor(this.#tiles.length / (2 * columns)) * tileHeight;
    this.#tiles.push({ input: photo, left, top }, { input: label, left, top: top + imageHeight });
    if (this.#tiles.length === pageSize * 2) await this.flush();
  }

  async flush() {
    if (!this.#tiles.length) return;
    const filename = `contact_sheet_${String(this.paths.length + 1).padStart(4, '0')}.jpg`;
    await sharp({ create: { width: columns * tileWidth, height: Math.ceil(this.#tiles.length / (2 * columns)) * tileHeight,
      channels: 3, background } }).composite(this.#tiles).jpeg({ quality: 88 }).toFile(join(this.directory, filename));
    this.paths.push(filename);
    this.#tiles = [];
  }
}
