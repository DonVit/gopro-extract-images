import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const defaultModel = {
  model: 'ViT-B-32', checkpoint: 'Xenova/clip-vit-base-patch32@6ef1ebc',
  url: 'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6ef1ebc/onnx/vision_model.onnx',
  sha256: 'fd6e1402a588279d1723c7534d4bcba5bc0b14b47dfab0e46f8c47b8270d7d40',
  downloadSize: '352 MB', input: 'pixel_values', output: 'image_embeds',
  size: 224, mean: [0.48145466, 0.4578275, 0.40821073], std: [0.26862954, 0.26130258, 0.27577711],
};

const fallbackModel = {
  model: 'MobileNetV2', checkpoint: 'ONNX Model Zoo/mobilenetv2-12-int8',
  url: 'https://media.githubusercontent.com/media/onnx/models/main/validated/vision/classification/mobilenet/model/mobilenetv2-12-int8.onnx',
  sha256: 'cc028fe6cae7bc11a4ff53cfc9b79c920e8be65ce33a904ec3e2a8f66d77f95f',
  downloadSize: '3.7 MB', size: 224, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225],
};

class ModelDownloadError extends Error {}

async function digest(file, signal) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

async function localModel(options) {
  const manifestPath = resolve(options.pretrained);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const vector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
  if (manifest?.model !== options.model ||
      !['checkpoint', 'file', 'input', 'output'].every(key => typeof manifest[key] === 'string' && manifest[key].trim()) ||
      !/^[0-9a-f]{64}$/i.test(manifest.sha256) || !Number.isSafeInteger(manifest.size) || manifest.size <= 0 ||
      !vector(manifest.mean) || !vector(manifest.std) || manifest.std.some(value => value <= 0)) {
    throw new Error(`Invalid or incompatible ONNX manifest: ${manifestPath}`);
  }
  return { ...manifest, sha256: manifest.sha256.toLowerCase(), file: resolve(dirname(manifestPath), manifest.file) };
}

async function validCachedFile(model, signal) {
  try {
    await stat(model.file);
    return await digest(model.file, signal) === model.sha256;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function modelCacheDirectory() {
  const defaultCache = join(process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'frame-extractor');
  return resolve(process.env.FRAME_EXTRACTOR_MODEL_CACHE || defaultCache);
}

function withCachePath(model) {
  return { ...model, file: join(modelCacheDirectory(), model.cachePath ?? `${model.sha256}.onnx`) };
}

export async function prepareModelArtifact(artifact, { log = () => {}, signal } = {}) {
  const model = withCachePath(artifact);
  const valid = await validCachedFile(model, signal);
  if (valid) return model.file;
  if (valid === false) throw new Error(`Cached model failed SHA-256 verification: ${model.file}. Remove the corrupt file and retry.`);
  await downloadModel(model, { log, signal });
  return model.file;
}

function downloadError(model, error) {
  const code = error.cause?.code;
  return new ModelDownloadError(`Cannot download ${model.model}. ${error.message}${code ? ` (${code})` : ''}`, { cause: error });
}

async function writeDownload(model, temporary, headers, signal, range) {
  const { start, end } = range ?? {};
  let response;
  try {
    response = await fetch(model.url, {
      signal,
      headers: range ? { ...headers, Range: `bytes=${start}-${end}` } : headers,
    });
  } catch (error) {
    signal?.throwIfAborted();
    throw downloadError(model, error);
  }
  try {
    if (!response.ok || !response.body) throw downloadError(model, new Error(`HTTP ${response.status}`));
    if (range && (response.status !== 206 ||
        response.headers.get('content-range') !== `bytes ${start}-${end}/${model.downloadBytes}`)) {
      throw downloadError(model, new Error('The server did not return the requested byte range'));
    }
    const output = createWriteStream(temporary, range ? { flags: 'r+', start } : { flags: 'wx' });
    try {
      await pipeline(Readable.fromWeb(response.body), output, { signal });
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof TypeError && error.cause) throw downloadError(model, error);
      throw error;
    }
    if (range && output.bytesWritten !== end - start + 1) {
      throw downloadError(model, new Error('The download returned an incomplete byte range'));
    }
  } finally {
    if (response.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
}

async function getDownloadHeaders(model, signal) {
  try {
    return await model.downloadHeaders?.(signal);
  } catch (error) {
    signal?.throwIfAborted();
    throw downloadError(model, error);
  }
}

async function downloadRanges(model, temporary, log, signal) {
  await writeFile(temporary, '', { flag: 'wx', signal });
  const controller = new AbortController();
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const chunkSize = 64 * 1024 * 1024;
  const progressInterval = 4 * chunkSize;
  let nextStart = 0;
  let downloaded = 0;
  let nextProgress = progressInterval;
  async function downloadNext() {
    while (nextStart < model.downloadBytes) {
      active.throwIfAborted();
      const start = nextStart;
      nextStart += chunkSize;
      const range = { start, end: Math.min(nextStart, model.downloadBytes) - 1 };
      for (let attempt = 0; attempt < 3; attempt++) {
        const segmentSignal = AbortSignal.any([active, AbortSignal.timeout(120_000)]);
        try {
          const headers = await getDownloadHeaders(model, segmentSignal);
          await writeDownload(model, temporary, headers, segmentSignal, range);
          downloaded += range.end - range.start + 1;
          if (downloaded >= nextProgress || downloaded === model.downloadBytes) {
            log(`Downloaded ${Math.round(downloaded / 1_000_000)} of ${Math.round(model.downloadBytes / 1_000_000)} MB for ${model.model} ${model.kind}.`);
            nextProgress += progressInterval;
          }
          break;
        } catch (error) {
          active.throwIfAborted();
          if (attempt === 2 || (!(error instanceof ModelDownloadError) && !segmentSignal.aborted)) throw error;
        }
      }
    }
  }
  const workers = Array.from({ length: 4 }, downloadNext);
  try {
    await Promise.all(workers);
  } catch (error) {
    controller.abort(error);
    await Promise.allSettled(workers);
    throw error;
  }
}

async function downloadModel(model, { log, signal }) {
  const cache = dirname(model.file);
  const temporary = `${model.file}.${randomUUID()}.tmp`;
  log(`Downloading the pinned ${model.model} ${model.kind ?? 'image encoder'} (${model.downloadSize}) to ${cache}`);
  try {
    await mkdir(cache, { recursive: true });
    if (model.downloadBytes) {
      await downloadRanges(model, temporary, log, signal);
    } else {
      const headers = await getDownloadHeaders(model, signal);
      await writeDownload(model, temporary, headers, signal);
    }
    if (await digest(temporary, signal) !== model.sha256) throw new Error(`Downloaded ${model.model} model failed SHA-256 verification`);
    await rename(temporary, model.file);
  } finally {
    await rm(temporary, { force: true });
  }
  return model;
}

export async function prepareModel(options, { log = () => {}, signal } = {}) {
  if (options.pretrained) {
    const model = await localModel(options);
    if (await validCachedFile(model, signal)) return model;
    throw new Error(`ONNX model is missing or its SHA-256 does not match: ${model.file}`);
  }
  const selected = withCachePath(options.model === fallbackModel.model ? fallbackModel : defaultModel);
  const valid = await validCachedFile(selected, signal);
  if (valid) return selected;
  if (valid === false) throw new Error(`Cached model failed SHA-256 verification: ${selected.file}. Remove the corrupt file and run --prepare-model.`);

  const fallback = withCachePath(fallbackModel);
  if (options.allowModelFallback && await validCachedFile(fallback, signal)) {
    log(`Using cached ${fallback.model}. To require CLIP, use --model ViT-B-32.`);
    return fallback;
  }
  try {
    return await downloadModel(selected, { log, signal });
  } catch (error) {
    if (!(error instanceof ModelDownloadError)) throw error;
    if (!options.allowModelFallback) {
      throw new Error(`${error.message} Copy the pinned model into the cache or use --pretrained with a local manifest.`, { cause: error });
    }
    log(`${error.message} Trying ${fallback.model} for visual similarity.`);
    return downloadModel(fallback, { log, signal });
  }
}

async function loadSession(ort, model, device, log) {
  const create = provider => ort.InferenceSession.create(model.file, { executionProviders: [provider] });
  if (device !== 'cpu' && ort.listSupportedBackends().some(backend => backend.name === 'cuda')) {
    try {
      return { session: await create('cuda'), device: 'cuda' };
    } catch (error) {
      if (device === 'cuda') throw new Error(`CUDA inference is unavailable: ${error.message}`, { cause: error });
      log('CUDA inference is unavailable. Using CPU.');
    }
  } else if (device === 'cuda') {
    throw new Error('This ONNX Runtime installation has no CUDA backend. Use --device cpu or install a CUDA-enabled runtime.');
  }
  return { session: await create('cpu'), device: 'cpu' };
}

export async function createEncoder(options, { signal, log }) {
  const [ort, { rawImage }] = await Promise.all([import('onnxruntime-node'), import('./images.js')]);
  const model = await prepareModel(options, { log, signal });
  const { session, device } = await loadSession(ort, model, options.device, log);
  const inputName = model.input ?? session.inputNames[0];
  const outputName = model.output ?? (session.outputNames.length === 1 ? session.outputNames[0] : undefined);
  const input = session.inputMetadata.find(item => item.name === inputName);
  const expectedShape = [1, 3, model.size, model.size];
  // The encoder supplies concrete RGB dimensions for symbolic ONNX axes.
  const validShape = input?.isTensor && input.shape.length === expectedShape.length &&
    input.shape.every((dimension, axis) => typeof dimension === 'string' || dimension === expectedShape[axis]);
  if (session.inputNames.length !== 1 || !validShape || input.type !== 'float32' || !session.outputNames.includes(outputName)) {
    const inputs = session.inputMetadata.map(item => item.isTensor
      ? `${item.name} ${item.type} ${JSON.stringify(item.shape)}`
      : item.name);
    const outputs = session.outputNames.join(', ');
    await session.release();
    throw new Error(`ONNX encoder ${model.checkpoint} requires one float32 NCHW RGB input named ${inputName} ` +
      `with shape [batch, 3, ${model.size}, ${model.size}] (batch 1 or dynamic) and ${outputName ? 'output ' + outputName : 'a single embedding output'}. ` +
      `Found inputs [${inputs.join(', ')}] and outputs [${outputs}].`);
  }
  const batchSize = input.shape[0] === 1 ? 1 : options.batchSize;
  const size = model.size;
  const plane = size * size;
  return {
    batchSize,
    configuration: { model: model.model, checkpoint: model.checkpoint, artifact_sha256: model.sha256,
      preprocessing: { size, mean: model.mean, std: model.std, layout: 'NCHW RGB', resize: 'cubic shortest edge, center crop, scale 1/255' },
      actual_device: device, onnx_runtime_version: ort.env.versions.node },
    async embed(frames) {
      signal?.throwIfAborted();
      const tensor = new Float32Array(frames.length * 3 * plane);
      for (let frameIndex = 0; frameIndex < frames.length; frameIndex++) {
        const data = await rawImage(frames[frameIndex]).resize(size, size, { fit: 'cover', position: 'centre', kernel: 'cubic' }).raw().toBuffer();
        for (let channel = 0; channel < 3; channel++) {
          const offset = (frameIndex * 3 + channel) * plane;
          for (let index = 0; index < plane; index++) {
            tensor[offset + index] = (data[index * 3 + channel] / 255 - model.mean[channel]) / model.std[channel];
          }
        }
      }
      const inputs = new ort.Tensor('float32', tensor, [frames.length, 3, size, size]);
      try {
        const outputs = await session.run({ [inputName]: inputs }, [outputName]);
        const embedding = outputs[outputName];
        try {
          if (!embedding || embedding.dims.length !== 2 || embedding.dims[0] !== frames.length || embedding.dims[1] <= 0 ||
              !['float32', 'float64'].includes(embedding.type)) {
            throw new Error('ONNX model output must be a floating point matrix with one embedding per image');
          }
          const width = embedding.dims[1];
          return frames.map((_, index) => embedding.data.slice(index * width, (index + 1) * width));
        } finally {
          embedding?.dispose();
        }
      } finally {
        inputs.dispose();
      }
    },
    close: () => session.release(),
  };
}
