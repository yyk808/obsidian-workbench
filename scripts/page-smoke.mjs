/** Browser checks for the real page runtime, including exported HTML and printing. */
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const playwright = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(playwright.startsWith('/') ? pathToFileURL(playwright).href : playwright);
const bundle = await build({ entryPoints: ['src/pages/index.ts'], bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'text', '.html': 'text', '.txt': 'text' } });
const { documentBootScript, pageShellPolicy } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const escape = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const template = await readFile('../00 Assets/03 Templates/交互·原生页面.md', 'utf8');
const source = template.replace(/^```nw-page\n/, '').replace(/```\s*$/, '') + `
<div class="nav nav-pills" role="tablist" aria-label="测试标签">
<button class="nav-link" id="tab-a" role="tab" aria-controls="panel-a" aria-selected="true">第一项</button>
<button class="nav-link" id="tab-b" role="tab" aria-controls="panel-b">第二项</button></div>
<div id="panel-a" role="tabpanel">默认内容</div><div id="panel-b" role="tabpanel" hidden>第二项内容</div>
<button class="btn" data-tooltip="提示框测试"><i data-lucide="check"></i>检查</button>
<canvas width="200" height="40" aria-label="Canvas 测试"></canvas>
<script>
window.themeEvents=0;window.addEventListener('nw:themechange',()=>window.themeEvents++);
NWPage.waitUntil(new Promise(resolve=>setTimeout(()=>{
const ctx=document.querySelector('canvas').getContext('2d');ctx.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--primary');ctx.fillRect(0,0,200,40);resolve();},100)));
</script>`;
const hostCss = await readFile('src/widgets.css', 'utf8');
const shell = fragment => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${escape(pageShellPolicy)}"><style>
body{--background-primary:#faf9f6;--background-secondary:#ebe9e4;--text-normal:#232320;--text-muted:#66665f;--background-modifier-border:#cccac2;--interactive-accent:#8f4b31;--font-interface:system-ui;margin:24px;font:18px system-ui}
body.theme-dark{--background-primary:#202322;--background-secondary:#303330;--text-normal:#e9eee9;--text-muted:#b4b8b4;--interactive-accent:#ddac81;background:#202322}
@media print{iframe{display:none!important}}
${hostCss}</style><script>${documentBootScript().replace(/<\/script/gi, '<\\/script')}</script><body class="notes-workbench theme-light"><main>${fragment}</main></body>`;
const marker = html => `<div class="nw-widget nw-page" data-nw-widget="page" data-nw-page-source="${escape(html)}"></div>`;
await mkdir('test-results/pages', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**', route => route.abort()); // Shared controls must work offline.
  await page.setContent(shell(marker(source) + marker(source)), { waitUntil: 'load' });
  await page.evaluate(() => window.NWPages.ready());
  assert.ok(page.frames().length > 1, JSON.stringify(errors));
  const frame = page.frames()[1];
  assert.equal(await frame.locator('output').textContent(), '2.0');
  const before = await frame.locator('#wave-demo path').getAttribute('d');
  await frame.locator('input[type="range"]').fill('4');
  assert.equal(await frame.locator('output').textContent(), '4.0');
  assert.notEqual(await frame.locator('#wave-demo path').getAttribute('d'), before);
  assert.equal(await page.frames()[2].locator('output').textContent(), '2.0');
  await frame.locator('#tab-b').click();
  assert.equal(await frame.locator('#panel-b').isVisible(), true);
  assert.equal(await frame.locator('#panel-a').isVisible(), false);
  await frame.locator('[data-tooltip]').hover();
  await frame.locator('[role="tooltip"]').waitFor({ state: 'visible' });
  assert.equal(await frame.locator('[data-lucide="check"]').evaluate(el => el.tagName.toLowerCase()), 'svg');
  const boundary = await frame.evaluate(() => {
    let parentBlocked = false; try { void parent.document.body; } catch { parentBlocked = true; }
    return { parentBlocked, node: typeof require, openai: typeof window.openai, canvas: document.querySelector('canvas').getContext('2d').getImageData(0, 0, 1, 1).data[3] };
  });
  assert.deepEqual(boundary, { parentBlocked: true, node: 'undefined', openai: 'undefined', canvas: 255 });
  const foreground = await frame.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--foreground'));
  await page.evaluate(() => { document.body.classList.replace('theme-light', 'theme-dark'); });
  await frame.waitForFunction(() => window.themeEvents > 0);
  assert.notEqual(await frame.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--foreground')), foreground);
  await page.screenshot({ path: 'test-results/pages/dark.png', fullPage: true });
  await page.evaluate(() => { document.body.classList.replace('theme-dark', 'theme-light'); });
  await page.setViewportSize({ width: 360, height: 800 });
  await frame.waitForFunction(() => document.querySelector('svg').getBoundingClientRect().width < 360);
  assert.equal(await frame.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: 'test-results/pages/narrow.png', fullPage: true });
  await page.setViewportSize({ width: 800, height: 800 });
  await page.mouse.move(0, 0);
  await page.evaluate(() => window.NWPages.preparePrint());
  await page.pdf({ path: 'test-results/pages/native-pages.pdf', format: 'A4', printBackground: true });
  await page.evaluate(() => { document.querySelector('main').replaceChildren(); });
  await page.waitForFunction(() => document.querySelectorAll('iframe').length === 0);
  // Runtime errors are visible and stop a PDF export from silently printing blank output.
  await page.evaluate(html => { const root = document.createElement('div'); root.dataset.nwPageSource = html; document.querySelector('main').append(root); window.NWPages.mount(root); }, '<script>throw new Error("page-test-failure")</script>');
  await page.locator('[data-nw-page-status="error"]').waitFor();
  assert.match(await page.locator('.nw-page-status').textContent(), /page-test-failure/);
  assert.equal(await page.evaluate(() => window.NWPages.ready().then(() => false, () => true)), true);
  assert.deepEqual(errors.filter(message => !message.includes('page-test-failure')), []);
  if (process.env.PAGE_TEST_CDN === '1') {
    await page.unroute('https://**');
    const calendar = await readFile('src/pages/assets/calendar.js.txt', 'utf8');
    assert.ok(calendar.length > 0);
    const external = `<script src="https://cdn.jsdelivr.net/npm/d3@7.9.0/dist/d3.min.js"></script>
      <output id="d3-result"></output>
      <viz-calendar interactive date="2026-09-29" start="09:00" end="10:00" events='[{"title":"Native event","start":"09:00","end":"09:30"}]'></viz-calendar>
      <output id="selection"></output>
      <div class="viz-carousel"><section data-variant="A">A</section><section data-variant="B" hidden>B</section></div>
      <script>document.getElementById('d3-result').value=d3.scaleLinear([0,10],[0,100])(4);document.querySelector('viz-calendar').addEventListener('eventselect',e=>document.getElementById('selection').value=e.detail.event.title)</script>`;
    await page.setContent(shell(marker(external)), { waitUntil: 'load' });
    await page.evaluate(() => window.NWPages.ready());
    const live = page.frames()[1];
    assert.equal(await live.locator('#d3-result').textContent(), '40');
    await live.getByRole('button', { name: /Native event/ }).click();
    assert.equal(await live.locator('#selection').textContent(), 'Native event');
    await live.locator('.viz-carousel-next').click();
    assert.equal(await live.locator('.viz-carousel').getAttribute('data-active-variant'), 'B');
  }
  await writeFile('test-results/pages/report.json', JSON.stringify({ offlineControls: true, slider: true, independentPages: true, tabs: true, tooltip: true, lucide: true, canvas: true, theme: true, narrow: true, sandbox: true, exportReadiness: true, errorReporting: true }, null, 2));
  console.log('Native page browser checks passed.');
} finally { await browser.close(); }
