import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderSiteCallouts } from '../src/callouts';

test('site callouts keep native fold defaults and nested content without Obsidian UI', () => {
  const dom = new JSDOM(`<main>
    <div class="callout is-collapsible is-collapsed" data-callout="warning" data-callout-fold="-">
      <div class="callout-title"><div class="callout-icon"></div><div class="callout-title-inner"><b>Read me</b></div><div class="callout-fold"></div></div>
      <div class="callout-content" style="display:none">
        <div class="callout is-collapsible" data-callout="done" data-callout-fold="+">
          <div class="callout-title"><div class="callout-title-inner">Done</div></div>
          <div class="callout-content"><p>Text</p></div>
        </div>
      </div>
    </div>
    <blockquote>Ordinary quote</blockquote>
  </main>`);
  const view = dom.window.document.querySelector('main')!;
  renderSiteCallouts(view);
  const outer = view.querySelector('details:not([open])')!;
  assert.equal(outer.querySelector('summary b')?.textContent, 'Read me');
  assert.equal(outer.querySelector('details[open][data-callout-color="green"] p')?.textContent, 'Text');
  assert.equal(view.querySelectorAll('svg.callout-icon').length, 2);
  assert.equal(view.querySelector('.is-collapsed, .callout-fold, [style]'), null);
  assert.equal(view.querySelector('blockquote')?.textContent, 'Ordinary quote');
  dom.window.close();
});
