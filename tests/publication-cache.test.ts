import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { App, TFile } from 'obsidian';
import { PublicationCache } from '../src/publication-cache';
import { DEFAULT_SETTINGS } from '../src/settings';

test('publication cache follows transclusions, checks permissions on hits and discards withdrawn entries', async () => {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'notes-publisher-'));
  const notes = ['a', 'b', 'c', 'other'].map(basename => ({ path: '10 Source/' + basename + '.md', basename, extension: 'md' } as TFile));
  const [a, b, c, other] = notes;
  const sources = new Map(notes.map(note => [note, note.basename]));
  const embeds = new Map([[a, [b]], [b, [c]], [c, [a]]]);
  const app = {
    vault: { read: (note: TFile) => sources.get(note) },
    metadataCache: {
      getFileCache: (note: TFile) => ({ embeds: embeds.get(note)?.map(target => ({ link: target.path })) }),
      getFirstLinkpathDest: (link: string) => notes.find(note => note.path === link)
    }
  } as unknown as App;
  const open = (revision = 'v1', force = false) => PublicationCache.open(app, root, DEFAULT_SETTINGS, revision, force);
  const build = async (files = notes) => {
    const cache = await open();
    const included = new Set(files.map(f => f.path));
    const misses = [];
    for (const file of files) {
      const body = await cache.article(file, included, { date: '2026-01-01' });
      if (body.html === undefined) {
        misses.push(file);
        body.capture!({ innerHTML: file.basename, querySelector: (s: string) => s === 'mjx-container' && file === other } as unknown as HTMLElement);
      } else assert.equal(body.html, file.basename);
    }
    assert.equal(cache.mathCss(misses.includes(other) ? ['glyph'] : []), 'glyph');
    await cache.save();
    return misses;
  };
  try {
    assert.deepEqual(await build(), notes);
    assert.deepEqual(await build(), []);
    sources.set(other, 'edited');
    assert.deepEqual(await build(), [other]);
    sources.set(c, 'C');
    assert.deepEqual(await build(), [a, b, c]);
    await assert.rejects(build([a, b, other]), /未授权/);
    assert.deepEqual(await build(), []);
    assert.deepEqual(await build([other]), []);
    assert.deepEqual(await build(), [a, b, c]);
    for (const cache of [await open('v2'), await open('v1', true)]) {
      assert.equal((await cache.article(other, new Set([other.path]), { date: '2026-01-01' })).html, undefined);
    }
    const folder = path.join(root, '.workbench/.cache');
    await writeFile(path.join(folder, (await readdir(folder))[0]), '{');
    assert.deepEqual(await build(), notes);
  } finally { await rm(root, { recursive: true, force: true }); }
});
