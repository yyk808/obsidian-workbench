import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Git pathspecs for the local Hugo copy. Only check:blog also compares plugin sources.
export const siteInputs = ['themes', 'src', 'hugo.toml', 'wrangler.jsonc', 'content/cv.md'];

export const hash = value => createHash('sha256').update(value).digest('hex');

export function fingerprint(paths) {
  const digest = createHash('sha256');
  function visit(file) {
    const stat = lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error(`构建目录包含符号链接：${file}`);
    if (stat.isDirectory()) {
      for (const name of readdirSync(file).sort()) visit(file + '/' + name);
    } else {
      digest.update(JSON.stringify([file, hash(readFileSync(file))]));
    }
  }
  for (const file of paths) visit(file);
  return digest.digest('hex');
}

// Store only digests, outside the site and its Git repository.
export function receipt(name) {
  const cache = resolve('../../.workbench/.cache');
  const file = resolve(cache, name + '-' + hash(process.cwd()));
  return {
    read: () => readFile(file, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; }),
    clear: () => rm(file, { force: true }),
    async save(value) {
      await mkdir(cache, { recursive: true });
      const temp = file + '.' + randomUUID();
      try {
        await writeFile(temp, value, { flag: 'wx', mode: 0o600 });
        await rename(temp, file);
      } finally { await rm(temp, { force: true }); }
    }
  };
}
