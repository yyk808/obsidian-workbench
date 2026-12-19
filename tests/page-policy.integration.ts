import assert from 'node:assert/strict';
import { createHmac, timingSafeEqual, webcrypto } from 'node:crypto';
import { test } from 'node:test';
import { join } from 'node:path';
import { blogRoot } from './blog-fixture';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { pageShellPolicy } from '../src/pages/policy';
import { writingIndex } from '../src/writing-site';

// Workers extends SubtleCrypto with a timing-safe comparison.
Object.defineProperty(webcrypto.subtle, 'timingSafeEqual', { value: timingSafeEqual, configurable: true });
const bundle = await build({
  entryPoints: [join(blogRoot, 'src/worker.mjs')],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'current-runtime-policy', setup(builder) {
    builder.onResolve({ filter: /runtime-policy\.json$/ }, () => ({ path: 'policy', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: JSON.stringify({ contentSecurityPolicy: pageShellPolicy }), loader: 'json' }));
  } }]
});
const { default: worker } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const secret = 'test-only-session-secret';
const expiry = Math.floor(Date.now() / 1000) + 600;
const signature = createHmac('sha256', secret).update(`margin:${expiry}`).digest('hex');
const cookie = `nw_margin=${expiry}.${signature}`;
const pages = [
  { slug: 'plain', title: 'Plain', html: '<p>Plain article</p>' },
  { slug: 'interactive', title: 'Interactive', html: '<div data-nw-page-source="example"></div>' },
  { slug: 'older', title: 'Older export', html: '<p>Older article</p>', pagePolicy: "script-src 'none';" }
];
const env = {
  MARGIN_SESSION_KEY: secret,
  MARGIN_CONTENT: { get: async () => ({ version: 1, pages }) }
};

test('public and hidden pages share the publication policy regardless of article content', async () => {
  const dom = new JSDOM(writingIndex('Notes', []));
  const publicPolicy = dom.window.document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content');
  assert.equal(publicPolicy, pageShellPolicy);
  for (const slug of ['', ...pages.map(page => page.slug)]) {
    const response = await worker.fetch(new Request(`https://blog.test/__margin/01/${slug}`, { headers: { Cookie: cookie } }), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Security-Policy'), `${publicPolicy} frame-ancestors 'none';`);
    assert.match(response.headers.get('Cache-Control')!, /private, no-store/);
  }
  dom.window.close();
});

test('sharing the publication policy preserves hidden article access control', async () => {
  for (const Cookie of ['', 'nw_margin=invalid']) {
    const response = await worker.fetch(new Request('https://blog.test/__margin/01/plain', { headers: { Cookie } }), env);
    assert.equal(response.status, 404);
    assert.doesNotMatch(await response.text(), /Plain article/);
  }
});
