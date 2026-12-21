import { lstat, mkdir, mkdtemp, open, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { GpsMatcher, gpsEvents } from './gps.js';
import { ContactSheets, imageVersions, passesQuality, qualityResize, saveFrame } from './images.js';
import { decodeFrames, inspectMedia, readGpsPackets } from './media.js';
import { createEncoder } from './model.js';
import { sampleFrames, Selector } from './selection.js';

async function assertVacant(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Output already exists: ${path}`);
}

async function withOutputDirectory(parent, name, processDirectory) {
  const destination = join(parent, name);
  await mkdir(parent, { recursive: true });
  await assertVacant(destination);
  const lockPath = join(parent, `.${name}.frame-extractor.lock`);
  const lock = await open(lockPath, 'wx').catch(error => {
    if (error.code === 'EEXIST') throw new Error(`Output is locked by another run: ${destination}`);
    throw error;
  });
  let staging;
  try {
    await assertVacant(destination);
    staging = await mkdtemp(join(parent, '.frame-extractor-'));
    await mkdir(join(staging, 'frames'));
    const metadata = await processDirectory(staging);
    await assertVacant(destination);
    await rename(staging, destination);
    staging = undefined;
    return { destination, statistics: metadata.statistics };
  } finally {
    try {
      if (staging) await rm(staging, { recursive: true, force: true });
    } finally {
      await lock.close();
      await rm(lockPath, { force: true });
    }
  }
}

export async function runExtraction(options, { log = () => {}, signal, version }) {
  const started = performance.now();
  const input = resolve(options.input);
  if (extname(input).toLowerCase() !== '.mp4') throw new Error('Input must have an .mp4 extension');
  const sourceFile = await stat(input).catch(error => {
    if (error.code === 'ENOENT') throw new Error(`Input MP4 does not exist: ${input}`);
    throw error;
  });
  if (!sourceFile.isFile()) throw new Error(`Input must be a local MP4 file: ${input}`);
  const name = basename(input, extname(input));
  if (!name || name === '.' || name === '..') throw new Error('Input filename must have a usable stem');
  const outputDir = resolve(options.outputDir);
  await assertVacant(join(outputDir, name));
  const streams = await inspectMedia(input, signal);

  return withOutputDirectory(outputDir, name, async staging => {
    const encoder = await createEncoder(options, { signal, log });
    const matcher = new GpsMatcher(gpsEvents(readGpsPackets(input, streams, signal)), options.gpsMaxOffset);
    const decoder = { tail: '', version: null };
    const selector = new Selector(options);
    const sheets = new ContactSheets(staging);
    const extracted = [];
    const rejected = { gps_unavailable: 0, quality: 0, minimum_interval: 0, similarity: 0 };
    let sampled = 0;
    let sourceFrame;
    let lastProgress = performance.now();
    const batch = [];
    const report = () => {
      if (performance.now() - lastProgress < 3000) return;
      log(`Sampled ${sampled}, selected ${extracted.length}, skipped for GPS ${rejected.gps_unavailable}`);
      lastProgress = performance.now();
    };

    async function flush() {
      if (!batch.length) return;
      signal?.throwIfAborted();
      const embeddings = await encoder.embed(batch);
      for (const [index, frame] of batch.entries()) {
        signal?.throwIfAborted();
        const decision = selector.consider(frame.timestamp, embeddings[index]);
        if (decision.rejection) {
          rejected[decision.rejection]++;
          continue;
        }
        const sequence = extracted.length + 1;
        const extension = options.imageFormat === 'jpeg' ? 'jpg' : 'png';
        const path = `frames/frame_${String(sequence).padStart(6, '0')}.${extension}`;
        await saveFrame(join(staging, path), frame, frame.gps, options);
        if (options.contactSheet) await sheets.add(frame, sequence);
        extracted.push({ path, timestamp_seconds: frame.timestamp, max_cosine_similarity: decision.best,
          matched_frame_path: decision.match, gps: frame.gps });
        decision.accept(path);
      }
      batch.length = 0;
    }

    try {
      for await (const frame of sampleFrames(decodeFrames(input, streams.videoIndex, decoder, signal), options.sampleFps)) {
        signal?.throwIfAborted();
        sourceFrame ??= { width: frame.width, height: frame.height };
        sampled++;
        const gps = await matcher.match(frame.time, frame.origin);
        if (!gps) rejected.gps_unavailable++;
        else if (!await passesQuality(frame, options.quality)) rejected.quality++;
        else if (selector.tooSoon(frame.timestamp)) rejected.minimum_interval++;
        else {
          batch.push({ ...frame, gps });
          if (batch.length >= encoder.batchSize) await flush();
        }
        report();
      }
      if (!sampled) throw new Error('The MP4 produced no decoded video frames');
      if (sampled === rejected.gps_unavailable) {
        if (!matcher.validFixesSeen) throw new Error('The GoPro telemetry has no usable 2D or 3D GPS fixes for the video. Check GPS lock during recording.');
        throw new Error('No sampled frame matches a GPS fix within --gps-max-offset. Check the video and telemetry timing.');
      }
      await flush();
      await sheets.flush();
    } finally {
      await Promise.all([matcher.close(), encoder.close()]);
    }
    signal?.throwIfAborted();

    const metadata = {
      schema_version: 1,
      source: { filename: basename(input), video_stream_index: streams.videoIndex, telemetry_stream_index: streams.gpsIndex,
        duration_seconds: streams.duration, fps: streams.fps, fps_kind: streams.fps === null ? null : 'average',
        frame_count: streams.frameCount, ...sourceFrame },
      configuration: {
        output_directory: outputDir, sample_fps: options.sampleFps, similarity_threshold: options.similarityThreshold,
        min_interval_seconds: options.minInterval, history_window_seconds: options.historyWindow,
        gps_max_offset_seconds: options.gpsMaxOffset, requested_device: options.device,
        batch_size: options.batchSize, effective_batch_size: encoder.batchSize,
        quality: { ...options.quality, resize: qualityResize, luminance: 'BT.709 coefficients on RGB8' },
        image_format: options.imageFormat, jpeg_quality: options.jpegQuality, contact_sheet: options.contactSheet,
        ...encoder.configuration,
        versions: { cli: version, node: process.versions.node, ffmpeg: decoder.version, ffprobe: streams.ffprobeVersion,
          sharp: imageVersions.sharp, libvips: imageVersions.vips },
      },
      statistics: { sampled_count: sampled, selected_count: extracted.length, rejected_counts: rejected,
        elapsed_seconds: (performance.now() - started) / 1000 },
      extracted_frames: extracted, contact_sheets: sheets.paths,
    };
    await writeFile(join(staging, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`, { flag: 'wx', signal });
    signal?.throwIfAborted();
    return metadata;
  });
}
