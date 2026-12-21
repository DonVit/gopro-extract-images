import * as ort from 'onnxruntime-node';
import { prepareModelArtifact } from './model.js';

const detector = {
  model: 'YOLOX-Nano', kind: 'object detector', downloadSize: '3.7 MB',
  url: 'https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx',
  sha256: 'c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d',
};

const cocoLabels = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
  'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee',
  'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple',
  'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone',
  'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear',
  'hair drier', 'toothbrush',
];

const size = 416;
const plane = size * size;
const rowWidth = 5 + cocoLabels.length;
const grids = [8, 16, 32].flatMap(stride => {
  const columns = size / stride;
  return Array.from({ length: columns * columns }, (_, index) => ({
    x: index % columns, y: Math.floor(index / columns), stride,
  }));
});

async function detectRegion(session, region, scores) {
  const { data, info: { width, height } } = await region.clone()
    .resize(size, size, { fit: 'inside', kernel: 'linear' }).removeAlpha().toColourspace('srgb')
    .raw().toBuffer({ resolveWithObject: true });

  // This YOLOX export expects planar BGR with an unscaled 0-255 range and top-left alignment.
  const pixels = new Float32Array(plane * 3).fill(114);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = (y * width + x) * 3;
      const target = y * size + x;
      pixels[target] = data[rgb + 2];
      pixels[target + plane] = data[rgb + 1];
      pixels[target + plane * 2] = data[rgb];
    }
  }
  const input = new ort.Tensor('float32', pixels, [1, 3, size, size]);
  let output;
  try {
    ({ output } = await session.run({ images: input }));
    if (output.dims[1] !== grids.length || output.dims[2] !== rowWidth) throw new Error('Unexpected YOLOX output shape');
    for (const [index, { x, y, stride }] of grids.entries()) {
      const row = index * rowWidth;
      const objectness = output.data[row + 4];
      if (objectness < 0.35) continue;
      const centerX = (x + output.data[row]) * stride;
      const centerY = (y + output.data[row + 1]) * stride;
      if (!(centerX >= 0 && centerX < width && centerY >= 0 && centerY < height)) continue;
      let bestIndex = 0;
      let bestClass = 0;
      for (let label = 0; label < cocoLabels.length; label++) {
        const probability = output.data[row + 5 + label];
        if (probability > bestClass) {
          bestClass = probability;
          bestIndex = label;
        }
      }
      const score = objectness * bestClass;
      if (score >= 0.35) scores[bestIndex] = Math.max(scores[bestIndex], score);
    }
  } finally {
    output?.dispose();
    input.dispose();
  }
}

export async function openObjectDetector(context) {
  const file = await prepareModelArtifact(detector, context);
  const session = await ort.InferenceSession.create(file, { executionProviders: ['cpu'] });
  return {
    async recognize(regions) {
      const scores = new Float64Array(cocoLabels.length);
      for (const region of regions) {
        context.signal?.throwIfAborted();
        await detectRegion(session, region, scores);
      }
      return cocoLabels.map((label, index) => ({ label, score: scores[index] }))
        .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).map(({ label }) => label);
    },
    close: () => session.release(),
  };
}
