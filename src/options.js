import { parseArgs } from 'node:util';

export const analysisQualities = ['low', 'medium', 'high', 'higher', 'codex'];

const options = {
  'output-dir': { type: 'string', default: 'output' },
  'sample-fps': { type: 'string', default: '2' },
  'similarity-threshold': { type: 'string', default: '0.90' },
  'min-interval': { type: 'string', default: '0.5' },
  'history-window': { type: 'string', default: '10' },
  model: { type: 'string', default: 'ViT-B-32' },
  pretrained: { type: 'string' },
  device: { type: 'string', default: 'cpu' },
  'batch-size': { type: 'string', default: '16' },
  'image-format': { type: 'string', default: 'jpeg' },
  'jpeg-quality': { type: 'string', default: '90' },
  'gps-max-offset': { type: 'string', default: '1' },
  'quality-filter': { type: 'boolean', default: false },
  'no-exposure-check': { type: 'boolean', default: false },
  'no-blur-check': { type: 'boolean', default: false },
  'black-level': { type: 'string', default: '12' },
  'white-level': { type: 'string', default: '243' },
  'exposure-fraction': { type: 'string', default: '0.98' },
  'min-sharpness': { type: 'string', default: '25' },
  'no-contact-sheet': { type: 'boolean', default: false },
  'no-analysis': { type: 'boolean', default: false },
  'analyze-only': { type: 'string' },
  'analysis-quality': { type: 'string', default: 'low' },
  'prepare-model': { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

export const helpText = `Usage: frame-extractor INPUT.mp4 [options]
       frame-extractor --analyze-only RESULT_DIRECTORY [--analysis-quality ${analysisQualities.join('|')}]
       frame-extractor --prepare-model [--model NAME --pretrained MANIFEST]

  --output-dir PATH          Parent directory for the result [output]
  --sample-fps RATE           Sample targets per second, greater than 0 [2]
  --similarity-threshold N    Cosine cutoff from -1 to 1 [0.90]
  --min-interval SECONDS      Minimum time between selections [0.5]
  --history-window SECONDS    Comparison lookback, 0 for last frame only [10]
  --model NAME                ViT-B-32, MobileNetV2, or a custom ONNX encoder
  --pretrained MANIFEST       Local JSON manifest for a custom ONNX checkpoint
  --device cpu|cuda|auto      Inference device [cpu]
  --batch-size COUNT          Positive inference batch limit [16]
  --image-format jpeg|png    Output format with embedded EXIF GPS [jpeg]
  --jpeg-quality N            JPEG quality from 1 to 100 [90]
  --gps-max-offset SECONDS    Maximum separation between frame and GPS fix [1]
  --quality-filter            Enable exposure and blur checks
  --no-exposure-check         Disable the exposure check
  --no-blur-check             Disable the blur check
  --black-level N             Near-black luminance from 0 to 255 [12]
  --white-level N             Near-white luminance from 0 to 255 [243]
  --exposure-fraction N       Rejection fraction in (0, 1] [0.98]
  --min-sharpness N           Minimum Laplacian variance on 8-bit luminance [25]
  --no-contact-sheet          Skip contact sheets
  --no-analysis               Skip object and text analysis after extraction
  --analyze-only DIRECTORY    Analyze an existing result directory with a frames/ folder
  --analysis-quality LEVEL   Analysis preset, low, medium, high, higher, or codex [low]
  --prepare-model             Populate or validate the local model cache
  -h, --help                  Show this help
  -v, --version               Show the CLI version

Leave --model unset to prefer CLIP and use MobileNetV2 when CLIP cannot be downloaded.`;

export function parseOptions(args) {
  const { values, positionals, tokens } = parseArgs({ args, options, allowPositionals: true, tokens: true });
  if (values.help || values.version) return { help: values.help, version: values.version };
  const prepareModel = values['prepare-model'];
  const analysisQuality = values['analysis-quality'];
  if (!analysisQualities.includes(analysisQuality)) {
    throw new Error(`--analysis-quality must be one of ${analysisQualities.join(', ')}`);
  }
  if (values['analyze-only'] !== undefined) {
    if (!values['analyze-only'].trim()) throw new Error('--analyze-only requires a result directory');
    if (positionals.length || tokens.some(token => token.kind === 'option' && !['analyze-only', 'analysis-quality'].includes(token.name))) {
      throw new Error('--analyze-only takes a result directory and optional --analysis-quality for the images already in it');
    }
    return { analyzeOnly: values['analyze-only'], analysisQuality };
  }
  if (positionals.length !== (prepareModel ? 0 : 1)) {
    throw new Error(prepareModel ? '--prepare-model takes no input video' : 'Provide exactly one input MP4. See --help.');
  }
  const number = (name, min, max = Infinity, integer = false) => {
    const raw = values[name];
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) {
      throw new Error(`Invalid value for --${name}: ${raw}`);
    }
    return value;
  };
  const choice = (name, allowed) => {
    if (!allowed.includes(values[name])) throw new Error(`--${name} must be one of ${allowed.join(', ')}`);
    return values[name];
  };
  const imageFormat = choice('image-format', ['jpeg', 'png']);
  if (imageFormat === 'png' && tokens.some(token => token.name === 'jpeg-quality')) {
    throw new Error('--jpeg-quality requires JPEG output');
  }
  if (!values['output-dir'].trim()) throw new Error('--output-dir must be a directory path');
  if (!values.model.trim() || (!values.pretrained && !['ViT-B-32', 'MobileNetV2'].includes(values.model))) {
    throw new Error('A custom model requires --pretrained with a compatible ONNX manifest');
  }
  const blackLevel = number('black-level', 0, 255, true);
  const whiteLevel = number('white-level', 0, 255, true);
  if (blackLevel >= whiteLevel) throw new Error('--black-level must be below --white-level');
  return {
    input: positionals[0], prepareModel, outputDir: values['output-dir'],
    sampleFps: number('sample-fps', Number.MIN_VALUE), similarityThreshold: number('similarity-threshold', -1, 1),
    minInterval: number('min-interval', 0), historyWindow: number('history-window', 0),
    model: values.model, pretrained: values.pretrained,
    allowModelFallback: !values.pretrained && !tokens.some(token => token.name === 'model'),
    device: choice('device', ['cpu', 'cuda', 'auto']), batchSize: number('batch-size', 1, Infinity, true),
    imageFormat, jpegQuality: imageFormat === 'jpeg' ? number('jpeg-quality', 1, 100, true) : null,
    gpsMaxOffset: number('gps-max-offset', 0), contactSheet: !values['no-contact-sheet'],
    analyze: !values['no-analysis'], analysisQuality,
    quality: {
      enabled: values['quality-filter'], exposure: !values['no-exposure-check'], blur: !values['no-blur-check'],
      blackLevel, whiteLevel, exposureFraction: number('exposure-fraction', Number.MIN_VALUE, 1),
      minSharpness: number('min-sharpness', 0),
    },
  };
}
