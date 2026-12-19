import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** Compare actual outputs, including deletions and local edits, before deciding
 * to keep a directory. Never follow a symlink in an existing publication. */
export async function sameTree(source: string, destination: string, names?: string[], ignore: string[] = []): Promise<boolean> {
  const files = names ?? await fs.readdir(source);
  const existing = (await fs.readdir(destination)).filter(name => !ignore.includes(name));
  const expected = new Set(files);
  if (files.length !== existing.length || existing.some(name => !expected.has(name))) return false;
  for (const name of files) {
    const a = path.join(source, name), b = path.join(destination, name);
    const [left, right] = await Promise.all([fs.lstat(a), fs.lstat(b)]);
    if (left.isDirectory() && right.isDirectory()) {
      if (!await sameTree(a, b)) return false;
    } else {
      if (!left.isFile() || !right.isFile() || left.size !== right.size) return false;
      const [before, after] = await Promise.all([fs.readFile(a), fs.readFile(b)]);
      if (!before.equals(after)) return false;
    }
  }
  return true;
}
