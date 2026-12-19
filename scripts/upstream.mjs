// Read-only. The recorded hashes describe pristine upstream files before local changes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { root, selectModules } from './suite.mjs';

const args = process.argv.slice(2);
const online = args.includes('--online');
const modules = await selectModules(args.filter(arg => arg !== '--online'));
for (const { id, directory } of modules) {
  const dir = join(root, directory);
  if (id === 'notes-actions') continue;
  const { repository, tag, files } = JSON.parse(await readFile(join(dir, 'ORIGIN.json'), 'utf8'));
  const source = (await readdir(join(dir, 'src'), { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile()).map(file => join(file.parentPath, file.name).slice(dir.length + 1));
  let modified = 0, added = 0;
  for (const file of source) {
    if (!Object.hasOwn(files, file)) { added++; continue; }
    const bytes = await readFile(join(dir, file));
    if (createHash('sha256').update(bytes).digest('hex') !== files[file]) modified++;
  }
  const removed = Object.keys(files).filter(name => name.startsWith('src/') && !source.includes(name)).length;
  const repo = new URL(repository).pathname.slice(1);
  const latest = online ? execFileSync('gh', ['api', 'repos/' + repo + '/releases/latest', '--jq', '.tag_name'],
    { encoding: 'utf8' }).trim() : undefined;
  console.log(`${id}  ${repo}@${tag}${latest && tag !== latest ? ' → ' + latest : ''}  共 ${source.length}，改 ${modified}，增 ${added}，缺 ${removed}`);
}
