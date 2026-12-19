import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountWidgets, widgetBootScript } from '../src/widgets.ts';
import { sanitizeDocument } from '../src/domain.ts';

const markup = `<div class="nw-widget" data-nw-widget="range" data-nw-factor="1.6" data-nw-unit="%">
  <label for="range">Input <span data-nw-input-value>50</span></label>
  <input id="range" type="range" min="0" max="100" value="50">
  <button data-nw-reset>Reset</button><output data-nw-value>80%</output>
  <div data-nw-fill style="width:50%"></div>
</div><div class="nw-widget" data-nw-widget="tabs">
  <div><button data-nw-tab="first" data-nw-active>First</button><button data-nw-tab="second">Second</button></div>
  <div data-nw-panel="first">One</div><div data-nw-panel="second">Two</div>
</div>`;

test('the embedded browser script mounts sliders and tabs with accessible state', () => {
  const dom = new JSDOM(`<body>${markup}<script>${widgetBootScript()}</script></body>`, { runScripts: 'dangerously' });
  const doc = dom.window.document;
  (dom.window as unknown as { NWWidgets: { mount: (root: ParentNode) => void } }).NWWidgets.mount(doc);
  const slider = doc.querySelector<HTMLInputElement>('input[type="range"]')!;
  const value = doc.querySelector('output')!;
  assert.equal(value.textContent, '80%');
  slider.value = '75';
  slider.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(value.textContent, '120%');
  assert.equal((doc.querySelector('[data-nw-fill]') as HTMLElement).style.width, '75%');
  (doc.querySelector('[data-nw-reset]') as HTMLButtonElement).click();
  assert.equal(value.textContent, '80%');
  const second = doc.querySelector<HTMLButtonElement>('[data-nw-tab="second"]')!;
  second.click();
  assert.equal(second.getAttribute('aria-selected'), 'true');
  assert.equal(doc.querySelector<HTMLElement>('[data-nw-panel="first"]')!.hidden, true);
  assert.equal(doc.querySelector<HTMLElement>('[data-nw-panel="second"]')!.hidden, false);
  mountWidgets(doc); // Repeated mounting cannot attach a second listener or reset selection.
  assert.equal(second.getAttribute('aria-selected'), 'true');
});

test('export keeps only declared widget controls and removes authored scripts', () => {
  const dom = new JSDOM(`<div id="document">${markup}<button id="unrelated">Unsafe</button><script>bad()</script><input type="text" value="secret"><button onclick="bad()" data-nw-tab="wrong">Wrong</button></div>`);
  const root = dom.window.document.getElementById('document')!;
  sanitizeDocument(root);
  assert.equal(root.querySelector('script, #unrelated, input[type="text"], [onclick]'), null);
  assert.equal(root.querySelectorAll('input[type="range"]').length, 1);
  assert.equal(root.querySelectorAll('[data-nw-tab]').length, 2);
});

test('Live Preview keeps slider pointer events inside the HTML embed', () => {
  const dom = new JSDOM(`<div class="markdown-source-view is-live-preview"><div class="cm-content"><div class="cm-html-embed">${markup}</div></div></div>`);
  const doc = dom.window.document;
  const content = doc.querySelector('.cm-content')!;
  const slider = doc.querySelector<HTMLInputElement>('input[type="range"]')!;
  let editorPointerEvents = 0;
  content.addEventListener('mousedown', () => editorPointerEvents++);
  mountWidgets(doc);
  slider.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
  assert.equal(editorPointerEvents, 0);
  slider.value = '75';
  slider.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(doc.querySelector('output')?.textContent, '120%');
});
