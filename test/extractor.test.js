import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import ExifReader from 'exifreader';
import sharp from 'sharp';
import { embedGps } from '../src/exif.js';
import { GpsMatcher, parseGpsPacket } from '../src/gps.js';
import { passesQuality } from '../src/images.js';
import { parsePacket } from '../src/media.js';
import { parseOptions } from '../src/options.js';
import { sampleFrames, Selector } from '../src/selection.js';

const config = parseOptions(['example.mp4']);

test('runs analysis by default and supports using a previously extracted result', () => {
  assert.equal(config.analyze, true);
  assert.equal(parseOptions(['example.mp4', '--no-analysis']).analyze, false);
  assert.deepEqual(parseOptions(['--analyze-only', 'output/example']), { analyzeOnly: 'output/example', analysisQuality: 'low' });
  assert.equal(parseOptions(['example.mp4', '--analysis-quality', 'medium']).analysisQuality, 'medium');
  assert.equal(parseOptions(['--analyze-only', 'output/example', '--analysis-quality', 'high']).analysisQuality, 'high');
  assert.equal(parseOptions(['example.mp4', '--analysis-quality', 'higher']).analysisQuality, 'higher');
  assert.equal(parseOptions(['--analyze-only', 'output/example', '--analysis-quality', 'higher']).analysisQuality, 'higher');
  assert.equal(parseOptions(['example.mp4', '--analysis-quality', 'codex']).analysisQuality, 'codex');
  assert.equal(parseOptions(['--analyze-only', 'output/example', '--analysis-quality', 'codex']).analysisQuality, 'codex');
  assert.throws(() => parseOptions(['example.mp4', '--analysis-quality', 'maximum']), /must be one of low, medium, high, higher, codex/);
  assert.throws(() => parseOptions(['example.mp4', '--analyze-only', 'output/example']), /already in it/);
});

test('writes a separate report for each analysis level on an empty extraction', async () => {
  const { analyzeFrames } = await import('../src/analysis.js');
  const output = await mkdtemp(join(tmpdir(), 'frame-extractor-analysis-test-'));
  try {
    await mkdir(join(output, 'frames'));
    await writeFile(join(output, 'frame_analysis.json'), '[{"frame":"manual.jpg"}]');
    for (const [quality, suffix] of Object.entries({ low: 'local', medium: 'medium', high: 'high', higher: 'higher', codex: 'codex' })) {
      const { path, count } = await analyzeFrames(output, { quality });
      assert.equal(path, join(output, `frame_analysis.${suffix}.json`));
      assert.equal(count, 0);
      assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), []);
    }
    assert.equal(await readFile(join(output, 'frame_analysis.json'), 'utf8'), '[{"frame":"manual.jpg"}]');
  } finally {
    await rm(output, { recursive: true, force: true });
  }
});

test('writes Codex frame analysis using a GPS-free attachment and preserves a report on failure', async () => {
  const { analyzeFrames } = await import('../src/analysis.js');
  const directory = await mkdtemp(join(tmpdir(), 'frame-extractor-codex-test-'));
  const savedCommand = process.env.FRAME_EXTRACTOR_CODEX;
  const savedBaseUrl = process.env.OPENAI_BASE_URL;
  const stub = join(directory, 'codex-stub.mjs');
  try {
    await mkdir(join(directory, 'frames'));
    const frame = 'frame_000001.jpg';
    const pixels = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
    const original = embedGps(pixels, 'jpeg', { latitude: 45, longitude: 6, fix_type: '2d' });
    await writeFile(join(directory, 'frames', frame), original);
    await writeFile(stub, `
      import assert from 'node:assert/strict';
      import { existsSync, readFileSync, writeFileSync } from 'node:fs';
      const args = process.argv.slice(2);
      const value = flag => args[args.indexOf(flag) + 1];
      assert(args.includes('exec') && args.includes('--ephemeral'));
      assert(args.includes('model_provider="openai"'));
      assert.equal(process.env.OPENAI_BASE_URL, undefined);
      assert.equal(value('--sandbox'), 'read-only');
      const attachment = readFileSync(value('--image'));
      assert(!attachment.includes(Buffer.from([69, 120, 105, 102, 0, 0])));
      const schema = JSON.parse(readFileSync(value('--output-schema'), 'utf8'));
      assert.deepEqual(schema.required, ['objects', 'text']);
      assert.match(readFileSync(0, 'utf8'), /attached GoPro frame/);
      const result = existsSync(new URL('./fail', import.meta.url))
        ? { objects: [], text: 'wrong type' }
        : { objects: ['trail sign'], text: ['SKI SCHOOL'] };
      writeFileSync(value('--output-last-message'), JSON.stringify(result));
    `);
    process.env.FRAME_EXTRACTOR_CODEX = stub;
    process.env.OPENAI_BASE_URL = 'https://example.invalid';
    const { path, count } = await analyzeFrames(directory, { quality: 'codex' });
    assert.equal(count, 1);
    assert.equal(path, join(directory, 'frame_analysis.codex.json'));
    const published = await readFile(path, 'utf8');
    assert.deepEqual(JSON.parse(published), [{ frame, objects: ['trail sign'], text: ['SKI SCHOOL'] }]);
    assert.deepEqual(await readFile(join(directory, 'frames', frame)), original);
    await writeFile(join(directory, 'fail'), '');
    await assert.rejects(analyzeFrames(directory, { quality: 'codex' }), /Codex returned an invalid text array/);
    assert.equal(await readFile(path, 'utf8'), published);
  } finally {
    if (savedCommand === undefined) delete process.env.FRAME_EXTRACTOR_CODEX;
    else process.env.FRAME_EXTRACTOR_CODEX = savedCommand;
    if (savedBaseUrl === undefined) delete process.env.OPENAI_BASE_URL;
    else process.env.OPENAI_BASE_URL = savedBaseUrl;
    await rm(directory, { recursive: true, force: true });
  }
});

test('retries a llama.cpp grammar failure with the same image and validates the JSON reply', async t => {
  const { requestVisionLabels } = await import('../src/vision-analysis.js');
  const requests = [];
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'http://127.0.0.1:20001/v1/chat/completions');
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) {
      return Response.json({ error: { message: 'got exception: Unexpected empty grammar stack after accepting piece: G (38)' } }, { status: 500 });
    }
    const content = '{"items":["trail sign","trail sign"]}';
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  });
  const labels = await requestVisionLabels('http://127.0.0.1:20001', Buffer.from('image'), 'Find objects.', {
    log: message => messages.push(message),
  });
  assert.deepEqual(labels, ['trail sign']);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].response_format.type, 'json_object');
  assert.equal(requests[1].response_format, undefined);
  assert.match(requests[1].grammar, /^root ::= /);
  assert.deepEqual(requests[1].messages, requests[0].messages);
  assert.equal(messages.length, 1);
});

test('recognizes printed text with the locally installed Tesseract data', { timeout: 20_000 }, async () => {
  const { openTextReader } = await import('../src/ocr.js');
  const reader = await openTextReader();
  try {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="540" height="140"><rect width="540" height="140" fill="white"/><text x="35" y="100" font-family="sans-serif" font-weight="bold" font-size="70">SKI SCHOOL</text></svg>';
    const image = sharp(await sharp(Buffer.from(svg)).png().toBuffer());
    assert.ok((await reader.recognize([image])).includes('SKI SCHOOL'));
  } finally {
    await reader.close();
  }
});

test('samples first frames at grid targets using presentation time, without duplicates', async () => {
  const frames = [9, 9.25, 9.55, 9.94, 10.67, 11.1].map(time => ({ time }));
  const candidates = await Array.fromAsync(sampleFrames(frames, 2));
  assert.deepEqual(candidates.map(frame => frame.time), [9, 9.55, 10.67, 11.1]);
  assert.equal(candidates[0].timestamp, 0);
  const fast = await Array.fromAsync(sampleFrames(frames, 120));
  assert.equal(fast.length, frames.length);
});

test('keeps the last frame as an anchor and suppresses a recently selected view', () => {
  const selection = new Selector(config);
  selection.consider(0, [1, 0]).accept('A');
  assert.equal(selection.consider(0.49, [0, 1]).rejection, 'minimum_interval');
  selection.consider(0.5, [0, 1]).accept('B');
  assert.equal(selection.consider(10, [1, 0]).rejection, 'similarity');
  assert.equal(selection.consider(20, [0, 1]).rejection, 'similarity');
  assert.equal(selection.consider(20, [1, 0]).match, 'B');
});

test('uses a strict similarity cutoff and accumulates gradual change', () => {
  const selection = new Selector({ ...config, minInterval: 0, similarityThreshold: 0.8, historyWindow: 0 });
  selection.consider(0, [1, 0]).accept('A');
  assert.equal(selection.consider(1, [4, 3]).rejection, 'similarity');
  assert.equal(selection.consider(2, [3, 4]).match, 'A');
  assert.throws(() => selection.consider(2, [0, 0]), /invalid image embedding/);
  const duplicates = new Selector({ ...config, similarityThreshold: 1 });
  duplicates.consider(0, [1, 1]).accept('A');
  assert.equal(duplicates.consider(1, [1, 1]).rejection, 'similarity');
});

function klv(key, type, size, data) {
  const record = Buffer.alloc(8 + Math.ceil(data.length / 4) * 4);
  record.write(key, 'ascii');
  record.writeUInt8(type.charCodeAt(0), 4);
  record.writeUInt8(size, 5);
  record.writeUInt16BE(data.length / size, 6);
  data.copy(record, 8);
  return record;
}

function signed(values) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeInt32BE(value, 4 * index));
  return buffer;
}

const scales = [10_000_000, 10_000_000, 1000, 1000, 100, 1, 1000, 100, 1];
const packet = streams => ({ time: 2, duration: 1, data: klv('DEVC', '\0', 1, Buffer.concat(streams)) });
const stream = tags => klv('STRM', '\0', 1, Buffer.concat(tags));

test('reads two GPS5 fixes with scaling, packet clock and source UTC', () => {
  const gps5 = stream([
    klv('SCAL', 'l', 4, signed(scales.slice(0, 5))),
    klv('GPSF', 'L', 4, signed([3])),
    klv('GPSU', 'U', 16, Buffer.from('260101000004.500')),
    klv('GPS5', 'l', 20, signed([-338568000, 1512153000, 12000, 0, 0, -338560000, 1512100000, 13000, 0, 0])),
  ]);
  const samples = parseGpsPacket(packet([gps5]));
  assert.deepEqual(samples.map(({ time }) => time), [2, 2.5]);
  assert.equal(samples[0].fix.latitude, -33.8568);
  assert.equal(samples[1].fix.source_altitude_meters, 13);
  assert.equal(samples[1].fix.fix_time_utc, '2026-01-01T00:00:05.000Z');
});

test('reads GPS9 per-sample status and UTC, and refuses gaps or stale fixes', async () => {
  const sample = (latitude, clock, fix) => {
    const buffer = Buffer.alloc(32);
    signed([latitude, -1200000000, 12000, 0, 0, 1, clock]).copy(buffer);
    buffer.writeUInt16BE(fix, 30);
    return buffer;
  };
  const gps9 = stream([
    klv('SCAL', 'l', 4, signed(scales)), klv('TYPE', 'c', 1, Buffer.from('lllllllSS')),
    klv('GPS9', '?', 32, Buffer.concat([sample(440000000, 1500, 2), sample(0, 1750, 0), sample(450000000, 2000, 3), sample(460000000, 2250, 3)])),
  ]);
  const samples = parseGpsPacket(packet([gps9]));
  assert.equal(samples[0].fix.fix_time_utc, '2000-01-02T00:00:01.500Z');
  assert.equal(samples[0].fix.source_altitude_meters, null);
  const matcher = new GpsMatcher((async function* () { yield* samples; })(), 0.125);
  assert.equal((await matcher.match(2.125, 1)).longitude, -120);
  assert.equal(await matcher.match(2.375, 1), null);
  assert.equal((await matcher.match(2.625, 1)).latitude, 45);
  assert.equal(await matcher.match(3, 1), null);
  await matcher.close();
});

test('reads ffprobe compact packet output without including the hex preview', () => {
  const line = 'pts=2000|duration=1000|data=\\n00000000: 4445 5643 0001 0000                      DEVC....\\n';
  assert.deepEqual(parsePacket(line, 0.001), { time: 2, duration: 1, data: Buffer.from('4445564300010000', 'hex') });
});

for (const format of ['jpeg', 'png']) {
  test(`embeds standalone signed GPS and time in ${format}`, async () => {
    const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#668888' } }).toFormat(format).toBuffer();
    const gps = { latitude: -33.8568123, longitude: -151.2153123, fix_type: '3d', source_altitude_meters: -12.5,
      source_altitude_datum: 'WGS 84 ellipsoid',
      fix_time_utc: '2026-01-01T23:59:01.123Z' };
    const encoded = embedGps(image, format, gps);
    const tags = ExifReader.load(encoded, { expanded: true });
    assert.ok(Math.abs(tags.gps.Latitude - gps.latitude) < 0.000001);
    assert.ok(Math.abs(tags.gps.Longitude - gps.longitude) < 0.000001);
    assert.equal(tags.gps.Altitude, -12.5);
    assert.equal(tags.exif.GPSDateStamp.description, '2026:01:01');
    assert.equal((await sharp(encoded).metadata()).width, 8);
  });
}

test('quality filter is opt-in and independently rejects near-black and flat frames', async () => {
  const black = { pixels: Buffer.alloc(8 * 8 * 3), width: 8, height: 8 };
  const flat = { ...black, pixels: Buffer.alloc(black.pixels.length, 128) };
  assert.equal(await passesQuality(black, config.quality), true);
  assert.equal(await passesQuality(black, { ...config.quality, enabled: true, blur: false }), false);
  assert.equal(await passesQuality(flat, { ...config.quality, enabled: true, exposure: false }), false);
});

async function writeTestModel(directory, { symbolicImageShape = false } = {}) {
  // Opset 11 ReduceMean on the two spatial axes. Output is the three RGB means per image.
  const graph = symbolicImageShape
    ? 'CAY6xwEKSAoMcGl4ZWxfdmFsdWVzEgxpbWFnZV9lbWJlZHMiClJlZHVjZU1lYW4qDQoEYXhlc0ICAgOgAQcqDwoIa2VlcGRpbXMYAKABAhINdGVzdF9yZ2JfbWVhblpHCgxwaXhlbF92YWx1ZXMSNwo1CAESMQoMEgpiYXRjaF9zaXplCg4SDG51bV9jaGFubmVscwoIEgZoZWlnaHQKBxIFd2lkdGhiIwoMaW1hZ2VfZW1iZWRzEhMKEQgBEg0KBxIFYmF0Y2gKAggDQgIQCw=='
    : 'CAY6qwEKSAoMcGl4ZWxfdmFsdWVzEgxpbWFnZV9lbWJlZHMiClJlZHVjZU1lYW4qDQoEYXhlc0ICAgOgAQcqDwoIa2VlcGRpbXMYAKABAhINdGVzdF9yZ2JfbWVhblorCgxwaXhlbF92YWx1ZXMSGwoZCAESFQoHEgViYXRjaAoCCAMKAggICgIICGIjCgxpbWFnZV9lbWJlZHMSEwoRCAESDQoHEgViYXRjaAoCCANCAhAL';
  const weights = Buffer.from(graph, 'base64');
  await writeFile(join(directory, 'mean.onnx'), weights);
  const manifest = join(directory, 'manifest.json');
  await writeFile(manifest, JSON.stringify({ model: 'rgb-mean', checkpoint: 'test', file: 'mean.onnx',
    sha256: createHash('sha256').update(weights).digest('hex'), input: 'pixel_values', output: 'image_embeds',
    size: 8, mean: [0, 0, 0], std: [1, 1, 1] }));
  return ['--model', 'rgb-mean', '--pretrained', manifest];
}

test('runs batched image inference with fixed and symbolic image dimensions', async () => {
  const { createEncoder } = await import('../src/model.js');
  const temporary = await mkdtemp(join(tmpdir(), 'frame-extractor-model-test-'));
  try {
    const solid = color => ({ pixels: Buffer.from(Array(64).fill(color).flat()), width: 8, height: 8 });
    for (const symbolicImageShape of [false, true]) {
      const args = await writeTestModel(temporary, { symbolicImageShape });
      const encoder = await createEncoder(parseOptions(['example.mp4', ...args]), { log() {} });
      try {
        assert.equal(encoder.configuration.actual_device, 'cpu');
        const embeddings = await encoder.embed([solid([255, 0, 0]), solid([0, 255, 0])]);
        assert.deepEqual(embeddings.map(vector => Array.from(vector)), [[1, 0, 0], [0, 1, 0]]);
      } finally {
        await encoder.close();
      }
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test('tries the alternate checkpoint only when the CLI chooses the model', async t => {
  const { prepareModel } = await import('../src/model.js');
  const cache = await mkdtemp(join(tmpdir(), 'frame-extractor-download-test-'));
  const oldCache = process.env.FRAME_EXTRACTOR_MODEL_CACHE;
  process.env.FRAME_EXTRACTOR_MODEL_CACHE = cache;
  const hosts = [];
  const messages = [];
  t.mock.method(globalThis, 'fetch', async url => {
    hosts.push(new URL(url).hostname);
    throw new TypeError('fetch failed', { cause: { code: 'ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE' } });
  });
  try {
    await assert.rejects(prepareModel(parseOptions(['--prepare-model']), { log: message => messages.push(message) }), /Cannot download MobileNetV2/);
    assert.deepEqual(hosts, ['huggingface.co', 'media.githubusercontent.com']);
    assert.ok(messages.some(message => message.includes('Trying MobileNetV2')));
    hosts.length = 0;
    await assert.rejects(prepareModel(parseOptions(['--prepare-model', '--model', 'ViT-B-32'])), /Cannot download ViT-B-32/);
    assert.deepEqual(hosts, ['huggingface.co']);
    assert.deepEqual(await readdir(cache), []);
  } finally {
    if (oldCache === undefined) delete process.env.FRAME_EXTRACTOR_MODEL_CACHE;
    else process.env.FRAME_EXTRACTOR_MODEL_CACHE = oldCache;
    await rm(cache, { recursive: true, force: true });
  }
});

const fixture = process.env.FRAME_EXTRACTOR_TEST_VIDEO;
test('runs the packaged pipeline on a GoPro MP4 with GPS and preserves outputs on a repeat run', { skip: !fixture, timeout: 120_000 }, async t => {
  const { runExtraction } = await import('../src/run.js');
  const temporary = await mkdtemp(join(tmpdir(), 'frame-extractor-test-'));
  const output = join(temporary, 'output');
  try {
    const checkpoint = process.env.FRAME_EXTRACTOR_TEST_DEFAULT_MODEL === '1' ? ['--model', 'ViT-B-32'] : await writeTestModel(temporary);
    const options = parseOptions([fixture, '--output-dir', output, '--sample-fps', '1', ...checkpoint]);
    const { destination } = await runExtraction(options, { version: 'test', signal: t.signal });
    const metadataPath = join(destination, 'metadata.json');
    const original = await readFile(metadataPath, 'utf8');
    const result = JSON.parse(original);
    assert.ok(result.extracted_frames.length > 0);
    assert.equal(result.statistics.sampled_count, result.statistics.selected_count +
      Object.values(result.statistics.rejected_counts).reduce((a, b) => a + b, 0));
    for (const frame of result.extracted_frames) {
      const tags = ExifReader.load(await readFile(join(destination, frame.path)), { expanded: true });
      assert.ok(Math.abs(tags.gps.Latitude - frame.gps.latitude) < 0.000001);
      assert.ok(Math.abs(tags.gps.Longitude - frame.gps.longitude) < 0.000001);
    }
    assert.ok(result.contact_sheets.length > 0);
    await assert.rejects(runExtraction(options, { version: 'test' }), /Output already exists/);
    assert.equal(await readFile(metadataPath, 'utf8'), original);
    assert.equal((await readdir(output)).length, 1);

    const pngOptions = parseOptions([fixture, '--output-dir', join(temporary, 'png-output'), '--sample-fps', '1',
      '--image-format', 'png', '--batch-size', '1', '--no-contact-sheet', ...checkpoint]);
    const png = await runExtraction(pngOptions, { version: 'test', signal: t.signal });
    const pngMetadata = JSON.parse(await readFile(join(png.destination, 'metadata.json'), 'utf8'));
    assert.deepEqual(pngMetadata.contact_sheets, []);
    assert.deepEqual(pngMetadata.extracted_frames.map(frame => frame.timestamp_seconds),
      result.extracted_frames.map(frame => frame.timestamp_seconds));
    for (const [index, frame] of pngMetadata.extracted_frames.entries()) {
      const image = await readFile(join(png.destination, frame.path));
      const tags = ExifReader.load(image, { expanded: true });
      assert.ok(Math.abs(tags.gps.Latitude - frame.gps.latitude) < 0.000001);
      assert.ok(Math.abs(tags.gps.Longitude - frame.gps.longitude) < 0.000001);
      if (frame.max_cosine_similarity !== null) {
        assert.ok(Math.abs(frame.max_cosine_similarity - result.extracted_frames[index].max_cosine_similarity) < 0.00001);
      }
    }

    const qualityOptions = parseOptions([fixture, '--output-dir', join(temporary, 'quality-output'), '--sample-fps', '1',
      '--quality-filter', '--no-blur-check', '--black-level', '254', '--white-level', '255', '--exposure-fraction', '0.5', ...checkpoint]);
    const quality = await runExtraction(qualityOptions, { version: 'test', signal: t.signal });
    assert.equal(quality.statistics.selected_count, 0);
    assert.ok(quality.statistics.rejected_counts.quality > 0);
    assert.deepEqual(await readdir(join(quality.destination, 'frames')), []);
    assert.deepEqual((await readdir(quality.destination)).sort(), ['frames', 'metadata.json']);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
