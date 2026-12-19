import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { blockReplacement, cardData, cardSource, linkTargets, pageCard, readCard, renderCard, webUrl } from '../src/link-cards/model.ts';
import { sanitizeDocument } from '../src/domain.ts';

test('cards accept web URLs and reject executable URLs and credentials', () => {
  for (const url of ['javascript:alert(1)', 'file:///tmp/secret', 'data:text/html,hello', 'https://user:secret@example.com', 'https://example.com/\n<script>']) {
    assert.equal(webUrl(url), undefined); assert.throws(() => cardData({ url }));
  }
  assert.equal(webUrl('/cover.png', 'https://example.com/path'), 'https://example.com/cover.png');
  assert.equal(readCard('https://example.com').url, 'https://example.com/');
});

test('metadata prefers Open Graph, handles entities and relative covers, and remains inert', () => {
  const doc = new JSDOM('<title>Fallback</title><base href="https://example.com/blog/"><meta property="og:title" content="Title &amp; more"><meta name="description" content="  Summary   text "><meta property="og:image" content="images/cover.jpg"><script>throw Error("never run")</script>').window.document;
  assert.deepEqual(pageCard(doc, 'https://example.com/article'), { url: 'https://example.com/article', title: 'Title & more', description: 'Summary text', image: 'https://example.com/blog/images/cover.jpg', icon: 'https://example.com/favicon.ico' });
  doc.querySelector('meta[property="og:image"]')!.setAttribute('content', 'javascript:alert(1)');
  assert.equal(pageCard(doc, 'https://example.com').image, undefined);
});

test('source targeting distinguishes duplicate links, preserves inline prose and punctuation', () => {
  const source = '# Links\n\nBefore [First](https://example.com/a_(b)) and <https://example.com>, after.\n\nhttps://example.com。\n';
  const targets = linkTargets(source);
  assert.equal(targets.length, 3);
  assert.deepEqual(targets.map(t => source.slice(t.from, t.to)), ['[First](https://example.com/a_(b))', '<https://example.com>', 'https://example.com']);
  const target = targets[1];
  const next = source.slice(0, target.from) + blockReplacement(source, target, target.card) + source.slice(target.to);
  assert.ok(next.includes('Before [First](https://example.com/a_(b)) and \n\n```link-card'));
  assert.ok(next.includes('```\n\n, after.'));
  assert.equal(linkTargets(next).filter(t => t.isCard).length, 1);
});

test('never converts properties, code examples, image URLs, comments or nested blocks', () => {
  const source = '---\nurl: https://example.com/yaml\n---\n\n```text\nhttps://example.com/code\n```\n\n`https://example.com/inline`\n![image](https://example.com/image.png)\n<!-- https://example.com/comment -->\n> https://example.com/quote\n- https://example.com/list\n| https://example.com/table |\n    https://example.com/indent\n\nhttps://example.com/real';
  assert.deepEqual(linkTargets(source).map(t => t.card.url), ['https://example.com/real']);
});

test('card source roundtrips hostile metadata without closing its fence', () => {
  const card = { url: 'https://example.com/', title: 'Title ``` <script>', description: 'line one\nline two', image: 'https://example.com/img.png' };
  const source = cardSource(card);
  assert.equal((source.match(/```/g) || []).length, 2);
  const targets = linkTargets(source);
  assert.equal(targets.length, 1); assert.equal(targets[0].isCard, true);
  assert.deepEqual(targets[0].card, cardData(card));
});

test('rendering is a keyboard-accessible link, escapes markup and survives export sanitization', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document, root = doc.getElementById('root')!;
  const link = renderCard(root, { url: 'https://example.com/article', title: '<img src=x onerror=alert(1)>', description: '<script>alert(1)</script>' });
  sanitizeDocument(root);
  assert.equal(root.querySelectorAll('a[href]').length, 1);
  assert.equal(link.target, '_blank'); assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(root.querySelector('script,.nw-link-card-image'), null);
  assert.equal(root.querySelectorAll('img').length, 1);
  assert.equal(root.querySelector('img')?.getAttribute('src'), 'https://example.com/favicon.ico');
  assert.equal(root.querySelector('.nw-link-card-title')?.textContent, '<img src=x onerror=alert(1)>');
  renderCard(root, { url: 'https://example.com/' });
  assert.equal(root.querySelector('.nw-link-card-title')?.textContent, 'example.com');
});

test('icon discovery resolves relative paths, prefers normal icons and ignores unsafe schemes', () => {
  const doc = new JSDOM('<base href="https://cdn.example.com/assets/"><link rel="apple-touch-icon" href="apple.png"><link rel="shortcut ICON" href="small.ico"><link rel="icon" sizes="32x32" href="brand.png"><link rel="icon" sizes="any" href="javascript:alert(1)">').window.document;
  assert.equal(pageCard(doc, 'https://example.com/article').icon, 'https://cdn.example.com/assets/brand.png');
  doc.querySelectorAll('link[rel*=icon],link[rel*=ICON]').forEach(link => link.remove());
  assert.equal(pageCard(doc, 'https://example.com/article').icon, 'https://example.com/favicon.ico');
  assert.equal(cardData({ url: 'https://example.com/', icon: 'data:image/svg+xml,bad' }).icon, undefined);
  const card = { url: 'https://example.com/', icon: 'https://cdn.example.com/icon.svg' };
  assert.deepEqual(linkTargets(cardSource(card))[0].card, cardData(card));
});

test('broken custom icons try the site favicon, then keep a stable letter badge', () => {
  const doc = new JSDOM('<div id="root"></div>').window.document, root = doc.getElementById('root')!;
  renderCard(root, { url: 'https://www.example.com/article', icon: 'https://cdn.example.com/icon.png' });
  const image = root.querySelector<HTMLImageElement>('.nw-link-card-favicon')!;
  assert.equal(image.src, 'https://cdn.example.com/icon.png');
  image.dispatchEvent(new doc.defaultView!.Event('error'));
  assert.equal(image.src, 'https://www.example.com/favicon.ico');
  image.dispatchEvent(new doc.defaultView!.Event('error'));
  assert.equal(root.querySelector('img'), null);
  assert.equal(root.querySelector('.nw-link-card-icon-fallback')?.textContent, 'E');
  assert.equal(root.querySelector('.nw-link-card-icon')?.classList.contains('has-icon'), false);
});
