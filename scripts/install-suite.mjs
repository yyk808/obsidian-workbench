import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { root, selectModules, checkManifest, installFiles } from './suite.mjs';

const vault = path.resolve(root, '..');
const args = process.argv.slice(2);
const migrate = args.includes('--migrate-legacy');
const modules = await selectModules(args.filter(a => a !== '--migrate-legacy'));
const pluginDir = path.join(vault, '.obsidian/plugins');
// Installation only replaces generated assets; settings and history stay user-owned.
for (const m of modules) {
  const source = path.join(root, 'dist/modules', m.id);
  await checkManifest(source, m.id);
  for (const file of ['main.js', 'styles.css']) await fs.access(path.join(source, file));
}
for (const m of modules) {
  const target = path.join(pluginDir, m.id);
  await fs.mkdir(target, { recursive: true });
  for (const name of await fs.readdir(path.join(root, 'dist/modules', m.id))) {
    if (!installFiles.has(name) && !(m.id === 'notes-images' && name === 'notes-hdr')) continue;
    const temp = path.join(target, name + '.installing');
    await fs.copyFile(path.join(root, 'dist/modules', m.id, name), temp);
    await fs.rename(temp, path.join(target, name));
  }
  console.log(`Installed ${m.id}; settings preserved.`);
}

if (migrate) {
  for (const m of modules) {
    const target = path.join(pluginDir, m.id);
    const legacy = path.join(pluginDir, m.legacyId);
    if (m.legacyId !== m.id && existsSync(legacy)) {
      for (const entry of await fs.readdir(legacy, { withFileTypes: true })) {
        if (['main.js','manifest.json','styles.css','LICENSE','LICENSE.md','LICENSE.txt'].includes(entry.name)) continue;
        if (!existsSync(path.join(target, entry.name))) await fs.cp(path.join(legacy, entry.name), path.join(target, entry.name), { recursive: true });
      }
    }
  }
  await migrateCommands();
}

async function migrateCommands() {
  const prefixes = modules.map(m => [m.legacyId + ':', m.id + ':']);
  function commands(value) {
    if (typeof value === 'string') {
      for (const [from, to] of prefixes) if (value.startsWith(from)) return to + value.slice(from.length);
      return value;
    }
    if (Array.isArray(value)) return value.map(commands);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [commands(k), commands(v)]));
    }
    return value;
  }
  for (const file of ['.obsidian/hotkeys.json', '.obsidian/plugins/notes-toolbar/data.json']) {
    const target = path.join(vault, file);
    if (!existsSync(target)) continue;
    const data = JSON.parse(await fs.readFile(target, 'utf8'));
    const migrated = commands(data);
    if (JSON.stringify(migrated) !== JSON.stringify(data)) {
      await fs.writeFile(target, JSON.stringify(migrated, null, 2) + '\n');
    }
  }
}
