import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const metadata = ['manifest.json', 'LICENSE', 'LICENSE.md', 'LICENSE.txt', 'NOTICE', 'ORIGIN.json', 'LOCAL_CHANGES.md'];
export const installFiles = new Set([...metadata, 'main.js', 'styles.css', 'SHARED_SETTINGS_LICENSE']);

export async function checkManifest(directory, id) {
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  if (manifest.id !== id) throw new Error(`Manifest mismatch for ${id} in ${directory}`);
}

export async function selectModules(requested = []) {
  const suite = JSON.parse(await readFile(path.join(root, 'suite.json'), 'utf8'));
  if (suite.schema !== 1 || !Array.isArray(suite.modules)) throw new Error('Invalid suite.json');
  const ids = new Set();
  for (const { id, legacyId, directory, entry } of suite.modules) {
    if (!/^notes-[a-z0-9-]+$/.test(id) || !/^[a-z0-9-]+$/.test(legacyId ?? '') ||
        !/^modules\/[\w-]+\/[\w-]+$/.test(directory) || !/^src\/(?:[\w-]+\/)*[\w-]+\.ts$/.test(entry)) {
      throw new Error(`Invalid module in suite.json: ${id}`);
    }
    if (ids.has(id)) throw new Error(`Duplicate module ID: ${id}`);
    ids.add(id);
  }
  for (const id of requested) if (!ids.has(id)) throw new Error(`Unknown module ID: ${id}`);
  return suite.modules.filter(m => !requested.length || requested.includes(m.id));
}

export async function checkSources(modules) {
  for (const { id, directory, entry } of modules) {
    await checkManifest(path.join(root, directory), id);
    await access(path.join(root, directory, entry));
  }
}
