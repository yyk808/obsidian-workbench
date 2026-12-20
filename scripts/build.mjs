import './page-assets.mjs';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { mkdir, copyFile, cp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
await mkdir('dist', { recursive: true });
const captureRuntime = await build({ entryPoints: ['node_modules/single-file-core/single-file.js'], bundle: true, format: 'iife', globalName: '__nwSingleFile', target: 'es2022', write: false, minify: true, metafile: true });
const revision = createHash('sha256');
for (const name of (await readdir('src', { recursive: true })).sort()) {
  if (/\.(ts|css|html|txt)$/.test(name)) revision.update(name).update(await readFile('src/' + name));
}
const result = await build({
  define: { __NW_RENDER_REVISION__: JSON.stringify(revision.digest('hex')) },
  entryPoints: ['src/main.ts'], bundle: true, platform: 'browser', format: 'cjs',
  target: 'es2022', outfile: 'dist/main.js', sourcemap: false,
  metafile: true,
  external: ['@codemirror/state', '@codemirror/view', 'obsidian', 'electron', 'node:crypto', 'node:fs/promises', 'node:path', 'node:url'],
  loader: { '.css': 'text', '.woff2': 'binary', '': 'text', '.html': 'text', '.txt': 'text' },
  plugins: [{ name: 'archive-capture-runtime', setup(builder) {
    builder.onResolve({ filter: /^archive-singlefile-runtime$/ }, () => ({ path: 'singlefile', namespace: 'capture' }));
    builder.onLoad({ filter: /.*/, namespace: 'capture' }, () => ({ contents: captureRuntime.outputFiles[0].text, loader: 'text' }));
  } }],
  banner: { js: '/* Notes Workbench. Source: .workbench/src. Third-party notices: .workbench/THIRD_PARTY_NOTICES.md */' }
});
await copyFile('manifest.json', 'dist/manifest.json');
await writeFile('dist/styles.css', (await readFile('src/styles.css', 'utf8')) + '\n' + (await readFile('shared/settings.css', 'utf8')));
await copyFile('LICENSE', 'dist/LICENSE');
await copyFile('THIRD_PARTY_NOTICES.md', 'dist/THIRD_PARTY_NOTICES.md');
await rm('dist/licenses', { recursive: true, force: true });
await cp('licenses', 'dist/licenses', { recursive: true });
const packages = [...new Set([...Object.keys(result.metafile.inputs), ...Object.keys(captureRuntime.metafile.inputs)]
  .map(input => input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1])
  .filter(Boolean))].sort();
await mkdir('dist/licenses/npm', { recursive: true });
const notices = ['# Bundled npm dependencies', '', '| Package | Version | License |', '| --- | --- | --- |'];
for (const name of packages) {
  const root = `node_modules/${name}`;
  const manifest = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
  const license = (await readdir(root)).find(file => /^licen[sc]e(?:\.|$)/i.test(file));
  if (!license) throw new Error(`Bundled dependency ${name} has no license file`);
  const destination = `dist/licenses/npm/${name}/${license}`;
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(`${root}/${license}`, destination);
  notices.push(`| ${name} | ${manifest.version} | ${manifest.license ?? 'See copied license'} |`);
}
await writeFile('dist/licenses/npm/README.md', notices.join('\n') + '\n');
