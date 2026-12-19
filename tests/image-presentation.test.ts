import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { App } from 'obsidian';
import { applyImagePresentation, imagePresentationApi, imagePresentationStyle, type CaptionSettings, type ImagePresentationApi } from '../src/image-presentation.ts';

const captions: CaptionSettings = {
  enabled: true, skipExtensions: 'icns, gif', fontSize: 'var(--font-smaller)', color: '#555',
  background: 'transparent', opacity: '1', marginTop: '4px', padding: '2px 4px',
  borderRadius: '0', fontStyle: 'italic', fontWeight: 'normal', textTransform: 'none',
  letterSpacing: 'normal', border: 'none', textAlign: 'center',
};

test('document snapshot carries image alignment, dimensions, wrapping and caption choices', () => {
  const doc = new JSDOM('<div><span class="image-embed" src="figure.svg"><img src="app://vault/figure.svg" alt="图一" width="480"></span><span class="image-embed" src="photo.gif"><img src="app://vault/photo.gif" alt="动画"></span><span class="image-embed" src="plain.svg"><img src="app://vault/plain.svg" alt="plain.svg"></span></div>').window.document;
  const root = doc.querySelector('div')!;
  const api: ImagePresentationApi = {
    version: 1, getCaptionSettings: () => captions,
    getImageLayout: (_note, src) => src.endsWith('figure.svg')
      ? { position: 'right', width: '320px', height: '180px', wrap: true } : null,
  };
  assert.equal(applyImagePresentation(root, 'note.md', api), captions);
  const embed = root.querySelector<HTMLElement>('.image-embed')!;
  assert.ok(embed.classList.contains('nw-image-position-right'));
  assert.ok(embed.classList.contains('nw-image-wrap'));
  assert.equal(embed.getAttribute('alt'), '图一');
  assert.equal(embed.style.getPropertyValue('--img-width'), '320px');
  assert.equal(embed.querySelector('img')?.style.width, '320px');
  assert.equal(embed.querySelector('img')?.style.height, '180px');
  assert.equal(root.querySelectorAll('.image-embed[alt]').length, 1);
});

test('explicit unaligned state defeats default centering and unsafe style values are omitted', () => {
  const doc = new JSDOM('<div><span class="image-embed" src="figure.svg"><img src="figure.svg" alt="Figure"></span></div>').window.document;
  const root = doc.querySelector('div')!;
  applyImagePresentation(root, 'note.md', {
    version: 1, getCaptionSettings: () => ({ ...captions, color: 'red; background:url(https://example.com)', textAlign: 'left' }),
    getImageLayout: () => ({ position: 'none', width: '320px', wrap: false }),
  });
  assert.ok(root.querySelector('.nw-image-position-none'));
  assert.equal(root.querySelector('img')?.style.width, '');
  const style = imagePresentationStyle({ ...captions, color: 'red; background:url(https://example.com)', textAlign: 'left' });
  assert.ok(style.includes('--image-converter-caption-align-items:flex-start'));
  assert.ok(!style.includes('url('));
});

test('workbench locates the owned image module without importing its implementation', () => {
  const api: ImagePresentationApi = { version: 1, getCaptionSettings: () => captions, getImageLayout: () => null };
  const app = { plugins: { plugins: { 'notes-images': { suiteApi: api } } } } as unknown as App;
  assert.equal(imagePresentationApi(app), api);
  assert.equal(imagePresentationApi({} as App), null);
});
