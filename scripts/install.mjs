import { copyFile, mkdir, readFile, cp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
const manifest = JSON.parse(await readFile('dist/manifest.json', 'utf8'));
if (manifest.id !== 'notes-workbench') throw new Error('Unexpected core manifest ID');
const destination = resolve('..', '.obsidian', 'plugins', manifest.id);
await mkdir(destination, { recursive: true });
for (const name of ['manifest.json', 'main.js', 'styles.css', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  await copyFile(`dist/${name}`, resolve(destination, name));
}
await rm(resolve(destination, 'licenses'), { recursive: true, force: true });
await cp('dist/licenses', resolve(destination, 'licenses'), { recursive: true });
console.log(`Installed ${manifest.id} ${manifest.version}. Settings preserved.`);
