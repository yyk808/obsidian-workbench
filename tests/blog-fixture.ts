import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pageShellPolicy } from '../src/pages/policy';

const local = fileURLToPath(new URL('../../30 Release/32 Hugo/', import.meta.url));
export const blogRoot = existsSync(join(local, 'themes/geometry-notes'))
  ? local : fileURLToPath(new URL('../../.blog/', import.meta.url));

// Use only source files. Never rebuild the user's site or rely on a prior publication.
export async function renderTabs(paths: string[]) {
  const cwd = await mkdtemp(join(tmpdir(), 'workbench-site-'));
  try {
    for (const name of ['hugo.toml', 'themes/geometry-notes']) {
      await cp(join(blogRoot, name), join(cwd, name), { recursive: true });
    }
    const files = {
      'static/writing/runtime-policy.json': JSON.stringify({ contentSecurityPolicy: pageShellPolicy }),
      'content/cv.md': '---\ntitle: About\nlayout: profile\nchannel: about\n---\n',
      'content/writing/_index.md': '---\ntitle: 文稿\n---\n',
      'content/writing/essay/_index.md': '---\ntitle: 随笔\nchannel: essay\n---\n',
      'content/writing/tech/_index.md': '---\ntitle: 技术\nchannel: tech\n---\n'
    };
    for (const [name, body] of Object.entries(files)) {
      await mkdir(dirname(join(cwd, name)), { recursive: true });
      await writeFile(join(cwd, name), body);
    }
    execFileSync('hugo', ['--quiet'], { cwd });
    const pages = new Map<string, string>();
    for (const url of paths) pages.set(url, await readFile(join(cwd, 'public', url, 'index.html'), 'utf8'));
    return pages;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
