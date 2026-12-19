// Invoked only after the repository action has obtained confirmation.
// A receipt describes the last successful write from this checkout, not a
// live Cloudflare query. --force repairs drift caused by other publishers.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fingerprint, hash, receipt } from './blog-files.mjs';

const [phase, option] = process.argv.slice(2);
const catalog = '../36 Hidden Articles/catalog.json';
const binding = ['--binding', 'MARGIN_CONTENT', '--remote'];
const config = 'wrangler.jsonc';
const targets = {
  catalog: {
    label: '彩蛋目录', inputs: [config, catalog],
    args: ['kv', 'key', 'put', 'catalog', ...binding, '--path', catalog]
  },
  worker: {
    label: 'Worker 与公开站点', inputs: [config, 'src', 'static/writing/runtime-policy.json', 'public'],
    args: ['deploy']
  }
};
if (!Object.hasOwn(targets, phase) || (option && option !== '--force' && !(phase === 'catalog' && option === '--verify'))) {
  throw new Error('参数应为 catalog 或 worker，可选 --force。仅 catalog 支持 --verify。');
}
const { label, inputs, args } = targets[phase];
const stamp = receipt('deployed-' + phase);
const digest = () => hash(JSON.stringify([args, process.env.CLOUDFLARE_ACCOUNT_ID, fingerprint(inputs)]));
const before = digest();
if (option === '--verify') {
  // Bootstrap from a read-only comparison. Never print the hidden payload.
  const remote = execFileSync('wrangler', ['kv', 'key', 'get', 'catalog', ...binding], { maxBuffer: 26 * 1024 * 1024 });
  if (!remote.equals(readFileSync(catalog)) || before !== digest()) {
    await stamp.clear();
    throw new Error('线上与本地彩蛋目录不一致，未标记为已同步。');
  }
  await stamp.save(before);
  console.log('远端 KV 与本地目录逐字节一致，已记录摘要。');
} else if (option !== '--force' && await stamp.read() === before) {
  console.log(`${label}与本机上次成功同步的内容一致，已跳过。`);
} else {
  // A failed or interrupted write can have partial remote effects. Invalidate
  // even the previous receipt so a subsequent rollback cannot falsely hit it.
  await stamp.clear();
  execFileSync('wrangler', args, { stdio: 'inherit' });
  if (before !== digest()) throw new Error(`${label}在发布时发生变化，请重新发布。`);
  await stamp.save(before);
}
