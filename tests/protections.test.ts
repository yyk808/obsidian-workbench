import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { protectionTags } from '../src/protections';
import { protectionControl } from '../src/properties/controls';

test('protect is a closed list, accepts one tag, and never enables a misspelling', () => {
  for (const input of [null, undefined, '', []]) assert.deepEqual(protectionTags(input), []);
  assert.deepEqual(protectionTags('font_shuffle'), ['font_shuffle']);
  assert.deepEqual(protectionTags(['font_shuffle', 'font_shuffle']), ['font_shuffle']);
  for (const tag of [false, {}, 'constructor', ['typo'], ['font_shuffle', 1]]) {
    assert.throws(() => protectionTags(tag), /protect/);
  }
});

test('property picker writes tag lists only on interaction and preserves unknown values', () => {
  const dom = new JSDOM('<div></div>');
  const container = dom.window.document.querySelector('div')!;
  const writes: unknown[] = [];
  const context = { key: 'protect', sourcePath: 'post.md', onChange: (v: unknown) => writes.push(v), blur() {} };
  assert.equal(protectionControl(container, context, ['future']), undefined);
  protectionControl(container, context, []);
  const checkbox = container.querySelector<HTMLInputElement>('input[value="font_shuffle"]')!;
  assert.equal(checkbox.checked, false);
  assert.deepEqual(writes, []);
  checkbox.click();
  checkbox.click();
  assert.deepEqual(writes, [['font_shuffle'], []]);
  dom.window.close();
});
