import { pan, zoomAtCenter } from '../modules/appearance/banners/src/Crop.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { bannerFromFrontmatter, bannerLink, insertBanner, removeLiveBanners } from '../src/banner.ts';

test('banner metadata preserves the image, crop position and optional icon', () => {
  assert.equal(bannerFromFrontmatter({ title: 'No banner' }), null);
  assert.deepEqual(bannerFromFrontmatter({ banner: ' ![[00 Assets/cover.png|wide]] ', banner_x: '0.25', banner_y: 2, banner_icon: '🌙' }), {
    source: '![[00 Assets/cover.png|wide]]', x: 0.25, y: 1, icon: '🌙'
  });
  assert.deepEqual(bannerFromFrontmatter({ banner: 'https://example.com/cover.jpg', banner_x: 'invalid' }), {
    source: 'https://example.com/cover.jpg', x: 0.5, y: 0.5
  });
  assert.equal(bannerLink('![[cover.png|wide]]'), 'cover.png');
  assert.equal(bannerLink('[[cover.png]]'), 'cover.png');
  assert.equal(bannerLink('https://example.com/cover.png#pic_center'), 'https://example.com/cover.png#pic_center');
});

test('banner appears before the article title and treats the icon as text', () => {
  const view = new JSDOM('<div class="nw-document"><h1>Title</h1></div>').window.document.querySelector<HTMLElement>('.nw-document')!;
  insertBanner(view, { source: 'cover.jpg', x: 0.25, y: 0.75, icon: '<script>alert(1)</script>' }, 'data:image/jpeg;base64,AAAA');
  assert.equal(view.firstElementChild?.className, 'nw-banner');
  assert.equal(view.querySelector('img')?.style.objectPosition, '25% 75%');
  assert.equal(view.querySelector('img')?.getAttribute('alt'), '');
  assert.equal(view.querySelector('.nw-banner-icon')?.textContent, '<script>alert(1)</script>');
  assert.equal(view.querySelector('script'), null);
});

test('live plugin banners are removed before making a portable article', () => {
  const view = new JSDOM('<div class="obsidian-banner-wrapper has-banner-icon"><div class="obsidian-banner"><img src="https://example.com/cover.jpg"></div><span class="obsidian-banner-icon">🌙</span><h1>Title</h1></div>').window.document.querySelector<HTMLElement>('div')!;
  removeLiveBanners(view);
  assert.equal(view.querySelector('img, .obsidian-banner-icon'), null);
  assert.equal(view.querySelector('h1')?.textContent, 'Title');
  assert.equal(view.classList.contains('obsidian-banner-wrapper'), false);
});

test('zoom and pan use the overflow of the scaled cover, including both axes', () => {
  const frame = { width: 800, height: 250, naturalWidth: 1600, naturalHeight: 1000 };
  const initial = { x: .5, y: .25, zoom: 1 };
  assert.deepEqual(pan(initial, frame, 80, -25), { x: .5, y: .35, zoom: 1 });
  const zoomed = zoomAtCenter(initial, frame, 2);
  assert.deepEqual(zoomed, { x: .5, y: .33333, zoom: 2 });
  assert.deepEqual(pan(zoomed, frame, -80, 75), { x: .6, y: .23333, zoom: 2 });
  assert.deepEqual(pan(zoomed, frame, -900, 900), { x: 1, y: 0, zoom: 2 });
  assert.deepEqual(zoomAtCenter(zoomed, frame, 0), initial);
  assert.equal(zoomAtCenter(initial, frame, 9).zoom, 4);
  assert.deepEqual(pan(initial, { ...frame, naturalHeight: 250 }, 80, 30), { ...initial, x: .4 });
});

test('export and remote build use the same origin for positioning and zoom', () => {
  const meta = { banner: 'cover.jpg', banner_y: .25, banner_zoom: 2 };
  const banner = bannerFromFrontmatter(meta)!;
  const view = new JSDOM('<main/>').window.document.querySelector('main')!;
  insertBanner(view, banner, banner.source);
  const { style } = view.querySelector('img')!;
  assert.equal(style.objectPosition, '50% 25%');
  assert.equal(style.transformOrigin, style.objectPosition);
  assert.equal(style.transform, 'scale(2)');
  assert.equal(bannerFromFrontmatter({ ...meta, banner_zoom: 'bad' })?.zoom, undefined);
});
