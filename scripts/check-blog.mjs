import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './suite.mjs';

// Restrict the comparison to existing, tracked build inputs. Never copy anything from the vault.
const repo = path.join(root, '../.blog');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
if (git('rev-parse', '--show-toplevel').trim() !== path.resolve(root, '..')) throw new Error('需要私有主仓库中的 .blog 目录。');
const files = git('ls-files', '-z', '--', 'workbench', 'themes', 'src', 'hugo.toml', 'wrangler.jsonc', 'content/cv.md')
  .split('\0').filter(name => name && name !== 'workbench/entry.ts');
for (const required of ['workbench/domain.ts', 'themes/geometry-notes/layouts/index.html', 'src/worker.mjs']) {
  if (!files.includes(required)) throw new Error(`缺失构建输入 ${required}`);
}
const differences = [];
for (const name of files) {
  const original = name.startsWith('workbench/')
    ? path.join(root, 'src', name.slice('workbench/'.length))
    : path.join(root, '../30 Release/32 Hugo', name);
  const [local, mirror] = await Promise.all([readFile(original), readFile(path.join(repo, name))]);
  if (!local.equals(mirror)) differences.push(name);
}
if (differences.length) throw new Error('以下共享文件内容不一致，请核对两个工作区\n' + differences.join('\n'));
console.log(`已核对 ${files.length} 个博客共享文件，两个工作区内容一致。`);
