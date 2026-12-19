import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { App, TFile } from 'obsidian';
import { ARTICLE_TEMPLATE, fillNewArticle, renderArticleTemplate } from '../src/article-template.ts';

const format = (value: string) => ({ 'YYYY-MM-DD': '2026-10-08', 'HH:mm': '09:30', 'YYYY': '2026' })[value] ?? value;

test('template expands dates once and preserves YAML punctuation and literal placeholders in a title', () => {
  const title = 'A "quoted" title: #tag \\ {{date}}';
  const source = '---\r\ntitle: "{{title}}"\r\ndate: "{{date:YYYY-MM-DD}}"\r\n---\r\n# {{title}}\r\n{{time}} / {{date:YYYY}} / {{unknown}}';
  const rendered = renderArticleTemplate(source, title, format);
  assert.equal(rendered, `---\r\ntitle: ${JSON.stringify(title)}\r\ndate: "2026-10-08"\r\n---\r\n# ${title}\r\n09:30 / 2026 / {{unknown}}`);
});

function fixture() {
  const file = { path: '10 Source/Example.md', extension: 'md', basename: 'Example' } as TFile;
  const template = { path: ARTICLE_TEMPLATE } as TFile;
  const state = { body: '', editor: '', source: '---\ntitle: "{{title}}"\n---\nBody', writes: 0, missing: false, beforeWrite: () => {} };
  const app = {
    vault: {
      getFileByPath: (path: string) => path === file.path ? file : path === ARTICLE_TEMPLATE && !state.missing ? template : null,
      read: async (target: TFile) => target === template ? state.source : state.body,
      process: async (_target: TFile, update: (source: string) => string) => { state.beforeWrite(); const next = update(state.body); if (next !== state.body) state.writes++; state.body = next; return next; }
    },
    workspace: { iterateAllLeaves: (visit: (leaf: unknown) => void) => visit({ view: { file, editor: { getValue: () => state.editor } } }) }
  } as unknown as App;
  return { app, file, state };
}

test('auto template preserves disk edits and unsaved editor input arriving during template loading', async () => {
  const disk = fixture(); disk.state.beforeWrite = () => { disk.state.body = 'Typed while loading'; };
  assert.equal(await fillNewArticle(disk.app, disk.file, format), false);
  assert.equal(disk.state.body, 'Typed while loading'); assert.equal(disk.state.writes, 0);
  const editor = fixture(); editor.state.beforeWrite = () => { editor.state.editor = 'Not yet saved'; };
  assert.equal(await fillNewArticle(editor.app, editor.file, format), false);
  assert.equal(editor.state.body, ''); assert.equal(editor.state.writes, 0);
});

test('auto template uses the latest template and does not reapply, touch imported content or other folders', async () => {
  const { app, file, state } = fixture();
  assert.equal(await fillNewArticle(app, file, format), true);
  assert.equal(state.body, '---\ntitle: "Example"\n---\nBody');
  state.source = 'Updated {{title}}';
  assert.equal(await fillNewArticle(app, file, format), false);
  state.body = 'Imported note';
  assert.equal(await fillNewArticle(app, file, format), false);
  state.body = ''; file.path = '00 Assets/Example.md';
  assert.equal(await fillNewArticle(app, file, format), false);
  file.path = '10 Source/Example.md';
  assert.equal(await fillNewArticle(app, file, format), true);
  assert.equal(state.body, 'Updated Example');
});

test('missing template and plugin unloading leave a new note unchanged', async () => {
  const { app, file, state } = fixture();
  state.missing = true;
  await assert.rejects(fillNewArticle(app, file, format), /找不到文稿模板/);
  assert.equal(state.writes, 0);
  state.missing = false;
  let active = true; state.beforeWrite = () => { active = false; };
  assert.equal(await fillNewArticle(app, file, format, () => active), false);
  assert.equal(state.writes, 0);
});
