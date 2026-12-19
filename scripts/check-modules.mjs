import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { root, selectModules } from './suite.mjs';

for (const { id, directory } of await selectModules(process.argv.slice(2))) {
  const cwd = path.join(root, directory);
  const local = path.join(cwd, 'node_modules/typescript/bin/tsc');
  const compiler = existsSync(local) ? local : path.join(root, 'node_modules/typescript/bin/tsc');
  const config = id === 'notes-sync' ? 'tsconfig.local.json' : 'tsconfig.json';
  const node = id === 'notes-assistant'
    ? process.env.WORKBENCH_NODE24 || path.join(root, '.cache/node24/node_modules/node/bin/node')
    : process.execPath;
  console.log(`Checking ${id} (${config})`);
  execFileSync(node, [compiler, '--noEmit', '-p', config], { cwd, stdio: 'inherit' });
}
