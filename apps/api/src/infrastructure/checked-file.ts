import { createReadStream, fstatSync, type Stats } from 'node:fs';

/**
 * Reads a file the caller has already checked, through one open handle, so what is read is the
 * file that was checked (CodeQL `js/file-system-race`).
 *
 * A check by path and a read by path are two lookups, and between them the name can come to
 * mean something else: a symbolic link to a file outside the checkout, or a file grown past
 * the limit. Here the check is repeated on the descriptor that does the reading:
 *
 * - it must still be a regular file, the same one (`dev` and `ino`) the caller's `lstat` saw;
 * - it is read up to `maxBytes`, and one byte more means it is refused, whatever its size was
 *   when it was checked.
 *
 * The stream, not `open`, is what reads: a read-only stream has no creation flags for a
 * temporary-file query to mistake for a write, and it still opens one descriptor for both the
 * check and the read.
 *
 * @returns the bytes, or `null` when the file is no longer the one that was checked, or is over
 *   the limit
 */
export async function readCheckedFile(
  file: string,
  checked: Pick<Stats, 'dev' | 'ino'>,
  maxBytes: number,
): Promise<Buffer | null> {
  const stream = createReadStream(file, { flags: 'r', highWaterMark: maxBytes + 1 });

  const sameFile = new Promise<boolean>((resolve) => {
    stream.once('open', (descriptor) => {
      try {
        const now = fstatSync(descriptor);
        resolve(now.isFile() && now.dev === checked.dev && now.ino === checked.ino);
      } catch {
        resolve(false);
      }
    });
    stream.once('error', () => resolve(false));
  });

  const bytes = new Promise<Buffer | null>((resolve) => {
    const chunks: Buffer[] = [];
    let read = 0;
    stream.on('data', (chunk: Buffer | string) => {
      const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      read += part.length;
      if (read > maxBytes) {
        stream.destroy();
        resolve(null);
        return;
      }
      chunks.push(part);
    });
    stream.on('end', () => resolve(read > maxBytes ? null : Buffer.concat(chunks)));
    stream.on('error', () => resolve(null));
  });

  const [unchanged, buffer] = await Promise.all([sameFile, bytes]);
  return unchanged ? buffer : null;
}
