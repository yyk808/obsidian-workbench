// Optional page extensions stay in the private vault. A standalone build uses
// the native HTML slot and browser controls without bundling those extensions.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { root } from './suite.mjs';

const directory = join(root, 'src/pages/assets');
const mirror = join(root, '../.blog/workbench/pages/assets');
const manifest = JSON.parse(await readFile(join(directory, 'sources.json'), 'utf8'));
const defaults = {
  'base.css': 'body { margin: 0; font: inherit; color: inherit; }\n',
  'controls.html': '<!--__PAGE_CONTENT__-->',
  'calendar.js.txt': '// Use native date inputs.\n'
};
async function optional(file) {
  try { return await readFile(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const privateBuild = !!(await optional(join(root, '../.blog/package.json')));
for (const [name, fallback] of Object.entries(defaults)) {
  const file = join(directory, name);
  const current = await optional(file);
  if (!privateBuild) {
    if (!current) await writeFile(file, fallback, { flag: 'wx' });
    continue;
  }
  const source = await readFile(join(mirror, name));
  const expected = manifest.find(entry => entry.file === name).sha256;
  if (createHash('sha256').update(source).digest('hex') !== expected) throw new Error('Unexpected page asset: ' + name);
  if (current?.equals(source)) continue;
  if (current && !current.equals(Buffer.from(fallback))) throw new Error('Preserving edited page asset: ' + name);
  await writeFile(file, source, { flag: current ? 'w' : 'wx' });
}
