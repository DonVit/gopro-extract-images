import { spawn } from 'node:child_process';
import { basename } from 'node:path';
import { createInterface } from 'node:readline';

const ffmpeg = () => process.env.FRAME_EXTRACTOR_FFMPEG || 'ffmpeg';
const ffprobe = () => process.env.FRAME_EXTRACTOR_FFPROBE || 'ffprobe';

function start(command, args, signal) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, signal });
  let failure;
  child.on('error', error => { failure = error; });
  const done = new Promise(resolve => child.once('close', (code, termination) => resolve({ code, termination })));
  return { child, async check(details) {
    const { code, termination } = await done;
    signal?.throwIfAborted();
    if (failure?.code === 'ENOENT') throw new Error(`Cannot find ${command}. Install FFmpeg and ffprobe or set their executable paths.`);
    if (failure) throw failure;
    if (code !== 0) {
      if (details.includes("Unknown encoder 'rawvideo'")) throw new Error('This FFmpeg build lacks the rawvideo encoder. Install a full FFmpeg build.');
      throw new Error(`${basename(command)} failed (${code ?? termination}): ${details.trim() || 'no diagnostics'}`);
    }
  }, async close() {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    child.stdout.destroy();
    child.stderr.destroy();
    await done;
  } };
}

function diagnostics(stream) {
  let tail = '';
  stream.setEncoding('utf8').on('data', chunk => { tail = (tail + chunk).slice(-8192); });
  return () => tail;
}

function rational(value) {
  const [numerator, denominator] = String(value).split('/').map(Number);
  const result = numerator / denominator;
  return Number.isFinite(result) && result > 0 ? result : null;
}

function optionalNumber(value) {
  const number = Number(value);
  return value == null || value === '' || !Number.isFinite(number) ? null : number;
}

export async function inspectMedia(input, signal) {
  const probe = start(ffprobe(), ['-v', 'error', '-show_program_version', '-show_streams', '-show_format', '-of', 'json', input], signal);
  const errors = diagnostics(probe.child.stderr);
  try {
    let output = '';
    for await (const chunk of probe.child.stdout.setEncoding('utf8')) output += chunk;
    await probe.check(errors());
    const information = JSON.parse(output);
    if (!information.format?.format_name?.split(',').includes('mp4')) throw new Error('Input is not an MP4 container');
    const streams = information.streams ?? [];
    const video = streams.filter(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
    const selected = video.find(stream => stream.disposition?.default) ?? video[0];
    if (!selected) throw new Error('MP4 has no decodable video stream');
    const gps = streams.find(stream => stream.codec_tag_string === 'gpmd');
    if (!gps) throw new Error('MP4 has no GoPro GPMF GPS track. Use the original camera file recorded with GPS enabled.');
    const gpsTimeBase = rational(gps.time_base);
    if (!gpsTimeBase) throw new Error('The GPS track has no usable time base');
    return {
      videoIndex: selected.index, gpsIndex: gps.index, gpsTimeBase,
      duration: optionalNumber(selected.duration) ?? optionalNumber(information.format.duration),
      fps: rational(selected.avg_frame_rate), frameCount: optionalNumber(selected.nb_frames),
      ffprobeVersion: information.program_version?.version ?? null,
    };
  } finally {
    await probe.close();
  }
}

async function* describeFrames(stderr, state) {
  let timeBase;
  const lines = createInterface({ input: stderr, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (line.startsWith('ffmpeg version ')) state.version = line.split(/\s+/)[2];
      if (!line.includes('showinfo')) {
        state.tail = (state.tail + line + '\n').slice(-8192);
        continue;
      }
      const config = /config in time_base:\s*(\d+\/\d+)/.exec(line);
      if (config) timeBase = rational(config[1]);
      const frame = /\bn:\s*(\d+)\s+pts:\s*(\S+).*?\bs:(\d+)x(\d+)/.exec(line);
      if (frame) {
        const time = Number(frame[2]) * timeBase;
        if (!timeBase || !Number.isFinite(time)) throw new Error('A decoded frame has no presentation timestamp');
        yield { time, width: Number(frame[3]), height: Number(frame[4]) };
      }
    }
  } finally {
    lines.close();
  }
}

export async function* decodeFrames(input, index, state, signal) {
  const ff = start(ffmpeg(), [
    '-nostdin', '-nostats', '-loglevel', 'info', '-xerror', '-copyts', '-i', input,
    '-map', `0:${index}`, '-an', '-sn', '-dn', '-vf', 'showinfo=checksum=0', '-fps_mode', 'passthrough',
    '-c:v', 'rawvideo', '-threads:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1',
  ], signal);
  const frameInfo = describeFrames(ff.child.stderr, state);
  const data = ff.child.stdout.iterator({ destroyOnReturn: false });
  let chunk = Buffer.alloc(0);
  let cursor = 0;
  let dimensions;
  try {
    for await (const frame of frameInfo) {
      const size = `${frame.width}x${frame.height}`;
      dimensions ??= size;
      if (size !== dimensions) throw new Error('Video dimensions change mid-stream');
      const pixels = Buffer.allocUnsafe(frame.width * frame.height * 3);
      for (let filled = 0; filled < pixels.length;) {
        if (cursor === chunk.length) {
          const next = await data.next();
          if (next.done) throw new Error(`FFmpeg ended during a decoded frame. ${state.tail.trim()}`);
          chunk = next.value;
          cursor = 0;
        }
        const size = Math.min(chunk.length - cursor, pixels.length - filled);
        chunk.copy(pixels, filled, cursor, cursor + size);
        cursor += size;
        filled += size;
      }
      yield { ...frame, pixels };
    }
    if (cursor !== chunk.length || !(await data.next()).done) throw new Error('Decoded pixels are missing their presentation timestamps');
    await ff.check(state.tail);
  } finally {
    await ff.close();
    await frameInfo.return();
    await data.return();
  }
}

export function parsePacket(line, timeBase) {
  const match = /^pts=([^|]+)(?:\|duration=([^|]+))?\|data=(.*)$/.exec(line);
  if (!match) return null;
  const time = Number(match[1]) * timeBase;
  if (!Number.isFinite(time)) throw new Error('A GPS packet has no presentation timestamp');
  const duration = optionalNumber(match[2]);
  const hex = [];
  // ffprobe pads its hex column to 39 characters and then prints an ASCII preview.
  for (const row of match[3].matchAll(/(?:^|\\n)[a-f0-9]+: ([\da-f ]{39})/gi)) {
    hex.push(row[1].replaceAll(' ', ''));
  }
  if (hex.length === 0) throw new Error('Cannot read the GPS packet data reported by ffprobe');
  return { time, duration: duration === null ? null : duration * timeBase, data: Buffer.from(hex.join(''), 'hex') };
}

export async function* readGpsPackets(input, { gpsIndex, gpsTimeBase }, signal) {
  const probe = start(ffprobe(), ['-v', 'error', '-select_streams', String(gpsIndex), '-show_packets',
    '-show_data', '-show_entries', 'packet=pts,duration,data', '-of', 'compact=p=0:escape=c', input], signal);
  const errors = diagnostics(probe.child.stderr);
  const lines = createInterface({ input: probe.child.stdout, crlfDelay: Infinity });
  let pending;
  try {
    for await (const line of lines) {
      const packet = parsePacket(line, gpsTimeBase);
      if (!packet) continue;
      if (pending) {
        const untilNext = packet.time - pending.time;
        if (!(untilNext > 0)) throw new Error('GPS packets have an unusable presentation timeline');
        const duration = pending.duration > 0 ? Math.min(pending.duration, untilNext) : untilNext;
        yield { ...pending, duration };
      }
      pending = packet;
    }
    await probe.check(errors());
    if (pending) {
      if (!(pending.duration > 0)) throw new Error('The final GPS packet has no usable duration');
      yield pending;
    }
  } finally {
    lines.close();
    await probe.close();
  }
}
