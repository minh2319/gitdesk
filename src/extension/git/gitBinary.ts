import type { DiffDocument } from '../../shared/protocol';

/** An image larger than this is only described: it would have to travel to the view as text */
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

const startsWith = (buf: Buffer, bytes: number[], at = 0) => bytes.every((b, i) => buf[at + i] === b);
const ascii = (buf: Buffer, from: number, to: number) => buf.toString('latin1', from, to);

/** The type of an image, from its first bytes: a name can say anything */
export function imageType(buf: Buffer): string | null {
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return 'image/png';
  }
  if (startsWith(buf, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (/^GIF8[79]a/.test(ascii(buf, 0, 6))) {
    return 'image/gif';
  }
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (ascii(buf, 4, 8) === 'ftyp' && /^(avif|avis)$/.test(ascii(buf, 8, 12))) {
    return 'image/avif';
  }
  if (ascii(buf, 0, 2) === 'BM' && buf.length > 26 && buf.readUInt32LE(2) === buf.length) {
    return 'image/bmp';
  }
  if (startsWith(buf, [0, 0, 1, 0]) && buf.length > 22 && buf.readUInt16LE(4) > 0) {
    return 'image/x-icon';
  }
  return null;
}

function imageUri(buf: Buffer): string | undefined {
  const type = buf.length <= MAX_IMAGE_BYTES ? imageType(buf) : null;
  return type ? `data:${type};base64,${buf.toString('base64')}` : undefined;
}

/** The diff of a file that is not text: its sizes and, for an image, both pictures */
export function binaryDiff(
  path: string,
  origPath: string | undefined,
  left: Buffer,
  right: Buffer,
): DiffDocument {
  const leftImage = imageUri(left);
  const rightImage = imageUri(right);
  // One side can be missing, but not something the view would have to leave out without a word
  const isImage =
    (leftImage !== undefined || left.length === 0) &&
    (rightImage !== undefined || right.length === 0) &&
    (leftImage !== undefined || rightImage !== undefined);
  return {
    path,
    origPath,
    kind: 'binary',
    leftContent: '',
    rightContent: '',
    leftSize: left.length,
    rightSize: right.length,
    ...(isImage ? { leftImage, rightImage } : {}),
    hunks: [],
    wordDiffSkipped: true,
    lineEnding: '\n',
    editable: false,
  };
}
