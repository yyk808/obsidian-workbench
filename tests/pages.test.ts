import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { sanitizeDocument } from '../src/domain';

test('page source survives export as inert text while raw document scripts are removed', () => {
  const dom = new JSDOM('<main><script>window.untrusted=true</script><iframe srcdoc="bad"></iframe></main>');
  const root = dom.window.document.querySelector('main')!;
  const page = dom.window.document.createElement('div');
  const source = '<button onclick="update()">交互</button><script>const update=()=>{};</script>';
  page.className = 'nw-widget nw-page';
  page.dataset.nwWidget = 'page';
  page.dataset.nwPageSource = source;
  root.append(page);
  sanitizeDocument(root);
  assert.equal(root.querySelector('script, iframe, button'), null);
  const exported = new JSDOM(root.outerHTML);
  assert.equal(exported.window.document.querySelector<HTMLElement>('.nw-page')?.dataset.nwPageSource, source);
});
