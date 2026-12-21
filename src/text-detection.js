import * as ort from 'onnxruntime-node';
import { prepareModelArtifact } from './model.js';

const detector = {
  model: 'PP-OCRv3', kind: 'text-region detector', downloadSize: '2.4 MB',
  url: 'https://media.githubusercontent.com/media/opencv/opencv_zoo/fd2da740ebc6d0fe489d86cb55133148978cd82e/models/text_detection_ppocr/text_detection_en_ppocrv3_2023may.onnx',
  sha256: '03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587',
};

const mean = [0.485, 0.456, 0.406];
const deviation = [0.229, 0.224, 0.225];

function textRegions(map, width, height, confidenceThreshold) {
  const threshold = 0.3;
  const seen = new Uint8Array(map.length);
  const queue = new Int32Array(map.length);
  const boxes = [];
  for (let start = 0; start < map.length; start++) {
    if (seen[start] || map[start] < threshold) continue;
    queue[0] = start;
    seen[start] = 1;
    let count = 1;
    let left = width;
    let right = 0;
    let top = height;
    let bottom = 0;
    let probability = 0;
    for (let index = 0; index < count; index++) {
      const pixel = queue[index];
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      probability += map[pixel];
      for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
        for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) {
          const adjacent = row * width + column;
          if (seen[adjacent] || map[adjacent] < threshold) continue;
          seen[adjacent] = 1;
          queue[count++] = adjacent;
        }
      }
    }
    const confidence = probability / count;
    if (count >= 9 && right - left >= 4 && bottom - top >= 2 && confidence >= confidenceThreshold) {
      boxes.push({ left, top, right: right + 1, bottom: bottom + 1, confidence });
    }
  }
  return boxes.sort((a, b) => b.confidence - a.confidence).slice(0, 32)
    .sort((a, b) => a.top - b.top || a.left - b.left);
}

function cropTextBox(image, box, mapWidth, mapHeight, width, height) {
  const scaleX = width / mapWidth;
  const scaleY = height / mapHeight;
  const padding = Math.max(3, (box.bottom - box.top) * scaleY * 0.55);
  const left = Math.max(0, Math.floor(box.left * scaleX - padding));
  const top = Math.max(0, Math.floor(box.top * scaleY - padding));
  const right = Math.min(width, Math.ceil(box.right * scaleX + padding));
  const bottom = Math.min(height, Math.ceil(box.bottom * scaleY + padding));
  return image.clone().extract({ left, top, width: right - left, height: bottom - top });
}

export async function openTextDetector(context) {
  const file = await prepareModelArtifact(detector, context);
  const session = await ort.InferenceSession.create(file, { executionProviders: ['cpu'] });
  return {
    async find(image, width, height) {
      context.signal?.throwIfAborted();
      const maxEdge = context.maxEdge ?? 1920;
      const scale = Math.min(context.enlarge ? 1.5 : 1, maxEdge / Math.max(width, height));
      const inputWidth = Math.max(32, Math.round(width * scale / 32) * 32);
      const inputHeight = Math.max(32, Math.round(height * scale / 32) * 32);
      const rgb = await image.clone().resize(inputWidth, inputHeight, { fit: 'fill' }).removeAlpha()
        .toColourspace('srgb').raw().toBuffer();
      const plane = inputWidth * inputHeight;
      const data = new Float32Array(plane * 3);
      for (let channel = 0; channel < 3; channel++) {
        for (let pixel = 0; pixel < plane; pixel++) {
          data[channel * plane + pixel] = (rgb[pixel * 3 + 2 - channel] / 255 - mean[channel]) / deviation[channel];
        }
      }
      const input = new ort.Tensor('float32', data, [1, 3, inputHeight, inputWidth]);
      let output;
      try {
        [output] = Object.values(await session.run({ [session.inputNames[0]]: input }));
        const [mapHeight, mapWidth] = output.dims.slice(-2);
        if (output.data.length !== mapHeight * mapWidth) throw new Error('Unexpected PP-OCR text map shape');
        return textRegions(output.data, mapWidth, mapHeight, context.confidenceThreshold ?? 0.55)
          .map(box => cropTextBox(image, box, mapWidth, mapHeight, width, height));
      } finally {
        output?.dispose();
        input.dispose();
      }
    },
    close: () => session.release(),
  };
}
