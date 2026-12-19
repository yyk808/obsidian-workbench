import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkNotes, marker } from '../src/remote-notes.ts';
import { checkPendingHistory } from '../scripts/notes-history.mjs';

async function fixture(t) {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'wb-notes-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const notes = join(repo, '.blog', 'notes');
  await mkdir(notes, { recursive: true });
  const write = (name, value) => writeFile(join(notes, name), value);
  return { repo, notes, write };
}

test('remote export refuses unmanaged, foreign and linked files before directory replacement', async t => {
  const { notes, write } = await fixture(t);
  await checkNotes(notes, true);
  await assert.rejects(checkNotes(notes), /标记/);
  await write('.managed', 'wrong');
  await assert.rejects(checkNotes(notes, true), /标记/);
  await write('.managed', marker);
  await write('文稿.md', 'personal note');
  await assert.rejects(checkNotes(notes, true), /Markdown/);
  await write('文稿.md', '---\npublish: true\ndraft: false\nslug: "文稿"\n---\n正文');
  await checkNotes(notes);
  await symlink('文稿.md', join(notes, 'link.md'));
  await assert.rejects(checkNotes(notes), /非文稿/);
  await rm(join(notes, 'link.md'));
  await write('asset.png', 'image');
  await assert.rejects(checkNotes(notes), /非文稿/);
});

test('retry validates every commit even if the final tree hides non-note changes', async t => {
  const { repo, notes, write } = await fixture(t);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  const commit = () => { git('add', '-A'); git('commit', '-qm', 'fixture'); return git('rev-parse', 'HEAD'); };
  git('init', '-q');
  await write('.managed', marker);
  const base = commit();
  await write('技术.md', 'first');
  commit();
  await rm(join(notes, '技术.md'));
  await write('second.md', 'second');
  const safe = commit();
  checkPendingHistory(git, base, safe);
  await writeFile(join(repo, 'extra.txt'), 'outside');
  commit();
  await rm(join(repo, 'extra.txt'));
  const reverted = commit();
  assert.equal(git('diff', '--name-only', safe, reverted), '');
  assert.throws(() => checkPendingHistory(git, base, reverted), /原稿以外/);
  await write('asset.png', 'image');
  assert.throws(() => checkPendingHistory(git, reverted, commit()), /原稿以外/);
});
