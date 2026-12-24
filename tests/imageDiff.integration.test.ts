import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { binaryDiff, imageType } from '../src/extension/git/gitBinary';
import type { DiffDocument } from '../src/shared/protocol';
import { TestRepo } from './helpers/testRepo';

/** A valid PNG of one colour */
function png(size: number, colour: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, crc] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: size }, () => Buffer.from(colour))]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const RED = png(4, [255, 0, 0]);
const BLUE = png(6, [0, 0, 255]);
const uri = (buf: Buffer) => `data:image/png;base64,${buf.toString('base64')}`;

describe('image diffs', () => {
  let repo: TestRepo;
  let first: string;
  let second: string;

  beforeEach(async () => {
    repo = await TestRepo.create();
    await repo.write('logo.png', RED);
    first = repo.commitAll('first');
    await repo.write('logo.png', BLUE);
    second = repo.commitAll('second');
  });
  afterEach(() => TestRepo.cleanup());

  it('shows both images of a commit, and one side for a new or deleted image', async () => {
    const load = (hash: string, parentHash?: string) =>
      repo.call<DiffDocument>({
        type: 'loadCommitFileDiff',
        hash,
        parentHash,
        path: 'logo.png',
        whitespaceMode: 'none',
      });
    expect(await load(second, first)).toMatchObject({
      kind: 'binary',
      leftImage: uri(RED),
      rightImage: uri(BLUE),
      leftSize: RED.length,
    });
    const added = await load(first);
    expect(added.leftImage).toBeUndefined();
    expect(added.rightImage).toBe(uri(RED));
    repo.git('rm', '-q', 'logo.png');
    const deleted = await load(repo.commitAll('gone'), second);
    expect(deleted.leftImage).toBe(uri(BLUE));
    expect(deleted.rightImage).toBeUndefined();
  });

  it('shows them for local changes, stashes and recovery points too', async () => {
    await repo.write('logo.png', RED);
    const images = { leftImage: uri(BLUE), rightImage: uri(RED) };
    const local = { type: 'loadFileDiff', path: 'logo.png', whitespaceMode: 'none' } as const;
    expect(await repo.call(local)).toMatchObject(images);
    const id = await repo.snapshotIdOf({ type: 'discardFile', path: 'logo.png', isUntracked: false });
    expect(
      await repo.call({ type: 'loadSnapshotFileDiff', id, path: 'logo.png', whitespaceMode: 'none' }),
    ).toMatchObject({ leftImage: uri(RED), rightImage: uri(BLUE) });
    await repo.write('logo.png', RED);
    repo.git('stash');
    expect(
      await repo.call({
        type: 'loadStashFileDiff',
        stashRef: 'stash@{0}',
        path: 'logo.png',
        whitespaceMode: 'none',
      }),
    ).toMatchObject(images);
  });

  it('goes by the content, not the name', () => {
    expect(imageType(Buffer.from('<html>\0'))).toBeNull();
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageType(Buffer.from('GIF89a\0'))).toBe('image/gif');
    expect(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(imageType(Buffer.from('BM and other text'))).toBeNull();
    expect(imageType(Buffer.alloc(0))).toBeNull();
  });

  it('only describes a pair of which one is no image or too large', () => {
    const zip = Buffer.from('PK\x03\x04\0\0');
    const huge = Buffer.concat([RED, Buffer.alloc(9 * 1024 * 1024)]);
    for (const right of [zip, huge]) {
      const doc = binaryDiff('a.png', undefined, RED, right);
      expect(doc.leftImage).toBeUndefined();
      expect(doc.rightImage).toBeUndefined();
      expect(doc.rightSize).toBe(right.length);
    }
  });
});
