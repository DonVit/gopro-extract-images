import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Tesseract from 'tesseract.js';

const require = createRequire(import.meta.url);
const languages = ['eng', 'fra'];

function readLines(blocks, lines, minimumConfidence) {
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const words = (line.words ?? []).filter(word => /[\p{L}\p{N}]/u.test(word.text));
        // Low-confidence symbols at the ends are often icons adjacent to the lettering.
        while (words[0]?.confidence < 50) words.shift();
        while (words.at(-1)?.confidence < 50) words.pop();
        const text = words.map(word => word.text).join(' ').normalize('NFC').trim().replace(/\s+/g, ' ');
        const characters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
        if (!characters || line.confidence < Math.max(minimumConfidence, characters <= 2 ? 80 : 55)) continue;
        const key = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        if ((lines.get(key)?.confidence ?? 0) < line.confidence) lines.set(key, { text, confidence: line.confidence });
      }
    }
  }
}

export async function openTextReader({ signal, minimumConfidence = 55 } = {}) {
  const langPath = await mkdtemp(join(tmpdir(), 'frame-extractor-ocr-'));
  let worker;
  async function close() {
    try {
      await worker?.terminate();
    } finally {
      await rm(langPath, { recursive: true, force: true });
    }
  }
  try {
    await Promise.all(languages.map(lang => {
      const data = `${lang}.traineddata.gz`;
      const packageRoot = dirname(require.resolve(`@tesseract.js-data/${lang}`));
      return copyFile(join(packageRoot, '4.0.0_best_int', data), join(langPath, data));
    }));
    worker = await Tesseract.createWorker(languages, Tesseract.OEM.LSTM_ONLY, { langPath, cacheMethod: 'none' });
    await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE, user_defined_dpi: '150' });
  } catch (error) {
    await close();
    throw error;
  }
  return {
    async recognize(regions) {
      const lines = new Map();
      for (const region of regions) {
        signal?.throwIfAborted();
        const image = await region.clone().resize(1280, 100, { fit: 'inside', kernel: 'cubic' })
          .greyscale().normalise().png().toBuffer();
        const { data } = await worker.recognize(image, {}, { blocks: true, text: false });
        readLines(data.blocks, lines, minimumConfidence);
      }
      return Array.from(lines.values(), line => line.text);
    },
    close,
  };
}
