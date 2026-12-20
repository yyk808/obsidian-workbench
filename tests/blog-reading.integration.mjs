import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { blogRoot, renderTabs } from './blog-fixture.ts';
import { JSDOM } from 'jsdom';

const theme = join(blogRoot, 'themes/geometry-notes/static/js');
const reader = await readFile(join(theme, 'reader.js'), 'utf8');
const site = await readFile(join(theme, 'site.js'), 'utf8');
// Flush navigation promises and the animation frame that restores scroll position.
const settle = async w => {
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => w.requestAnimationFrame(resolve));
};
function shell(body, channel = '', article = false) {
  return `<html><head><title>测试</title></head><body data-channel="${channel}" data-art="geometry" class="${article ? 'nw-site-article' : ''}"><div class="site-shell"><aside class="site-sidebar"><p class="sidebar-title">文稿</p></aside><div class="site-main"><header class="site-header"></header><main id="main">${body}</main></div></div></body></html>`;
}
const rows = [['RoPE','2026-09-24','人工智能'],['旧笔记','2026-09-01','人工智能'],['Rust','2026-09-10','系统']].map(([title,date,topic],i)=>`<li class="entry" data-channel="tech" data-topic="${topic}" data-date="${date}" data-search="${title} ${topic}"><a class="entry-link" href="/writing/post-${i}.html"><h2>${title}</h2></a></li>`).join('');
const archive = shell(`<h1>文稿</h1><input id="writing-search"><select id="writing-sort"><option value="newest">最新发布</option><option value="oldest">最早发布</option></select><select id="writing-topic"><option value="">全部主题</option><option>人工智能</option><option>系统</option></select><span class="search-status"></span><ol data-search-list>${rows}</ol><p class="archive-empty" hidden></p><p class="search-empty" hidden></p><button data-clear-search>清除筛选</button>`, 'tech');
const article = shell(`<div class="reader-toolbar"><a data-back-list href="/writing/tech/">← 返回技术</a></div><div class="reader-layout"><article class="article-main"><div class="nw-document"><header class="nw-article-header"><h1 class="nw-article-title">RoPE</h1><div class="article-metadata"><time>2026.09.24</time><span data-reading-time></span></div></header><p>正文从普通段落开始。</p><div class="el-h1"><h1>正文标题</h1></div><h2 id="existing">保留锚点</h2><h3>细节</h3><pre><code>const x = 1;</code></pre></div></article><aside class="reader-toc" hidden></aside></div>`, 'tech', true);
function browser(initial = archive, url = 'https://blog.test/writing/') {
  const dom = new JSDOM(initial, {url, runScripts:'outside-only', pretendToBeVisual:true});
  const w = dom.window;
  w.matchMedia = () => ({matches:true, addEventListener(){}, removeEventListener(){}});
  w.ResizeObserver = class { observe() {} disconnect() {} };
  w.scrollTo = ({top}) => { w.scrollY = top; };
  w.HTMLElement.prototype.scrollIntoView = function() {};
  w.fetch = async path => ({ok:true, text:async () => path === '/' ? shell('<h1>首页</h1><a href="/writing/post-0.html">RoPE</a>') : path.includes('post-') ? article : archive});
  w.eval(reader); w.eval(site);
  return dom;
}
function change(w, selector, value, event = 'change') {
  const el = w.document.querySelector(selector); el.value = value; el.dispatchEvent(new w.Event(event, {bubbles:true}));
}

test('blog archive normalizes search, combines topic/sort, and restores the originating list', async () => {
  const dom = browser(); const w = dom.window, d = w.document;
  change(w,'#writing-topic','人工智能'); change(w,'#writing-sort','oldest');
  assert.deepEqual([...d.querySelectorAll('.entry:not([hidden]) h2')].map(e=>e.textContent), ['旧笔记','RoPE']);
  change(w,'#writing-search','ＲｏＰＥ','input');
  assert.equal(d.querySelector('.search-status').textContent,'找到 1 篇');
  w.scrollY=240; d.querySelector('.entry:not([hidden]) a').click(); await settle(w);
  assert.equal(d.querySelector('[data-back-list]').getAttribute('href'),'/writing/');
  assert.equal(d.querySelector('[data-back-list]').textContent,'← 返回文稿');
  d.querySelector('[data-back-list]').click(); await settle(w);
  assert.equal(d.querySelector('#writing-search').value,'ＲｏＰＥ');
  assert.equal(d.querySelector('#writing-topic').value,'人工智能');
  assert.equal(d.querySelector('#writing-sort').value,'oldest');
  assert.equal(w.scrollY,240);
  // Opening the same article from home must not reuse an unrelated archive.
  w.history.pushState({},'', '/'); w.dispatchEvent(new w.PopStateEvent('popstate')); await settle(w);
  d.querySelector('main a').click(); await settle(w);
  assert.equal(d.querySelector('[data-back-list]').getAttribute('href'),'/writing/tech/');
  dom.window.close();
});

test('archive pickers commit a choice, dismiss without changing it, and reset with search', () => {
  const dom = browser();
  try {
    const w = dom.window, d = w.document;
    const sort = d.querySelector('#writing-sort'), topic = d.querySelector('#writing-topic');
    const press = key => sort.dispatchEvent(new w.KeyboardEvent('keydown', {key, bubbles:true}));
    assert.equal(d.querySelector('select'), null);
    assert.equal(sort.getAttribute('role'), 'combobox');
    sort.click();
    press('End');
    assert.equal(d.getElementById(sort.getAttribute('aria-activedescendant')).textContent, '最早发布');
    press('Escape');
    assert.equal(sort.value, 'newest');
    assert.equal(sort.getAttribute('aria-expanded'), 'false');
    sort.click(); press('ArrowDown'); press('Enter');
    assert.equal(sort.textContent, '最早发布');
    assert.equal(d.querySelector('[data-search-list] h2').textContent, '旧笔记');
    sort.click(); topic.click();
    assert.equal(d.querySelectorAll('[role=listbox]:not([hidden])').length, 1);
    d.querySelector('#writing-topic-options li:last-child').click();
    assert.equal(topic.textContent, '系统');
    assert.equal(d.querySelector('#writing-topic-options [aria-selected=true]').textContent, '系统');
    assert.equal(d.querySelectorAll('.entry:not([hidden])').length, 1);
    topic.click(); d.querySelector('h1').click();
    assert.equal(topic.getAttribute('aria-expanded'), 'false');
    change(w, '#writing-search', 'no match', 'input');
    d.querySelector('[data-clear-search]').click();
    assert.equal(topic.textContent, '全部主题');
    assert.equal(sort.textContent, '最早发布');
    assert.equal(d.querySelectorAll('.entry:not([hidden])').length, 3);
  } finally {
    dom.window.close();
  }
});

test('blog empty results recover, while the hidden entry phrase is never stored as search state', () => {
  const dom=browser();const w=dom.window,d=w.document;
  change(w,'#writing-search','missing','input'); assert.equal(d.querySelector('.search-empty').hidden,false);
  d.querySelector('[data-clear-search]').click(); assert.equal(d.querySelectorAll('.entry:not([hidden])').length,3);
  // Use an invalid phrase with the same shape; prevent any authentication success.
  w.fetch=async()=>({ok:false}); change(w,'#writing-search','0000/EXAMPLE/00','input');
  assert.equal(JSON.parse(w.sessionStorage.getItem('neon:writing:/writing')).query,'');
  dom.window.close();
});

test('reader builds hierarchical TOC, copies original code, and cleans up repeated mounts', async () => {
  const dom=browser(article,'https://blog.test/writing/post-0');const w=dom.window,d=w.document;
  let copied=''; Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});
  assert.equal(d.querySelector('.reader-toc nav a').textContent,'正文标题');
  assert.equal(d.querySelectorAll('.reader-toc nav a')[1].hash,'#existing');
  assert.equal(d.querySelectorAll('.reader-toc nav a')[2].dataset.level,'3');
  assert.equal(d.querySelector('.nw-document > :first-child').className,'nw-article-header');
  assert.equal(d.querySelector('.nw-article-header .article-metadata time').textContent,'2026.09.24');
  assert.equal(d.querySelector('.nw-document > p + .el-h1 h1').textContent,'正文标题');
  w.NWReader.mount(d.querySelector('main')); d.querySelector('.code-copy').click(); await settle(w);
  assert.equal(copied,'const x = 1;'); assert.equal(d.querySelectorAll('.code-copy').length,1);
  assert.equal(d.querySelectorAll('.reading-progress').length,1); assert.equal(d.querySelectorAll('.reader-announcement').length,1);
  w.NWReader.dispose(); assert.equal(d.querySelector('.reading-progress'),null);assert.equal(d.querySelector('.code-copy'),null);
  dom.window.close();
});

test('a short article with no section headings does not get an empty TOC', () => {
  const dom=browser(article.replace('<div class="el-h1"><h1>正文标题</h1></div><h2 id="existing">保留锚点</h2><h3>细节</h3>',''),'https://blog.test/writing/short');
  assert.equal(dom.window.document.querySelector('.reader-toc').hidden,true);
  assert.equal(dom.window.document.querySelector('.reader-layout').classList.contains('has-toc'),false);
  dom.window.close();
});

test('all primary tabs reuse the page cache, including a direct visit to About', async () => {
  const paths = ['/', '/writing/essay/', '/writing/tech/', '/cv/'];
  const html = await renderTabs(paths);
  const dom = browser(html.get('/cv/'), 'https://blog.test/cv/');
  try {
    const w = dom.window, d = w.document;
    const requests = [];
    w.fetch = async path => {
      requests.push(path);
      return { ok: html.has(path), text: async () => html.get(path) };
    };
    for (const path of [...paths, ...paths]) {
      d.querySelector('.site-nav a[href="' + path + '"]').click();
      await settle(w);
      assert.equal(w.location.pathname, path);
      assert.deepEqual([...d.querySelectorAll('.site-nav [aria-current]')].map(el => el.pathname), [path]);
      assert.equal(d.querySelector('.archive-channels'), null);
      assert.equal(d.querySelector('.section-identity').hasAttribute('inert'), path === '/cv/');
      assert.equal(Boolean(d.querySelector('.profile-identity:not([inert])')), path === '/cv/');
    }
    assert.deepEqual(requests, paths.slice(0, -1));
  } finally {
    dom.window.close();
  }
});
