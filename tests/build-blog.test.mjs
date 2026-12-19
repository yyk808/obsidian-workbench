import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('Hugo skips identical builds, repairs missing outputs and removes withdrawn pages and assets', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'nw-hugo-'));
  const cwd = path.join(root, 'release/blog');
  const script = fileURLToPath(new URL('../scripts/build-blog.mjs', import.meta.url));
  const run = () => execFileSync(process.execPath, [script], { cwd, encoding: 'utf8', stdio: 'pipe' });
  const write = (name, text) => writeFile(path.join(cwd, name), text);
  const read = name => readFile(path.join(cwd, 'public', name), 'utf8');
  try {
    for (const dir of ['content', 'layouts', 'static']) await mkdir(path.join(cwd, dir), { recursive: true });
    await write('hugo.toml', 'cleanDestinationDir = true\n');
    await write('layouts/single.html', '{{ .Title }}');
    await write('content/post.md', '---\ntitle: First\n---\n');
    await write('static/asset.txt', 'asset');
    assert.match(run(), /构建完成/);
    assert.match(await read('post/index.html'), /First/);
    assert.match(run(), /跳过构建/);
    await rm(path.join(cwd, 'public/post/index.html'));
    assert.match(run(), /构建完成/);
    assert.match(await read('post/index.html'), /First/);
    await write('layouts/single.html', 'Updated {{ .Title }}');
    assert.match(run(), /构建完成/);
    assert.match(await read('post/index.html'), /Updated First/);
    await write('layouts/single.html', '{{ invalidFunction }}');
    assert.throws(run);
    assert.throws(run);
    await write('layouts/single.html', '{{ .Title }}');
    await rm(path.join(cwd, 'content/post.md'));
    await rm(path.join(cwd, 'static/asset.txt'));
    assert.match(run(), /构建完成/);
    await assert.rejects(read('post/index.html'), { code: 'ENOENT' });
    await assert.rejects(read('asset.txt'), { code: 'ENOENT' });
  } finally { await rm(root, { recursive: true, force: true }); }
});
