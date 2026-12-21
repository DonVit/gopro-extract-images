import { crc32 } from 'node:zlib';

const ascii = value => Buffer.from(`${value}\0`, 'ascii');

function rationals(values) {
  const data = Buffer.alloc(values.length * 8);
  values.forEach(([numerator, denominator], index) => {
    data.writeUInt32LE(numerator, index * 8);
    data.writeUInt32LE(denominator, index * 8 + 4);
  });
  return data;
}

function degrees(value) {
  const ticks = Math.round(Math.abs(value) * 3600 * 1_000_000);
  const seconds = ticks % 60_000_000;
  const minutes = Math.floor(ticks / 60_000_000);
  return rationals([[Math.floor(minutes / 60), 1], [minutes % 60, 1], [seconds, 1_000_000]]);
}

export function gpsExif(gps) {
  if (!Number.isFinite(gps.latitude) || Math.abs(gps.latitude) > 90 ||
      !Number.isFinite(gps.longitude) || Math.abs(gps.longitude) > 180) {
    throw new Error('Cannot write an invalid EXIF GPS coordinate');
  }
  const entries = [];
  const add = (tag, type, data, count = data.length) => entries.push({ tag, type, data, count });
  add(0, 1, Buffer.from([2, 4, 0, 0]));
  add(1, 2, ascii(gps.latitude < 0 ? 'S' : 'N'));
  add(2, 5, degrees(gps.latitude), 3);
  add(3, 2, ascii(gps.longitude < 0 ? 'W' : 'E'));
  add(4, 5, degrees(gps.longitude), 3);
  if (gps.fix_type === '3d' && gps.source_altitude_datum === 'WGS 84 ellipsoid' && Number.isFinite(gps.source_altitude_meters)) {
    const altitude = gps.source_altitude_meters;
    // EXIF 3.1 uses 0 and 1 for heights relative to the ellipsoid.
    add(5, 1, Buffer.from([altitude < 0 ? 1 : 0]));
    add(6, 5, rationals([[Math.round(Math.abs(altitude) * 1000), 1000]]), 1);
  }
  const utc = gps.fix_time_utc ? new Date(gps.fix_time_utc) : null;
  if (utc && Number.isFinite(+utc)) {
    add(7, 5, rationals([[utc.getUTCHours(), 1], [utc.getUTCMinutes(), 1],
      [utc.getUTCSeconds() * 1000 + utc.getUTCMilliseconds(), 1000]]), 3);
  }
  add(10, 2, ascii(gps.fix_type === '3d' ? '3' : '2'));
  add(18, 2, ascii('WGS-84'));
  if (utc && Number.isFinite(+utc)) add(29, 2, ascii(utc.toISOString().slice(0, 10).replaceAll('-', ':')));

  const exifOffset = 38;
  const gpsOffset = 56;
  const headerSize = gpsOffset + 2 + 12 * entries.length + 4;
  const tiff = Buffer.alloc(headerSize + entries.reduce((sum, { data }) => sum + (data.length > 4 ? data.length + data.length % 2 : 0), 0));
  tiff.write('II');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  tiff.writeUInt16LE(0x8769, 10);
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(exifOffset, 18);
  tiff.writeUInt16LE(0x8825, 22);
  tiff.writeUInt16LE(4, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt32LE(gpsOffset, 30);
  tiff.writeUInt16LE(1, exifOffset);
  tiff.writeUInt16LE(0x9000, exifOffset + 2);
  tiff.writeUInt16LE(7, exifOffset + 4);
  tiff.writeUInt32LE(4, exifOffset + 6);
  tiff.write('0310', exifOffset + 10, 'ascii');
  tiff.writeUInt16LE(entries.length, gpsOffset);
  let dataOffset = headerSize;
  entries.forEach(({ tag, type, data, count }, index) => {
    const entry = gpsOffset + 2 + index * 12;
    tiff.writeUInt16LE(tag, entry);
    tiff.writeUInt16LE(type, entry + 2);
    tiff.writeUInt32LE(count, entry + 4);
    if (data.length <= 4) data.copy(tiff, entry + 8);
    else {
      tiff.writeUInt32LE(dataOffset, entry + 8);
      data.copy(tiff, dataOffset);
      dataOffset += data.length + data.length % 2;
    }
  });
  return tiff;
}

export function embedGps(image, format, gps) {
  const tiff = gpsExif(gps);
  if (format === 'jpeg' && image.readUInt16BE(0) === 0xffd8) {
    const app1 = Buffer.from([0xff, 0xe1, 0, 0, 0x45, 0x78, 0x69, 0x66, 0, 0]);
    app1.writeUInt16BE(tiff.length + 8, 2);
    const offset = image.readUInt16BE(2) === 0xffe0 ? 4 + image.readUInt16BE(4) : 2;
    return Buffer.concat([image.subarray(0, offset), app1, tiff, image.subarray(offset)]);
  }
  if (format === 'png' && image.toString('ascii', 12, 16) === 'IHDR') {
    const chunk = Buffer.alloc(tiff.length + 12);
    chunk.writeUInt32BE(tiff.length);
    chunk.write('eXIf', 4, 'ascii');
    tiff.copy(chunk, 8);
    chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
    return Buffer.concat([image.subarray(0, 33), chunk, image.subarray(33)]);
  }
  throw new Error(`Cannot embed GPS in the encoded ${format} image`);
}
