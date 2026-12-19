// Run from the Hugo project. A changed input or a missing/edited output
// invalidates the last successful build, including edits made outside Obsidian.
import { execFileSync } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { fingerprint, hash, receipt } from './blog-files.mjs';

const stamp = receipt('hugo');
const hugo = args => execFileSync('hugo', args, { encoding: 'utf8' });

const inputs = (await readdir('.')).filter(name =>
  /^(hugo|config)\.(toml|ya?ml|json)$/.test(name) ||
  ['config', 'themes', 'content', 'static', 'assets', 'data', 'layouts', 'i18n', 'go.mod', 'go.sum', '_vendor'].includes(name)
).sort();
if (!inputs.includes('hugo.toml') || !inputs.includes('content')) throw new Error('请在博客根目录运行。');
const env = Object.entries(process.env).filter(([key]) => key.startsWith('HUGO_') || key === 'TZ').sort();
const today = new Date().toDateString();
const source = hash(JSON.stringify([hugo(['version']), today, env, fingerprint(inputs)]));
const previous = await stamp.read();
const output = async () => fingerprint(['public']);
const before = await output().catch(error => { if (error.code !== 'ENOENT') throw error; });
if (before && previous === source + ':' + before) {
  console.log('Hugo 输入与 public 输出均未变化，跳过构建。');
} else {
  const report = hugo([]);
  console.log('Hugo 构建完成。');
  process.stdout.write(report);
  const after = await output();
  await stamp.save(source + ':' + after);
}
