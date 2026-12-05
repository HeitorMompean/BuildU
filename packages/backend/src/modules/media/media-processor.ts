import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';

/**
 * Pure, dependency-free image processing for private media.
 *
 * `sharp` and `jimp` are not available in this workspace and this round's
 * lease forbids adding a dependency, so the processor works on the container
 * bytes directly: it sniffs the real type, validates structure and CRCs,
 * bounds the decoded size to reject decompression bombs, and rewrites the
 * container without metadata (EXIF/GPS, XMP, comments). Round 8's worker adds
 * antivirus scanning and, if policy requires pixel re-encoding, a real
 * decoder; the entry point here is the seam it calls.
 */

export const MEDIA_STATES = ['quarantine', 'processing', 'ready', 'rejected'] as const;
export type MediaState = (typeof MEDIA_STATES)[number];

export const SUPPORTED_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type SupportedContentType = (typeof SUPPORTED_CONTENT_TYPES)[number];

/** Mirrors the `media_assets.byte_size` check in migration 0010. */
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
export const MAX_DIMENSION_PX = 12_000;
export const MAX_PIXELS = 40_000_000;

export type MediaProcessingErrorCode =
  | 'EMPTY_FILE'
  | 'OVERSIZE_FILE'
  | 'SPOOFED_CONTENT_TYPE'
  | 'UNSUPPORTED_CONTENT_TYPE'
  | 'NOT_AN_IMAGE'
  | 'MALFORMED_IMAGE'
  | 'TRUNCATED_IMAGE'
  | 'POLYGOT'
  | 'DECOMPRESSION_BOMB'
  | 'CHECKSUM_CRC';

export class MediaProcessingError extends Error {
  constructor(
    public readonly code: MediaProcessingErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MediaProcessingError';
  }
}

export interface ProcessImageInput {
  /** Content type the client declared at upload authorization. */
  readonly declaredContentType: string;
  readonly bytes: Uint8Array;
}

export interface ProcessedImage {
  readonly contentType: SupportedContentType;
  /** Container bytes with metadata removed. */
  readonly bytes: Uint8Array;
  readonly byteSize: number;
  readonly checksumSha256: string;
  readonly width: number;
  readonly height: number;
  /** Number of metadata segments/chunks removed; useful for audit telemetry. */
  readonly strippedChunks: number;
}

export function isSupportedContentType(value: string): value is SupportedContentType {
  return (SUPPORTED_CONTENT_TYPES as readonly string[]).includes(value);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function ascii(buffer: Buffer, start: number, length: number): string {
  return buffer.subarray(start, start + length).toString('latin1');
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function startsWith(buffer: Buffer, prefix: readonly number[]): boolean {
  if (buffer.length < prefix.length) return false;
  return prefix.every((value, index) => buffer[index] === value);
}

/**
 * Rejects content that must never reach the image parser: executables,
 * archives, documents, and markup (SVG/HTML/XML). Checked on raw bytes, not on
 * the client-provided content type.
 */
function rejectDangerousContent(buffer: Buffer): void {
  const prefixes: ReadonlyArray<{ label: string; bytes: readonly number[] }> = [
    { label: 'windows executable', bytes: [0x4d, 0x5a] },
    { label: 'elf executable', bytes: [0x7f, 0x45, 0x4c, 0x46] },
    { label: 'zip archive', bytes: [0x50, 0x4b, 0x03, 0x04] },
    { label: 'pdf document', bytes: [0x25, 0x50, 0x44, 0x46] },
    { label: 'gzip archive', bytes: [0x1f, 0x8b] },
  ];
  for (const prefix of prefixes) {
    if (startsWith(buffer, prefix.bytes)) {
      throw new MediaProcessingError('UNSUPPORTED_CONTENT_TYPE', `rejected ${prefix.label}`);
    }
  }

  const bomLength = startsWith(buffer, [0xef, 0xbb, 0xbf]) ? 3 : 0;
  const head = buffer.subarray(bomLength, bomLength + 1024).toString('latin1').trimStart();
  if (head.startsWith('<')) {
    throw new MediaProcessingError('UNSUPPORTED_CONTENT_TYPE', 'rejected markup document');
  }
  if (head.startsWith('#!') || head.toLowerCase().startsWith('<?php')) {
    throw new MediaProcessingError('UNSUPPORTED_CONTENT_TYPE', 'rejected script content');
  }
}

function sniffContentType(buffer: Buffer): SupportedContentType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= PNG_SIGNATURE.length && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return 'image/png';
  }
  if (buffer.length >= 12 && ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function assertDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'image dimensions are invalid');
  }
  if (width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX) {
    throw new MediaProcessingError('DECOMPRESSION_BOMB', 'image dimensions exceed the policy limit');
  }
  if (width * height > MAX_PIXELS) {
    throw new MediaProcessingError('DECOMPRESSION_BOMB', 'image pixel count exceeds the policy limit');
  }
}

/**
 * Validates and rewrites one image. Throws `MediaProcessingError` with a stable
 * code; the caller maps that to a rejected asset and records the code.
 */
export function processImage(input: ProcessImageInput): ProcessedImage {
  const bytes = input.bytes;
  if (bytes.byteLength === 0) {
    throw new MediaProcessingError('EMPTY_FILE', 'the uploaded object is empty');
  }
  if (bytes.byteLength > MAX_MEDIA_BYTES) {
    throw new MediaProcessingError('OVERSIZE_FILE', 'the uploaded object exceeds the size limit');
  }

  const buffer = toBuffer(bytes);
  rejectDangerousContent(buffer);

  const actual = sniffContentType(buffer);
  if (actual === null) {
    throw new MediaProcessingError('NOT_AN_IMAGE', 'the bytes are not a supported image');
  }
  if (!isSupportedContentType(input.declaredContentType) || actual !== input.declaredContentType) {
    throw new MediaProcessingError(
      'SPOOFED_CONTENT_TYPE',
      'the declared content type does not match the actual bytes',
    );
  }

  const result =
    actual === 'image/jpeg'
      ? processJpeg(buffer)
      : actual === 'image/png'
        ? processPng(buffer)
        : processWebp(buffer);

  const processed = result.bytes;
  return {
    contentType: actual,
    bytes: processed,
    byteSize: processed.byteLength,
    checksumSha256: sha256Hex(processed),
    width: result.width,
    height: result.height,
    strippedChunks: result.stripped,
  };
}

interface ContainerResult {
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
  readonly stripped: number;
}

// --- JPEG -----------------------------------------------------------------

function isStartOfFrame(marker: number): boolean {
  return (
    marker === 0xc0 ||
    marker === 0xc1 ||
    marker === 0xc2 ||
    marker === 0xc3 ||
    marker === 0xc5 ||
    marker === 0xc6 ||
    marker === 0xc7 ||
    marker === 0xc9 ||
    marker === 0xca ||
    marker === 0xcb ||
    marker === 0xcd ||
    marker === 0xce ||
    marker === 0xcf
  );
}

/** Metadata-bearing JPEG marker segments: APP1 (Exif/XMP), APP13 (IPTC), COM. */
function isJpegMetadataMarker(marker: number): boolean {
  return marker === 0xe1 || marker === 0xed || marker === 0xfe;
}

function findJpegEndOfImage(buffer: Buffer, from: number): number {
  for (let index = from; index + 1 < buffer.length; index += 1) {
    if (buffer[index] === 0xff) {
      const next = buffer[index + 1];
      if (next === 0xd9) return index;
      if (
        next !== undefined &&
        next !== 0x00 &&
        next !== 0xff &&
        !(next >= 0xd0 && next <= 0xd7)
      ) {
        // A marker inside entropy data that is not EOI/RST means the stream is
        // malformed rather than merely ending.
        throw new MediaProcessingError('MALFORMED_IMAGE', 'unexpected JPEG marker in scan data');
      }
    }
  }
  return -1;
}

function processJpeg(buffer: Buffer): ContainerResult {
  if (buffer.length < 4) {
    throw new MediaProcessingError('TRUNCATED_IMAGE', 'JPEG header is truncated');
  }

  const output: Buffer[] = [Buffer.from([0xff, 0xd8])];
  let offset = 2;
  let width = 0;
  let height = 0;
  let stripped = 0;
  let sawScan = false;
  let sawFrame = false;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'JPEG segment is not marker aligned');
    }
    let markerIndex = offset;
    let marker = buffer[offset + 1];
    while (marker === 0xff && markerIndex + 2 < buffer.length) {
      markerIndex += 1;
      marker = buffer[markerIndex + 1];
    }
    if (marker === undefined) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'JPEG marker is truncated');
    }

    if (marker === 0xd9) {
      output.push(buffer.subarray(markerIndex, markerIndex + 2));
      offset = markerIndex + 2;
      if (offset !== buffer.length) {
        throw new MediaProcessingError('POLYGOT', 'trailing bytes after the JPEG end marker');
      }
      break;
    }

    if (marker === 0xda) {
      const end = findJpegEndOfImage(buffer, markerIndex + 2);
      if (end < 0) {
        throw new MediaProcessingError('TRUNCATED_IMAGE', 'JPEG scan data has no end marker');
      }
      output.push(buffer.subarray(markerIndex, end + 2));
      offset = end + 2;
      sawScan = true;
      if (offset !== buffer.length) {
        throw new MediaProcessingError('POLYGOT', 'trailing bytes after the JPEG end marker');
      }
      break;
    }

    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      output.push(buffer.subarray(markerIndex, markerIndex + 2));
      offset = markerIndex + 2;
      continue;
    }

    if (markerIndex + 4 > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'JPEG segment length is truncated');
    }
    const segmentLength = buffer.readUInt16BE(markerIndex + 2);
    if (segmentLength < 2) {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'JPEG segment length is invalid');
    }
    const segmentEnd = markerIndex + 2 + segmentLength;
    if (segmentEnd > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'JPEG segment extends past the file');
    }

    if (isStartOfFrame(marker)) {
      if (segmentLength < 7) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'JPEG frame header is too short');
      }
      const frameHeight = buffer.readUInt16BE(markerIndex + 5);
      const frameWidth = buffer.readUInt16BE(markerIndex + 7);
      assertDimensions(frameWidth, frameHeight);
      width = frameWidth;
      height = frameHeight;
      sawFrame = true;
    }

    if (isJpegMetadataMarker(marker)) {
      stripped += 1;
    } else {
      output.push(buffer.subarray(markerIndex, segmentEnd));
    }
    offset = segmentEnd;
  }

  if (!sawScan || !sawFrame) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'JPEG has no frame or scan');
  }

  const processed = Buffer.concat(output);
  return { bytes: processed, width, height, stripped };
}

// --- PNG ------------------------------------------------------------------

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

/**
 * Chunks kept in a processed PNG: structure, pixel data and colour rendering.
 * Every textual, EXIF, timestamp and unknown chunk is removed.
 */
const PNG_KEEP = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
  'sBIT',
  'pHYs',
  'bKGD',
  'hIST',
]);

const PNG_CHANNELS: Readonly<Record<number, number>> = {
  0: 1,
  2: 3,
  3: 1,
  4: 2,
  6: 4,
};

function processPng(buffer: Buffer): ContainerResult {
  let offset = PNG_SIGNATURE.length;
  const chunks: Array<{ type: string; start: number; end: number }> = [];
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colourType = 0;
  let interlace = 0;
  let idat: Buffer[] = [];
  let stripped = 0;

  while (offset < buffer.length) {
    if (offset + 12 > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'PNG chunk header is truncated');
    }
    const length = buffer.readUInt32BE(offset);
    if (length > 0x7fffffff) {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG chunk length is invalid');
    }
    const type = ascii(buffer, offset + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type)) {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG chunk type is invalid');
    }
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (chunkEnd > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'PNG chunk extends past the file');
    }
    const expectedCrc = buffer.readUInt32BE(dataEnd);
    if (crc32(buffer.subarray(offset + 4, dataEnd)) !== expectedCrc) {
      throw new MediaProcessingError('CHECKSUM_CRC', 'PNG chunk checksum does not match');
    }
    if (chunks.length === 0 && type !== 'IHDR') {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG must start with IHDR');
    }
    if (type === 'IHDR') {
      if (length !== 13) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG IHDR has an invalid length');
      }
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer[dataStart + 8] ?? 0;
      colourType = buffer[dataStart + 9] ?? 0;
      interlace = buffer[dataStart + 12] ?? 0;
      assertDimensions(width, height);
      if (![1, 2, 4, 8, 16].includes(bitDepth) || PNG_CHANNELS[colourType] === undefined) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG bit depth or colour type is invalid');
      }
      if (interlace !== 0 && interlace !== 1) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG interlace method is invalid');
      }
    }
    if (type === 'IDAT') {
      idat.push(buffer.subarray(dataStart, dataEnd));
    }
    if (type === 'IEND' && length !== 0) {
      throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG IEND must be empty');
    }
    if (PNG_KEEP.has(type)) {
      chunks.push({ type, start: offset, end: chunkEnd });
    } else {
      stripped += 1;
    }
    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  if (chunks.length === 0) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG has no chunks');
  }
  if (offset !== buffer.length) {
    throw new MediaProcessingError('POLYGOT', 'trailing bytes after the PNG end chunk');
  }
  const last = chunks[chunks.length - 1];
  if (last === undefined || last.type !== 'IEND') {
    throw new MediaProcessingError('TRUNCATED_IMAGE', 'PNG has no end chunk');
  }
  if (idat.length === 0) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG has no pixel data');
  }

  assertPngImageData(Buffer.concat(idat), {
    width,
    height,
    bitDepth,
    colourType,
    interlace,
  });

  const parts: Buffer[] = [PNG_SIGNATURE];
  for (const chunk of chunks) parts.push(buffer.subarray(chunk.start, chunk.end));
  return { bytes: Buffer.concat(parts), width, height, stripped };
}

/**
 * Inflates the pixel stream with a hard output cap. A small compressed file
 * that expands beyond the pixel budget is a decompression bomb, not an image.
 */
function assertPngImageData(
  compressed: Buffer,
  header: {
    width: number;
    height: number;
    bitDepth: number;
    colourType: number;
    interlace: number;
  },
): void {
  const channels = PNG_CHANNELS[header.colourType] ?? 1;
  const rowBytes = 1 + Math.ceil((header.width * channels * header.bitDepth) / 8);
  const expected = header.interlace === 0 ? rowBytes * header.height : MAX_PIXELS * 4;
  const limit = Math.min(MAX_PIXELS * 5, Math.max(expected, rowBytes));

  try {
    inflateSync(compressed, { maxOutputLength: limit });
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'ERR_BUFFER_TOO_LARGE' || code === 'ERR_OUT_OF_RANGE') {
      throw new MediaProcessingError(
        'DECOMPRESSION_BOMB',
        'PNG pixel data expands beyond the policy limit',
      );
    }
    throw new MediaProcessingError('MALFORMED_IMAGE', 'PNG pixel data is not a valid stream');
  }
}

// --- WebP -----------------------------------------------------------------

const WEBP_METADATA_CHUNKS = new Set(['EXIF', 'XMP ']);

function readUInt24Le(buffer: Buffer, offset: number): number {
  return (buffer[offset] ?? 0) | ((buffer[offset + 1] ?? 0) << 8) | ((buffer[offset + 2] ?? 0) << 16);
}

function processWebp(buffer: Buffer): ContainerResult {
  const declaredSize = buffer.readUInt32LE(4);
  const containerSize = declaredSize + 8;
  if (containerSize > buffer.length) {
    throw new MediaProcessingError('TRUNCATED_IMAGE', 'WebP container is truncated');
  }
  if (containerSize < buffer.length) {
    throw new MediaProcessingError('POLYGOT', 'trailing bytes after the WebP container');
  }

  const chunks: Array<{ type: string; start: number; end: number }> = [];
  let offset = 12;
  let width = 0;
  let height = 0;
  let sawImageData = false;
  let sawExtendedHeader = false;
  let stripped = 0;

  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'WebP chunk header is truncated');
    }
    const type = ascii(buffer, offset, 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    const paddedEnd = dataEnd + (size % 2);
    if (paddedEnd > buffer.length) {
      throw new MediaProcessingError('TRUNCATED_IMAGE', 'WebP chunk extends past the file');
    }

    if (type === 'VP8X') {
      if (size < 10) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'WebP extended header is too short');
      }
      width = readUInt24Le(buffer, dataStart + 4) + 1;
      height = readUInt24Le(buffer, dataStart + 7) + 1;
      assertDimensions(width, height);
      sawExtendedHeader = true;
    } else if (type === 'VP8 ') {
      if (size < 10 || buffer[dataStart + 3] !== 0x9d || buffer[dataStart + 4] !== 0x01 || buffer[dataStart + 5] !== 0x2a) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'WebP lossy frame header is invalid');
      }
      const frameWidth = buffer.readUInt16LE(dataStart + 6) & 0x3fff;
      const frameHeight = buffer.readUInt16LE(dataStart + 8) & 0x3fff;
      assertDimensions(frameWidth, frameHeight);
      if (!sawExtendedHeader) {
        width = frameWidth;
        height = frameHeight;
      }
      sawImageData = true;
    } else if (type === 'VP8L') {
      if (size < 5 || buffer[dataStart] !== 0x2f) {
        throw new MediaProcessingError('MALFORMED_IMAGE', 'WebP lossless frame header is invalid');
      }
      const b1 = buffer[dataStart + 1] ?? 0;
      const b2 = buffer[dataStart + 2] ?? 0;
      const b3 = buffer[dataStart + 3] ?? 0;
      const b4 = buffer[dataStart + 4] ?? 0;
      const losslessWidth = 1 + (((b2 & 0x3f) << 8) | b1);
      const losslessHeight = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      assertDimensions(losslessWidth, losslessHeight);
      if (!sawExtendedHeader) {
        width = losslessWidth;
        height = losslessHeight;
      }
      sawImageData = true;
    } else if (type === 'ANMF') {
      sawImageData = true;
    }

    if (WEBP_METADATA_CHUNKS.has(type)) {
      stripped += 1;
    } else {
      chunks.push({ type, start: offset, end: paddedEnd });
    }
    offset = paddedEnd;
  }

  if (!sawImageData) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'WebP has no image data');
  }
  if (width === 0 || height === 0) {
    throw new MediaProcessingError('MALFORMED_IMAGE', 'WebP dimensions are missing');
  }
  if (offset !== buffer.length) {
    throw new MediaProcessingError('POLYGOT', 'trailing bytes after the WebP container');
  }

  const parts: Buffer[] = [];
  for (const chunk of chunks) parts.push(buffer.subarray(chunk.start, chunk.end));
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');
  return { bytes: Buffer.concat([header, body]), width, height, stripped };
}
