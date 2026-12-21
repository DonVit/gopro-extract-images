import { randomUUID } from 'node:crypto';
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { openObjectDetector } from './object-detection.js';
import { openTextReader } from './ocr.js';
import { openTextDetector } from './text-detection.js';
import { analysisQualities } from './options.js';

function imageRegions(input, width, height) {
  const regions = [input];
  const tileWidth = width >= 1000 ? Math.ceil(width * 0.6) : width;
  const tileHeight = height >= 750 ? Math.ceil(height * 0.6) : height;
  if (tileWidth === width && tileHeight === height) return regions;
  const lefts = tileWidth === width ? [0] : [0, width - tileWidth];
  const tops = tileHeight === height ? [0] : [0, height - tileHeight];
  for (const top of tops) {
    for (const left of lefts) regions.push(input.clone().extract({ left, top, width: tileWidth, height: tileHeight }));
  }
  return regions;
}

async function openLowAnalysis({ log, signal }) {
  const detector = await openObjectDetector({ log, signal });
  let textDetector;
  let ocr;
  const close = async () => { await Promise.all([detector.close(), textDetector?.close(), ocr?.close()]); };
  try {
    textDetector = await openTextDetector({ log, signal });
    ocr = await openTextReader({ signal });
    return {
      async recognize(bytes) {
        const input = sharp(bytes);
        const { width, height } = await input.metadata();
        const objects = await detector.recognize(imageRegions(input, width, height));
        const text = await ocr.recognize(await textDetector.find(input, width, height));
        return { objects, text };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function analyzeFrames(directory, { log = () => {}, signal, quality = 'low' } = {}) {
  if (!analysisQualities.includes(quality)) throw new Error(`Unknown analysis quality: ${quality}`);
  const result = resolve(directory);
  const framesDir = join(result, 'frames');
  const entries = await readdir(framesDir, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      throw new Error(`Expected an extraction result with a frames directory at ${framesDir}`);
    }
    throw error;
  });
  const frames = entries.filter(entry => entry.isFile() && /\.(jpe?g|png)$/i.test(entry.name))
    .map(entry => entry.name).sort();
  const report = [];
  if (frames.length) {
    const mode = quality === 'codex' ? 'with Codex' : `locally at ${quality} quality`;
    log(`Analyzing ${frames.length} frames ${mode}.`);
    let analyzer;
    if (quality === 'low') {
      analyzer = await openLowAnalysis({ log, signal });
    } else if (quality === 'codex') {
      const { openCodexAnalysis } = await import('./codex-analysis.js');
      analyzer = await openCodexAnalysis({ signal });
    } else {
      const { openVisionAnalysis } = await import('./vision-analysis.js');
      analyzer = await openVisionAnalysis({ log, signal, quality });
    }
    try {
      for (const frame of frames) {
        signal?.throwIfAborted();
        try {
          const bytes = await readFile(join(framesDir, frame), { signal });
          report.push({ frame, ...await analyzer.recognize(bytes) });
        } catch (error) {
          signal?.throwIfAborted();
          throw new Error(`Could not analyze ${frame}. ${error.message}`, { cause: error });
        }
        if (report.length % 5 === 0 || report.length === frames.length) log(`Analyzed ${report.length} of ${frames.length} frames.`);
      }
    } finally {
      await analyzer.close();
    }
  }

  signal?.throwIfAborted();
  const path = join(result, `frame_analysis.${quality === 'low' ? 'local' : quality}.json`);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', signal });
    signal?.throwIfAborted();
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
  return { path, count: report.length };
}
