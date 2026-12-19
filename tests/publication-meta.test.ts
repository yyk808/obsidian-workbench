import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicLayout, publicationMeta, variableStyle } from '../src/publication-meta';
import { publicCaptions, imagePresentationStyle } from '../src/image-presentation';
import { DEFAULT_SETTINGS } from '../src/settings';

test('local and remote metadata share date fallback, title limits and a closed set of fields', () => {
  const fields = publicationMeta({ date: 'invalid', category: 'x'.repeat(40), summary: 'y'.repeat(200), private: 'internal' }, 0);
  assert.deepEqual(fields, { date: '1970-01-01', category: 'x'.repeat(32), description: 'y'.repeat(180) });
  const layout = publicLayout({ ...DEFAULT_SETTINGS, documentWidth: 840, centerImages: false });
  assert.equal(layout.centerImages, false);
  assert.ok(!('siteFolder' in layout));
  assert.equal(variableStyle(layout), '--nw-width:840px;--nw-font-size:17px;--nw-line-height:1.75;');
  assert.deepEqual(publicLayout({ fontSize: Infinity }), publicLayout(DEFAULT_SETTINGS));
});

test('only validated caption settings can reach a remote stylesheet', () => {
  const captions = publicCaptions({ enabled: true, color: 'red;display:none', fontSize: '12px', skipExtensions: 'png,/Users/test' });
  assert.equal(captions?.skipExtensions, 'png');
  assert.match(imagePresentationStyle(captions), /font-size:12px/);
  assert.doesNotMatch(imagePresentationStyle(captions), /display|Users/);
  assert.equal(publicCaptions(null), null);
});
