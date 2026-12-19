import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { availableTags, booleanChoices, channelChoices, tagHistory } from '../src/properties/model.ts';
import { choiceControl } from '../src/properties/controls.ts';
import { compatibleRegistry, patchPropertyWidgets, type PropertyContext, type PropertyRegistry, type PropertyWidget } from '../src/properties/native.ts';
import { isPublished, writingChannel } from '../src/domain.ts';

function fixture() {
  const dom = new JSDOM('<div id="property"></div>');
  const host = dom.window.document.getElementById('property')!;
  const writes: unknown[] = [];
  const context: PropertyContext = { key: 'publish', sourcePath: 'note.md', onChange: value => writes.push(value), blur: () => {} };
  return { dom, host, context, writes };
}

test('legacy strings remain unpublished until an explicit dropdown selection writes a boolean', () => {
  const { dom, host, context, writes } = fixture();
  const control = choiceControl(host, context, 'boolean', booleanChoices('true'));
  assert.deepEqual(writes, []);
  assert.equal(isPublished({ publish: 'true' }), false);
  const select = host.querySelector('select')!;
  assert.equal(select.value, 'current');
  assert.equal(select.selectedOptions[0].disabled, true);
  control.focus();
  select.value = 'true';
  select.dispatchEvent(new dom.window.Event('change'));
  assert.deepEqual(writes, [true]);
  assert.equal(isPublished({ publish: writes[0] }), true);
  select.value = 'false';
  select.dispatchEvent(new dom.window.Event('change'));
  select.value = 'unset';
  select.dispatchEvent(new dom.window.Event('change'));
  assert.deepEqual(writes, [true, false, null]);
});

test('channel choices use only publisher-supported values and preserve an invalid current value', () => {
  const choices = channelChoices(['legacy']);
  assert.equal(choices.selected, 'current');
  assert.deepEqual(choices.choices[0].value, ['legacy']);
  for (const item of choices.choices.filter(item => !item.disabled)) assert.doesNotThrow(() => writingChannel(item.value));
  assert.equal(channelChoices('').selected, 'unset');
  assert.equal(channelChoices('hidden').selected, 'hidden');
});

test('tag history combines inline and frontmatter tags, deduplicates casing, and excludes selected tags', () => {
  const history = tagHistory([['#ML', 'ml', '#ML/Attention'], ['#ml', '#Obsidian']]);
  assert.deepEqual(history[0], { tag: 'ML', count: 2 });
  assert.equal(history.length, 3);
  assert.deepEqual(availableTags(history, ['#mL'], '#ml').map(item => item.tag), ['ML/Attention']);
});

test('registry adapter rejects changed native signatures', () => {
  assert.equal(compatibleRegistry(undefined), false);
  assert.equal(compatibleRegistry({ registeredTypeWidgets: {}, properties: {}, trigger() {} }), false);
});

test('wrapping keeps native type identity, passes through other fields, and restores on unload', () => {
  const { host, context } = fixture();
  let nativeCalls = 0;
  const nativeControl = { focus() {} };
  const widget: PropertyWidget = { type: 'text', render(_host, _value, _context) { nativeCalls++; assert.equal(this, widget); return nativeControl; } };
  const original = widget.render;
  const registry: PropertyRegistry = { registeredTypeWidgets: { text: widget }, properties: {}, trigger() {} };
  const restore = patchPropertyWidgets(registry, (_widget, _original, container, value, ctx) =>
    ctx.key === 'publish' ? choiceControl(container, ctx, 'boolean', booleanChoices(value)) : undefined,
  error => { throw error; });
  assert.equal(registry.registeredTypeWidgets.text, widget);
  widget.render(host, false, context);
  assert.ok(host.querySelector('select'));
  assert.equal(widget.render(host, 'plain', { ...context, key: 'title' }), nativeControl);
  assert.equal(nativeCalls, 1);
  restore();
  assert.equal(widget.render, original);
});

test('unload does not overwrite a later plugin wrapper and disables our code in its chain', () => {
  const { host, context } = fixture();
  let enhanced = 0;
  let later = 0;
  const widget: PropertyWidget = { type: 'text', render() { return { focus() {} }; } };
  const registry: PropertyRegistry = { registeredTypeWidgets: { text: widget }, properties: {}, trigger() {} };
  const restore = patchPropertyWidgets(registry, () => { enhanced++; return { focus() {} }; }, () => {});
  const wrapped = widget.render;
  const laterWrapper: PropertyWidget['render'] = function(container, value, ctx) { later++; return wrapped.call(widget, container, value, ctx); };
  widget.render = laterWrapper;
  restore();
  widget.render(host, null, context);
  assert.equal(widget.render, laterWrapper);
  assert.equal(enhanced, 0);
  assert.equal(later, 1);
});

test('an enhancement failure returns a usable native editor without saving a value', () => {
  const { host, context, writes } = fixture();
  const failures: unknown[] = [];
  const widget: PropertyWidget = { type: 'text', render(container) { container.textContent = 'native'; return { focus() {} }; } };
  const registry: PropertyRegistry = { registeredTypeWidgets: { text: widget }, properties: {}, trigger() {} };
  patchPropertyWidgets(registry, (_widget, _original, container) => { container.textContent = 'partial'; throw new Error('changed API'); }, error => failures.push(error));
  widget.render(host, 'true', context);
  assert.equal(host.textContent, 'native');
  assert.equal(failures.length, 1);
  assert.deepEqual(writes, []);
});
