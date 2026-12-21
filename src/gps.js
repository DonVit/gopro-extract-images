import { TIME_EPSILON } from './selection.js';

function* records(buffer) {
  for (let offset = 0; offset + 8 <= buffer.length;) {
    if (buffer.readUInt32BE(offset) === 0) break;
    const key = buffer.toString('ascii', offset, offset + 4);
    const type = String.fromCharCode(buffer[offset + 4]);
    const size = buffer[offset + 5];
    const count = buffer.readUInt16BE(offset + 6);
    const end = offset + 8 + size * count;
    if (end > buffer.length) throw new Error(`Truncated GPMF ${key} record`);
    yield { key, type, size, count, data: buffer.subarray(offset + 8, end) };
    offset = end + ((4 - end % 4) % 4);
  }
}

function numbers({ type, data } = {}) {
  const format = {
    b: [1, 'readInt8'], B: [1, 'readUInt8'], s: [2, 'readInt16BE'], S: [2, 'readUInt16BE'],
    l: [4, 'readInt32BE'], L: [4, 'readUInt32BE'], f: [4, 'readFloatBE'], d: [8, 'readDoubleBE'],
  }[type];
  if (!format) return [];
  const [width, reader] = format;
  const output = [];
  for (let offset = 0; offset + width <= data.length; offset += width) output.push(data[reader](offset));
  return output;
}

function gps5Utc(record) {
  const parts = /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(?:\.(\d{1,3}))?$/.exec(record?.data.toString('ascii').replace(/\0+$/, '') ?? '');
  if (!parts) return null;
  const [, year, month, day, hour, minute, second, fraction = ''] = parts;
  const base = `20${year}-${month}-${day}T${hour}:${minute}:${second}`;
  const time = Date.parse(`${base}.${fraction.padEnd(3, '0')}Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(base) ? time : null;
}

function gps9Utc(days, seconds) {
  if (!Number.isInteger(days) || days < 0 || days > 36_524 || !(seconds >= 0 && seconds < 86_400)) return null;
  return Date.UTC(2000, 0, 1) + days * 86_400_000 + Math.round(seconds * 1000);
}

export function parseGpsPacket(packet) {
  const events = [];
  for (const device of records(packet.data)) {
    if (device.key !== 'DEVC' || device.type !== '\0') continue;
    for (const stream of records(device.data)) {
      if (stream.key !== 'STRM' || stream.type !== '\0') continue;
      const tags = new Map(Array.from(records(stream.data), record => [record.key, record]));
      const scales = numbers(tags.get('SCAL'));
      const status = numbers(tags.get('GPSF'))[0];
      const utc5 = gps5Utc(tags.get('GPSU'));
      for (const kind of ['GPS5', 'GPS9']) {
        const record = tags.get(kind);
        if (!record?.count) continue;
        const gps9 = kind === 'GPS9';
        const layout = tags.get('TYPE')?.data.toString('ascii').replace(/\0+$/, '');
        if (gps9 ? record.size !== 32 || (layout && layout !== 'lllllllSS') : record.type !== 'l' || record.size !== 20) {
          throw new Error(`Unsupported GoPro ${kind} sample layout`);
        }
        const scale = index => scales.length === 1 ? scales[0] : scales[index];
        if (![0, 1, 2].every(index => Number.isFinite(scale(index)) && scale(index) > 0)) {
          throw new Error(`GoPro ${kind} record has no usable coordinate scale`);
        }
        const period = packet.duration / record.count;
        for (let index = 0; index < record.count; index++) {
          const offset = index * record.size;
          const coordinate = column => record.data.readInt32BE(offset + column * 4) / scale(column);
          const dimension = gps9 ? record.data.readUInt16BE(offset + 30) / (scale(8) ?? 1) : status;
          const latitude = coordinate(0);
          const longitude = coordinate(1);
          const valid = (dimension === 2 || dimension === 3) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
          const time = packet.time + index * period;
          const utc = gps9 ? gps9Utc(coordinate(5), coordinate(6)) : utc5 === null ? null : utc5 + Math.round(index * period * 1000);
          events.push({ time, end: time + period, kind, fix: valid ? {
            latitude, longitude,
            source_altitude_meters: dimension === 3 ? coordinate(2) : null,
            source_altitude_datum: dimension === 3 ? 'WGS 84 ellipsoid' : null,
            fix_type: `${dimension}d`, fix_time_utc: utc === null ? null : new Date(utc).toISOString(),
          } : null });
        }
      }
    }
  }
  // Prefer a valid GPS9 fix when both formats report the same sample time.
  events.sort((a, b) => a.time - b.time);
  const samples = [];
  for (const event of events) {
    const previous = samples.at(-1);
    if (!previous || event.time - previous.time > TIME_EPSILON) samples.push(event);
    else if (event.fix && (!previous.fix || event.kind === 'GPS9')) samples[samples.length - 1] = event;
  }
  return samples;
}

export async function* gpsEvents(packets) {
  let previous = -Infinity;
  for await (const packet of packets) {
    for (const event of parseGpsPacket(packet)) {
      if (event.time < previous - TIME_EPSILON) throw new Error('GoPro GPS samples are out of presentation order');
      previous = event.time;
      yield event;
    }
  }
}

export class GpsMatcher {
  #iterator;
  #previous = null;
  #next;
  #invalidUntil = -Infinity;
  validFixesSeen = 0;

  constructor(events, maxOffset) {
    this.#iterator = events[Symbol.asyncIterator]();
    this.maxOffset = maxOffset;
  }

  async #advance() {
    this.#next = await this.#iterator.next();
    if (this.#next.value?.fix) this.validFixesSeen++;
  }

  async match(time, origin) {
    if (!this.#next) await this.#advance();
    while (!this.#next.done && this.#next.value.time <= time + TIME_EPSILON) {
      const event = this.#next.value;
      this.#previous = event.fix ? event : null;
      this.#invalidUntil = event.fix ? -Infinity : event.end;
      await this.#advance();
    }
    if (time < this.#invalidUntil - TIME_EPSILON) return null;
    const next = this.#next.value?.fix ? this.#next.value : null;
    let nearest = this.#previous;
    if (next && (!nearest || next.time - time < time - nearest.time - TIME_EPSILON)) nearest = next;
    if (!nearest || Math.abs(nearest.time - time) > this.maxOffset + TIME_EPSILON) return null;
    return {
      ...nearest.fix, sample_timestamp_seconds: nearest.time - origin, offset_seconds: nearest.time - time,
    };
  }

  async close() {
    await this.#iterator.return?.();
  }
}
