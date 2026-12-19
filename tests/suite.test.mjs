import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkSources, root, selectModules } from '../scripts/suite.mjs';

test('suite IDs match plugin manifests and targeted builds reject unknown IDs', async () => {
  await checkSources(await selectModules());
  assert.deepEqual((await selectModules(['notes-sync'])).map(m => m.id), ['notes-sync']);
  await assert.rejects(selectModules(['notes-sync', 'unknown']), /Unknown module ID/);
});

test('compiled JavaScript does not shadow TypeScript sources', async () => {
  const dirs = ['src', 'shared', ...(await selectModules()).map(m => join(m.directory, 'src'))];
  for (const dir of dirs) {
    const files = new Set(await readdir(join(root, dir), { recursive: true }));
    const collisions = [...files].filter(name => name.endsWith('.js') && files.has(name.slice(0, -3) + '.ts'));
    assert.deepEqual(collisions, [], dir);
  }
});

test('suite installation preflights all manifests and only writes plugin assets', async t => {
  const vault = await mkdtemp(join(tmpdir(), 'suite-test-'));
  t.after(() => rm(vault, { recursive: true, force: true }));
  const cwd = join(vault, '.workbench');
  await mkdir(join(cwd, 'scripts'), { recursive: true });
  for (const name of ['suite.json', 'scripts/suite.mjs', 'scripts/install-suite.mjs']) {
    await copyFile(join(root, name), join(cwd, name));
  }
  const ids = ['notes-input', 'notes-actions'];
  const install = (...args) => execFileSync(process.execPath, ['scripts/install-suite.mjs', ...ids, ...args], { cwd, stdio: 'pipe' });
  const target = join(vault, '.obsidian/plugins', ids[0]);
  await mkdir(target, { recursive: true });
  const hotkeys = join(vault, '.obsidian/hotkeys.json');
  const legacy = '{"easy-typing-obsidian:cmd":[]}';
  await writeFile(hotkeys, legacy);
  await writeFile(join(target, 'data.json'), 'keep');
  for (const id of ids) {
    const out = join(cwd, 'dist/modules', id);
    await mkdir(out, { recursive: true });
    await writeFile(join(out, 'manifest.json'), JSON.stringify({ id: ids[0] }));
    for (const name of ['main.js', 'styles.css', 'data.json', 'extra.txt']) await writeFile(join(out, name), 'built');
  }
  assert.throws(install, /Manifest mismatch/);
  assert.deepEqual(await readdir(target), ['data.json']);
  await writeFile(join(cwd, 'dist/modules/notes-actions/manifest.json'), JSON.stringify({ id: ids[1] }));
  install();
  assert.deepEqual((await readdir(target)).sort(), ['data.json', 'main.js', 'manifest.json', 'styles.css']);
  assert.equal(await readFile(join(target, 'data.json'), 'utf8'), 'keep');
  assert.equal(await readFile(hotkeys, 'utf8'), legacy);
  install('--migrate-legacy');
  assert.deepEqual(JSON.parse(await readFile(hotkeys, 'utf8')), { 'notes-input:cmd': [] });
});

test('each plugin has reproducible dependencies and a matching compiler for imported code', async () => {
  for (const { directory, id } of await selectModules()) {
    const dir = join(root, directory);
    const read = async name => JSON.parse(await readFile(join(dir, name), 'utf8'));
    const manifest = await read('package.json');
    const lock = await read('package-lock.json');
    assert.deepEqual(lock.packages[''].dependencies ?? {}, manifest.dependencies ?? {}, id);
    assert.deepEqual(lock.packages[''].devDependencies ?? {}, manifest.devDependencies ?? {}, id);
  }
});

test('toolbar commands still resolve the local plugin after upgrading upstream settings', async () => {
  const dir = join(root, 'modules/writing/toolbar/src');
  for (const name of ['settings/settingsTab.ts', 'util/viewUtils.ts']) {
    const code = await readFile(join(dir, name), 'utf8');
    assert.doesNotMatch(code, /['"]editing-toolbar(?:['"]|:)/, name);
  }
});
