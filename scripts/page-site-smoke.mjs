import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
const modulePath = process.env.PLAYWRIGHT_MODULE || 'playwright';
const { chromium } = await import(modulePath.startsWith('/') ? pathToFileURL(modulePath).href : modulePath);
const publicRoot = resolve('../30 Release/32 Hugo/public');
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = pathname === '/native-page-test' ? resolve('test-results/pages/site.html') : resolve(publicRoot, '.' + pathname);
    if (pathname !== '/native-page-test' && !file.startsWith(publicRoot + sep)) throw new Error('Invalid path');
    const type = { '.css': 'text/css', '.js': 'text/javascript', '.woff': 'font/woff', '.woff2': 'font/woff2' }[extname(file)] || 'text/html';
    response.writeHead(200, { 'Content-Type': type }); response.end(await readFile(file));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 750 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/native-page-test`);
  await page.evaluate(() => window.NWPages.ready());
  const frame = page.frames()[1];
  await frame.locator('input').fill('3.6');
  assert.equal(await frame.locator('output').textContent(), '3.6');
  const foreground = await page.locator('.nw-page').evaluate(el => getComputedStyle(el).color);
  assert.equal(await frame.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim()), foreground);
  await page.emulateMedia({ media: 'print' });
  assert.notEqual(await page.locator('.nw-page-frame').evaluate(el => getComputedStyle(el).display), 'none');
  assert.deepEqual(errors, []);
  console.log('Published assets, native interaction, inherited site color, and print visibility passed.');
} finally { await browser.close(); server.close(); }
