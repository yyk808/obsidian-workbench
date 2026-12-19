import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import test from 'node:test';

test('KV and Worker receipts are independent and only survive successful writes', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notes-deploy-'));
  const cwd = path.join(root, 'release/site');
  const script = fileURLToPath(new URL('../scripts/deploy-blog.mjs', import.meta.url));
  const run = (phase, option, fail = false) => execFileSync(process.execPath, [script,phase,...(option ? [option] : [])], {
    cwd, stdio: 'pipe', encoding: 'utf8', env: { PATH: root, FAIL: fail ? 'yes' : '' }
  });
  const write = (f, value) => writeFile(path.join(cwd, f), value);
  const catalog = '../36 Hidden Articles/catalog.json';
  try {
    for (const dir of ['public','src','static/writing','../36 Hidden Articles']) await mkdir(path.join(cwd, dir), { recursive: true });
    await writeFile(path.join(root, 'wrangler'), `#!/bin/sh
echo "$1 $3" >> calls
if [ "$FAIL" = yes ]; then exit 1; fi
if [ "$3" = get ]; then printf 'original'; fi
`, { mode: 0o755 });
    await write('wrangler.jsonc','{}');
    await write('static/writing/runtime-policy.json','{}');
    await write(catalog,'original');
    run('catalog','--verify');
    assert.match(run('catalog'), /跳过/);
    run('worker');
    assert.match(run('worker'), /跳过/);
    await write('public/test.html','updated');
    assert.match(run('catalog'), /跳过/);
    run('worker');
    await write(catalog, 'changed');
    assert.throws(() => run('catalog', undefined, true));
    await write(catalog, 'original');
    run('catalog');
    assert.match(run('worker'), /跳过/);
    run('worker','--force');
    const calls = (await readFile(path.join(cwd,'calls'), 'utf8')).trim().split('\n').map(s => s.trim());
    assert.deepEqual(calls,['kv get','deploy','deploy','kv put','kv put','deploy']);
  } finally { await rm(root, { recursive: true, force: true }); }
});
