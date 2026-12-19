import { build } from 'esbuild';
import { sassPlugin } from 'esbuild-sass-plugin';
import esbuildSvelte from 'esbuild-svelte';
import { sveltePreprocess } from 'svelte-preprocess';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { root, selectModules, checkSources, metadata } from './suite.mjs';
const modules = await selectModules(process.argv.slice(2));
await checkSources(modules);
const sharedCss = await fs.readFile(path.join(root, 'shared/settings.css'), 'utf8');
const external = ['obsidian', 'electron', '@codemirror/*', '@lezer/*', ...builtinModules, ...builtinModules.map(m => `node:${m}`)];
for (const m of modules) {
  const directory = path.join(root, m.directory);
  const outdir = path.join(root, 'dist/modules', m.id);
  await fs.rm(outdir, { recursive: true, force: true });
  await fs.mkdir(outdir, { recursive: true });
  const wrapper = path.join(directory, 'suite-entry.ts');
  const entry = `import Base from './${m.entry.replace(/\.ts$/, '')}';\nimport { workbenchModule } from '../../../shared/settings';\nexport default workbenchModule(Base);\n`;
  if (!existsSync(wrapper) || await fs.readFile(wrapper, 'utf8') !== entry) await fs.writeFile(wrapper, entry);
  if (m.id === 'notes-assistant') {
    const bundledNode = path.join(root, '.cache/node24/node_modules/node/bin/node');
    const runtime = process.env.WORKBENCH_NODE24 || (existsSync(bundledNode) ? bundledNode : process.execPath);
    const major = execFileSync(runtime, ['-p', 'process.versions.node.split(".")[0]'], { encoding: 'utf8' }).trim();
    if (major !== '24') throw new Error('AI module requires Node 24; set WORKBENCH_NODE24 to its executable.');
    execFileSync(runtime, ['scripts/build.mjs', 'production'], { cwd: directory, stdio: 'inherit', env: { ...process.env, PATH: path.dirname(runtime) + path.delimiter + process.env.PATH } });
    await fs.copyFile(path.join(directory, 'main.js'), path.join(outdir, 'main.js'));
  } else {
    const plugins = [];
    if (m.id === 'notes-banners') plugins.push(sassPlugin({silenceDeprecations: ['legacy-js-api','import','global-builtin','color-functions']}));
    if (m.id === 'notes-search') plugins.push(esbuildSvelte({ compilerOptions: { css: 'injected' }, preprocess: sveltePreprocess() }));
    if (m.id === 'notes-sync') plugins.push({ name: 'inline-worker', setup(b) {
      b.onLoad({ filter: /\.worker\.ts$/ }, async args => {
        const worker = await build({ entryPoints: [args.path], absWorkingDir: directory, bundle: true, write: false, format: 'iife', platform: 'browser', minify: true, target: 'es2022' });
        return { loader: 'js', contents: `export default function(){const url=URL.createObjectURL(new Blob([${JSON.stringify(worker.outputFiles[0].text)}],{type:'application/javascript'}));const worker=new Worker(url);URL.revokeObjectURL(url);return worker;}` };
      });
    } });
    const define = { 'process.env.NODE_ENV': '"production"' };
    if (m.id === 'notes-sync') {
      for (const key of ['DROPBOX_APP_KEY','ONEDRIVE_CLIENT_ID','ONEDRIVE_AUTHORITY']) define[`global.DEFAULT_${key}`] = JSON.stringify(process.env[key] || '');
    }
    await build({ absWorkingDir: directory, entryPoints: ['suite-entry.ts'], bundle: true, platform: 'browser', format: 'cjs', target: 'es2022', supported: { 'dynamic-import': false }, outfile: path.join(outdir, 'main.js'), external, plugins, define, loader: { '.wasm': 'binary', '.svg': 'text' }, minify: true, sourcemap: false, logLevel: 'warning', banner: { js: `/* ${m.name} | Local source: .workbench/${m.directory}. Licenses and origin: LICENSE, ORIGIN.json. */` } });
  }
  if (m.id === 'notes-images' && process.platform === 'darwin') {
    const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
    execFileSync('xcrun', ['swiftc', '-O', '-target', arch + '-apple-macosx15.0',
      path.join(directory, 'native/HDR.swift'), '-o', path.join(outdir, 'notes-hdr')], { stdio: 'inherit' });
  }
  let css = ''; 
  for (const p of [path.join(directory, m.id === 'notes-search' ? 'assets/styles.css' : 'styles.css'), path.join(outdir, 'main.css')]) if (existsSync(p)) css += '\n' + await fs.readFile(p, 'utf8');
  await fs.writeFile(path.join(outdir, 'styles.css'), css + '\n' + sharedCss);
  for (const file of metadata) if (existsSync(path.join(directory, file))) await fs.copyFile(path.join(directory, file), path.join(outdir, file));
  await fs.copyFile(path.join(root, 'shared/LICENSE'), path.join(outdir, 'SHARED_SETTINGS_LICENSE'));
  console.log(`Built ${m.id}`);
}
