// Restore only site code from the private checkout. Never include notes or generated public files.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { root } from './suite.mjs';

const privateRepo = join(root, '../.blog');
const local = join(root, '../30 Release/32 Hugo');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
if (git(privateRepo, 'rev-parse', '--show-toplevel') !== join(root, '..') ||
    await realpath(privateRepo) !== privateRepo) throw new Error('请先检出含 .blog 的私有仓库。');
const paths = git(privateRepo, 'ls-files', '-z', '--', 'themes/geometry-notes', 'src/worker.mjs',
  'src/margin-art.mjs', 'hugo.toml', 'content/cv.md', 'wrangler.jsonc').split('\0').filter(Boolean);
if (!paths.includes('src/worker.mjs') || !paths.includes('themes/geometry-notes/layouts/index.html')) {
  throw new Error('私有仓库缺少站点源码。');
}
const illustration = 'themes/geometry-notes/static/img/home-paper.webp';
const digest = '102164c94590958960966332839138a07aceb7785a0801d6d1fad5ef268f5aa5';
if (!paths.includes(illustration)) throw new Error('缺少主题插图。');
const changes = [];
for (const name of paths) {
  const source = join(privateRepo, name);
  const target = join(local, name);
  if (await realpath(source) !== source || !(await lstat(source)).isFile()) throw new Error('异常源路径 ' + name);
  const data = await readFile(source);
  if (name === illustration && createHash('sha256').update(data).digest('hex') !== digest) {
    throw new Error('主题图片校验失败，请先在 .blog 运行 npm run build。');
  }
  let current;
  try {
    if (await realpath(target) !== target) throw new Error('拒绝写入链接 ' + name);
    current = await readFile(target);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (current?.equals(data)) continue;
  if (current) throw new Error('保留本地差异，未覆盖 ' + name);
  changes.push({ target, data });
}
for (const { target, data } of changes) {
  await mkdir(dirname(target), { recursive: true });
  if (await realpath(dirname(target)) !== dirname(target)) throw new Error('目标路径包含链接。');
  await writeFile(target, data, { flag: 'wx' });
}
console.log(`已恢复 ${changes.length} 个站点文件。`);
