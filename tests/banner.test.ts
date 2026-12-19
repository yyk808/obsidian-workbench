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
