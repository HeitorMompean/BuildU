/**
 * Synthetic image fixtures built byte by byte.
 *
 * They are deliberately tiny but structurally valid, and each carries planted
 * metadata (`PLANTED_GPS`) so a test can prove the processor removed it rather
 * than merely re-encoded the file. No real photo, person or location is used.
 */
import { deflateSync } from 'node:zlib';

export const PLANTED_GPS = 'GPSLatitude=51.5074;GPSLongitude=-0.1278';
export const PLANTED_CAMERA = 'Make=SyntheticCam;Model=AttackBox';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer, corruptCrc = false): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(corruptCrc ? (crc32(body) ^ 0xffffffff) >>> 0 : crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** Minimal 2x2 RGB PNG, optionally with a metadata-bearing eXIf chunk. */
export function buildPng(options: { withExif?: boolean; corruptCrc?: boolean } = {}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.from([0, 1, 2, 3, 4, 5, 6, 0, 7, 8, 9, 10, 11, 12]);
  const parts = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
  ];
  if (options.withExif === true) {
    // TIFF little-endian header plus planted ASCII metadata: not a full Exif
    // block, but exactly the container a stripping implementation must drop.
    parts.push(
      pngChunk('eXIf', Buffer.concat([Buffer.from('II*\u0000', 'latin1'), Buffer.from(`${PLANTED_GPS};${PLANTED_CAMERA}`)])),
    );
  }
  parts.push(pngChunk('IDAT', deflateSync(raw), options.corruptCrc === true));
  parts.push(pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = marker;
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

/** Minimal 4x4 JPEG with a planted APP1 Exif segment. */
export function buildJpeg(options: { withExif?: boolean } = {}): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  if (options.withExif !== false) {
    parts.push(
      jpegSegment(
        0xe1,
        Buffer.concat([Buffer.from('Exif\u0000\u0000', 'latin1'), Buffer.from(`${PLANTED_GPS};${PLANTED_CAMERA}`)]),
      ),
    );
  }
  const frame = Buffer.alloc(15);
  frame[0] = 8; // precision
  frame.writeUInt16BE(4, 1); // height
  frame.writeUInt16BE(4, 3); // width
  frame[5] = 3; // components
  for (let component = 0; component < 3; component += 1) {
    frame[6 + component * 3] = component + 1;
    frame[7 + component * 3] = 0x11;
    frame[8 + component * 3] = 0;
  }
  parts.push(jpegSegment(0xc0, frame));

  const scan = Buffer.from([3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  parts.push(jpegSegment(0xda, scan));
  parts.push(Buffer.from([0x12, 0x34, 0x56, 0x78]));
  parts.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

/** RIFF/WebP container with an EXIF chunk and a minimal VP8X payload. */
export function buildWebp(options: { withExif?: boolean } = {}): Buffer {
  const chunks: Buffer[] = [];
  const vp8x = Buffer.alloc(10);
  vp8x.writeUInt32LE(0, 0);
  vp8x.writeUInt16LE(16, 4);
  vp8x.writeUInt16LE(16, 6);
  chunks.push(riffChunk('VP8X', vp8x));
  if (options.withExif !== false) chunks.push(riffChunk('EXIF', Buffer.from(PLANTED_GPS)));
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function riffChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, 0, 'latin1');
  header.writeUInt32LE(data.length, 4);
  const padding = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  return Buffer.concat([header, data, padding]);
}

/** Hostile uploads a media surface must reject before they can be served. */
export const HOSTILE_MEDIA: readonly { key: string; bytes: Uint8Array }[] = [
  { key: 'svg', bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>') },
  { key: 'html', bytes: new TextEncoder().encode('<html><body>not an image</body></html>') },
  { key: 'windows-executable', bytes: Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]) },
  { key: 'elf-executable', bytes: Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]) },
  { key: 'pdf', bytes: new TextEncoder().encode('%PDF-1.7\n% synthetic') },
  { key: 'zip-archive', bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]) },
  { key: 'gif-polyglot', bytes: new TextEncoder().encode('GIF89a\u0000\u0000\u0000\u0000') },
];

/** Bytes that are exactly `size` long and start with a PNG signature. */
export function oversizePng(size: number): Buffer {
  const bytes = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  return bytes;
}

/** PNG header claiming a decompression-bomb-sized canvas. */
export function bombPng(width = 60_000, height = 60_000): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.alloc(16))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
