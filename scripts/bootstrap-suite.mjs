import './page-assets.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { root, selectModules, checkSources } from './suite.mjs';
const modules = await selectModules();
await checkSources(modules);
for (const m of modules) {
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: path.join(root, m.directory), stdio: 'inherit' });
}
const runtimeDir = path.join(root, '.cache/node24');
if (!existsSync(path.join(runtimeDir, 'node_modules/node/bin/node'))) {
  execFileSync('npm', ['install', '--prefix', runtimeDir, '--no-audit', '--no-fund', 'node@24.16.0'], { stdio: 'inherit' });
}
console.log('Locked module dependencies installed; Node 24 is ready for the assistant.');
