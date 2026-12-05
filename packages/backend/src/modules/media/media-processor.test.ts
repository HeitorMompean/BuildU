import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import {
  MediaProcessingError,
  processImage,
  sha256Hex,
  type MediaProcessingErrorCode,
} from './media-processor.js';

// --- fixture builders -----------------------------------------------------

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
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function pngHeader(width: number, height: number): Buffer {
  const data = Buffer.alloc(13);
  data.writeUInt32BE(width, 0);
  data.writeUInt32BE(height, 4);
  data[8] = 8; // bit depth
  data[9] = 2; // truecolour
  data[10] = 0;
  data[11] = 0;
  data[12] = 0;
  return pngChunk('IHDR', data);
}

function pngRawPixels(width: number, height: number): Buffer {
  const row = Buffer.alloc(1 + width * 3);
  const rows: Buffer[] = [];
  for (let index = 0; index < height; index += 1) {
    row[0] = 0;
    row.fill(index % 255, 1);
    rows.push(Buffer.from(row));
  }
  return Buffer.concat(rows);
}

function buildPng(options: {
  width?: number;
  height?: number;
  metadata?: boolean;
  corruptCrc?: boolean;
  idatOverride?: Buffer;
  trailing?: boolean;
} = {}): Buffer {
  const width = options.width ?? 4;
  const height = options.height ?? 3;
  const chunks = [pngHeader(width, height)];
  if (options.metadata === true) {
    chunks.push(pngChunk('tEXt', Buffer.from('Comment\0GPS 51.5074,-0.1278', 'latin1')));
    chunks.push(pngChunk('eXIf', Buffer.from('Exif\0\0GPSLatitude', 'latin1')));
    chunks.push(pngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0<GPS>', 'latin1')));
    chunks.push(pngChunk('tIME', Buffer.from([0x07, 0xe8, 1, 1, 0, 0, 0])));
  }
  chunks.push(
    pngChunk(
      'IDAT',
      options.idatOverride ?? deflateSync(pngRawPixels(width, height)),
    ),
  );
  chunks.push(pngChunk('IEND', Buffer.alloc(0)));
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  let file = Buffer.concat([signature, ...chunks]);
  if (options.corruptCrc === true) {
    file = Buffer.from(file);
    // Corrupt the last byte of the IHDR CRC (byte 8 + 8 + 13 + 3).
    file[8 + 8 + 13 + 3] = (file[8 + 8 + 13 + 3] ?? 0) ^ 0xff;
  }
  if (options.trailing === true) file = Buffer.concat([file, Buffer.from('PK\x03\x04')]);
  return file;
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
}

function buildJpeg(options: { metadata?: boolean; width?: number; height?: number } = {}): Buffer {
  const width = options.width ?? 3;
  const height = options.height ?? 2;
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  parts.push(
    jpegSegment(
      0xe0,
      Buffer.from([0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ),
  );
  if (options.metadata !== false) {
    parts.push(
      jpegSegment(0xe1, Buffer.from('Exif\0\0GPSLatitude 51.5074 N GPSLongitude', 'latin1')),
    );
    parts.push(jpegSegment(0xed, Buffer.from('Photoshop 3.0 GPS metadata', 'latin1')));
    parts.push(jpegSegment(0xfe, Buffer.from('secret comment with GPS', 'latin1')));
  }
  const frame = Buffer.alloc(8);
  frame[0] = 8;
  frame.writeUInt16BE(height, 1);
  frame.writeUInt16BE(width, 3);
  frame[5] = 1;
  frame[6] = 0x11;
  frame[7] = 0;
  parts.push(jpegSegment(0xc0, frame));
  parts.push(jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])));
  parts.push(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]));
  parts.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

function webpChunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, 0, 'latin1');
  header.writeUInt32LE(data.length, 4);
  const padded = data.length % 2 === 1 ? Buffer.concat([data, Buffer.from([0])]) : data;
  return Buffer.concat([header, padded]);
}

function buildWebp(options: {
  width?: number;
  height?: number;
  metadata?: boolean;
  lossless?: boolean;
} = {}): Buffer {
  const width = options.width ?? 100;
  const height = options.height ?? 50;
  const chunks: Buffer[] = [];
  if (options.metadata !== false) {
    chunks.push(webpChunk('EXIF', Buffer.from('Exif\0\0GPS 51.5074,-0.1278', 'latin1')));
    chunks.push(webpChunk('XMP ', Buffer.from('<x:xmpmeta>GPS</x:xmpmeta>', 'latin1')));
  }
  if (options.lossless === true) {
    const bits = Buffer.alloc(5);
    bits[0] = 0x2f;
    const w = width - 1;
    const h = height - 1;
    bits[1] = w & 0xff;
    bits[2] = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
    bits[3] = (h >> 2) & 0xff;
    bits[4] = (h >> 10) & 0x0f;
    chunks.push(webpChunk('VP8L', bits));
  } else {
    const extended = Buffer.alloc(10);
    extended.writeUIntLE(width - 1, 4, 3);
    extended.writeUIntLE(height - 1, 7, 3);
    chunks.push(webpChunk('VP8X', extended));
    const frame = Buffer.alloc(10);
    frame[3] = 0x9d;
    frame[4] = 0x01;
    frame[5] = 0x2a;
    frame.writeUInt16LE(width, 6);
    frame.writeUInt16LE(height, 8);
    chunks.push(webpChunk('VP8 ', frame));
  }
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return Buffer.concat([header, body]);
}

function expectCode(run: () => unknown, code: MediaProcessingErrorCode): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(MediaProcessingError);
    expect((error as MediaProcessingError).code).toBe(code);
    return;
  }
  throw new Error(`expected media processing to fail with ${code}`);
}

// --- tests ----------------------------------------------------------------

describe('processImage', () => {
  it('strips EXIF, XMP, comments and text chunks from a JPEG', () => {
    const input = buildJpeg();
    const result = processImage({ declaredContentType: 'image/jpeg', bytes: input });

    const output = Buffer.from(result.bytes);
    expect(output.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(output.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(output.toString('latin1')).not.toContain('Exif');
    expect(output.toString('latin1')).not.toContain('GPS');
    expect(output.toString('latin1')).not.toContain('secret comment');
    // The frame header survives.
    expect(output.includes(Buffer.from([0xff, 0xc0]))).toBe(true);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.strippedChunks).toBe(3);
    expect(result.byteSize).toBe(output.length);
    expect(result.checksumSha256).toBe(sha256Hex(result.bytes));
  });

  it('strips metadata chunks from a PNG and keeps CRCs valid', () => {
    const result = processImage({
      declaredContentType: 'image/png',
      bytes: buildPng({ metadata: true }),
    });

    const output = Buffer.from(result.bytes);
    const text = output.toString('latin1');
    expect(text).not.toContain('GPS');
    expect(text).not.toContain('eXIf');
    expect(text).not.toContain('tEXt');
    expect(text).not.toContain('iTXt');
    expect(output.includes(Buffer.from('IEND'))).toBe(true);
    expect(result.width).toBe(4);
    expect(result.height).toBe(3);
    expect(result.strippedChunks).toBe(4);
  });

  it('strips EXIF and XMP chunks from WebP and fixes the RIFF size', () => {
    const result = processImage({
      declaredContentType: 'image/webp',
      bytes: buildWebp({ metadata: true }),
    });
    const output = Buffer.from(result.bytes);
    const text = output.toString('latin1');
    expect(text).not.toContain('GPS');
    expect(output.readUInt32LE(4) + 8).toBe(output.length);
    expect(output.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(output.subarray(8, 12).toString('latin1')).toBe('WEBP');
    expect(result.width).toBe(100);
    expect(result.height).toBe(50);
    expect(result.strippedChunks).toBe(2);
  });

  it('accepts a lossless WebP and reads its dimensions', () => {
    const result = processImage({
      declaredContentType: 'image/webp',
      bytes: buildWebp({ width: 33, height: 17, lossless: true }),
    });
    expect(result.width).toBe(33);
    expect(result.height).toBe(17);
  });

  it('is deterministic and produces a stable checksum', () => {
    const input = buildPng({ metadata: true });
    const first = processImage({ declaredContentType: 'image/png', bytes: input });
    const second = processImage({ declaredContentType: 'image/png', bytes: input });
    expect(first.checksumSha256).toBe(second.checksumSha256);
    expect(Buffer.from(first.bytes).equals(Buffer.from(second.bytes))).toBe(true);
    expect(first.checksumSha256).toBe(
      createHash('sha256').update(first.bytes).digest('hex'),
    );
  });

  it('rejects an empty upload', () => {
    expectCode(
      () => processImage({ declaredContentType: 'image/png', bytes: Buffer.alloc(0) }),
      'EMPTY_FILE',
    );
  });

  it('rejects a declared type that does not match the bytes', () => {
    expectCode(
      () => processImage({ declaredContentType: 'image/png', bytes: buildJpeg() }),
      'SPOOFED_CONTENT_TYPE',
    );
  });

  it('rejects an unsupported declared type even when the bytes are an image', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/gif',
          bytes: Buffer.from('GIF89a'),
        }),
      'NOT_AN_IMAGE',
    );
  });

  it('rejects SVG and other markup', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: Buffer.from('\uFEFF  <svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        }),
      'UNSUPPORTED_CONTENT_TYPE',
    );
  });

  it('rejects executables, archives and documents', () => {
    for (const bytes of [
      Buffer.from('MZ\x90\x00'),
      Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2]),
      Buffer.from('PK\x03\x04'),
      Buffer.from('%PDF-1.7'),
      Buffer.from('#!/bin/sh'),
    ]) {
      expectCode(
        () => processImage({ declaredContentType: 'image/png', bytes }),
        'UNSUPPORTED_CONTENT_TYPE',
      );
    }
  });

  it('rejects a JPEG polyglot with trailing data', () => {
    const polyglot = Buffer.concat([buildJpeg(), Buffer.from('PK\x03\x04')]);
    expectCode(
      () => processImage({ declaredContentType: 'image/jpeg', bytes: polyglot }),
      'POLYGOT',
    );
  });

  it('rejects a PNG polyglot with trailing data', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: buildPng({ trailing: true }),
        }),
      'POLYGOT',
    );
  });

  it('rejects a truncated JPEG', () => {
    const jpeg = buildJpeg();
    expectCode(
      () => processImage({ declaredContentType: 'image/jpeg', bytes: jpeg.subarray(0, 6) }),
      'TRUNCATED_IMAGE',
    );
  });

  it('rejects a truncated PNG', () => {
    const png = buildPng();
    expectCode(
      () => processImage({ declaredContentType: 'image/png', bytes: png.subarray(0, 20) }),
      'TRUNCATED_IMAGE',
    );
  });

  it('rejects a PNG chunk whose CRC does not match', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: buildPng({ corruptCrc: true }),
        }),
      'CHECKSUM_CRC',
    );
  });

  it('rejects dimensions above the policy limit', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: buildPng({ width: 12_001, height: 10 }),
        }),
      'DECOMPRESSION_BOMB',
    );
  });

  it('rejects a pixel count above the policy limit', () => {
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: buildPng({
            width: 10_000,
            height: 5_000,
            idatOverride: deflateSync(Buffer.alloc(16)),
          }),
        }),
      'DECOMPRESSION_BOMB',
    );
  });

  it('rejects a small PNG whose pixel stream expands past the budget', () => {
    const bomb = deflateSync(Buffer.alloc(2_000_000));
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/png',
          bytes: buildPng({ width: 10, height: 10, idatOverride: bomb }),
        }),
      'DECOMPRESSION_BOMB',
    );
  });

  it('rejects a WebP without image data', () => {
    const body = webpChunk('EXIF', Buffer.from('Exif\0\0GPS', 'latin1'));
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'latin1');
    header.writeUInt32LE(body.length + 4, 4);
    header.write('WEBP', 8, 'latin1');
    expectCode(
      () =>
        processImage({
          declaredContentType: 'image/webp',
          bytes: Buffer.concat([header, body]),
        }),
      'MALFORMED_IMAGE',
    );
  });
});
