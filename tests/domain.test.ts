import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { documentTitle, escapeHtml, headingId, isPublished, safeRelativeFolder, sanitizeDocument, slugFor, stripFrontmatter, uniqueSlugs, writingChannel } from '../src/domain.ts';
import { tagTypography } from '../src/typography.ts';

test('publishing requires explicit boolean consent and excludes drafts', () => {
  for (const fm of [{}, { publish: 'true' }, { publish: true, draft: true }, { publish: true, draft: 'true' }]) assert.equal(isPublished(fm), false);
  assert.equal(isPublished({ publish: true, draft: false }), true);
});

test('article title prefers frontmatter and falls back to the Obsidian file title', () => {
  assert.equal(documentTitle({ title: ' 自定义标题 ' }, '文件名'), '自定义标题');
  assert.equal(documentTitle({}, '文件名'), '文件名');
  assert.equal(documentTitle({ title: '   ' }, '文件名'), '文件名');
});

test('the hidden channel is explicit and unknown channels stop publishing', () => {
  assert.equal(writingChannel(undefined), 'other');
  assert.equal(writingChannel('hidden'), 'hidden');
  assert.equal(writingChannel('tech'), 'tech');
  assert.throws(() => writingChannel('politics'), /无效的 channel/);
});

test('output cannot escape the release area or overwrite source/config folders', () => {
  for (const value of ['', '/', '../output', '30 Release/../10 Source', '30 Release/.obsidian', '10 Source/draft', 'C:\\tmp', '30 Release//blog']) assert.throws(() => safeRelativeFolder(value));
  assert.equal(safeRelativeFolder('30 Release/34 Blog/'), '30 Release/34 Blog');
});

test('slugs retain Chinese and reject path traversal and reserved index', () => {
  assert.equal(slugFor('10 Source/论文/视觉模型.md'), '10-source-论文-视觉模型');
  for (const slug of ['../secret', 'a/b', 'index', '<script>']) assert.throws(() => slugFor('a.md', slug));
  assert.throws(() => uniqueSlugs([{ path: 'a.md', slug: 'Article' }, { path: 'b.md', slug: 'article' }]));
});

test('frontmatter does not leak into article body or swallow horizontal rules', () => {
  assert.equal(stripFrontmatter('\uFEFF---\r\ntoken: private\r\n---\r\n# Body'), '# Body');
  assert.equal(stripFrontmatter('# Body\n\n---\nText'), '# Body\n\n---\nText');
});

test('headings receive deterministic unique anchors', () => {
  const ids = new Set<string>();
  assert.equal(headingId('重复 标题', ids), '重复-标题');
  assert.equal(headingId('重复 标题', ids), '重复-标题-1');
});

test('portable snapshots remove executable HTML while retaining equations and links', () => {
  const doc = new JSDOM('<div id="doc"><script>alert(1)</script><iframe src="file:///secret"></iframe><img onerror="bad()" src="data:image/png;base64,x"><a href="javascript:bad()">link</a><svg><path d="M0 0"></path></svg><math><mi>x</mi></math></div>').window.document;
  const root = doc.getElementById('doc')!;
  sanitizeDocument(root);
  assert.equal(root.querySelector('script,iframe,[onerror]'), null);
  assert.equal(root.querySelector('a')?.hasAttribute('href'), false);
  assert.ok(root.querySelector('math mi'));
  assert.ok(root.querySelector('svg path'));
  assert.equal(escapeHtml('<a "x">'), '&lt;a &quot;x&quot;&gt;');
});

test('typography tags images without rewriting paragraph contents', () => {
  const doc = new JSDOM('<div id="wrapper"><p>Before <span class="internal-embed" src="image.png"></span> after</p></div>').window.document;
  const root = doc.getElementById('wrapper')!;
  const original = root.innerHTML;
  tagTypography(root);
  assert.equal(root.dataset.embedType, 'image');
  assert.equal(root.dataset.tagName, 'p');
  assert.equal(root.innerHTML, original);
});
