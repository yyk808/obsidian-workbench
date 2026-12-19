import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { JSDOM } from 'jsdom';
import * as OTS from '@vitrified/typescript-opentimestamps';
import { unzipSync } from 'fflate';
import { ArchiveStore } from '../src/archives/store.ts';
import { makeBundle, offlineHtml, sha256, archiveId } from '../src/archives/model.ts';
import { stamp, refreshProof, readProof, type ProofTransport } from '../src/archives/proof.ts';
import { ArchivePublication, pruneArchivePayload } from '../src/archives/publish.ts';
import { viewerHtml, archiveZip } from '../src/archives/viewer.ts';
import { linkTargets } from '../src/link-cards/model.ts';

function fixture(text = 'first', url = 'https://example.com/article') {
  const document = new JSDOM(`<title>Archived page</title><h1>${text}</h1>`).window.document;
  return makeBundle({ url, finalUrl: url, title: 'Archived page', startedAt: '2026-10-08T01:00:00.000Z', finishedAt: '2026-10-08T01:00:01.000Z',
    generator: 'test', options: { waitMs: 1000, scroll: false }, environment: {}, redirects: [], status: 200, responseHeaders: {}, warnings: [] },
  { 'page.html': Buffer.from(offlineHtml(document)), 'screenshot.webp': Buffer.from('fixture-image'), 'content.txt': Buffer.from(text) });
}
async function temporary(fn: (store: ArchiveStore, root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-archive-test-'));
  const store = new ArchiveStore(path.join(root, 'archives')); await store.init();
  try { await fn(store, root); } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test('single-version replacement removes old files and refuses stale writes and late receipts', async () => temporary(async (store) => {
  const first = fixture(), second = fixture('second');
  await store.replace(first);
  await store.updateDisplay(first.manifest.id, { title: 'My title', note: 'note', publish: false });
  await store.replace(second, sha256(first.manifestBytes));
  assert.equal((await store.read(first.manifest.id)).files['content.txt'].toString(), 'second');
  assert.equal((await store.read(first.manifest.id)).display?.publish, false);
  assert.deepEqual(await fs.readdir(store.root), [first.manifest.id]);
  await assert.rejects(store.replace(first, sha256(first.manifestBytes)), /改变/);
  assert.equal(await store.updateProof(first.manifest.id, sha256(first.manifestBytes), undefined, { manifestHash: sha256(first.manifestBytes), state: 'confirmed', checkedAt: '' }), false);
  await fs.writeFile(path.join(store.folder(first.manifest.id), 'page.html'), 'modified');
  await assert.rejects(store.read(first.manifest.id), /完整性/);
  await store.replace(fixture('repaired'), sha256(second.manifestBytes));
  assert.equal((await store.read(first.manifest.id)).files['content.txt'].toString(), 'repaired');
}));

test('interrupted directory switch restores current archive and discards incomplete staging', async () => temporary(async (store) => {
  const bundle = fixture(); await store.replace(bundle);
  await fs.rename(store.folder(bundle.manifest.id), path.join(store.root, `.${bundle.manifest.id}.old`));
  await fs.mkdir(path.join(store.root, `.${bundle.manifest.id}.stage-interrupted`));
  const recovered = new ArchiveStore(store.root); await recovered.init();
  assert.equal((await recovered.read(bundle.manifest.id)).files['content.txt'].toString(), 'first');
  assert.deepEqual(await fs.readdir(store.root), [bundle.manifest.id]);
}));

test('offline saved document is inert, denies network and retains embedded images', () => {
  const dom = new JSDOM('<meta http-equiv="refresh" content="0;url=https://example.com"><script>window.changed=true</script><iframe src="https://example.com"></iframe><form action="https://example.com"><button>Submit</button></form><img src="data:image/png;base64,AA=="><img src="https://example.com/image"><a href="https://example.com">Live link</a>');
  const html = offlineHtml(dom.window.document), doc = new JSDOM(html).window.document;
  assert.equal(doc.querySelector('script,iframe,form,meta[http-equiv=refresh]'), null);
  assert.equal(doc.querySelectorAll('img[src]').length, 1);
  assert.match(doc.querySelector('meta[http-equiv]')!.getAttribute('content')!, /connect-src 'none'/);
  assert.equal(doc.querySelector('a')!.getAttribute('href'), null);
});

test('archive selection covers lists and tables without changing link-card conversion scope', () => {
  const source = '- [reference](https://example.com)\n\n| https://example.com/table |\n\n```js\nhttps://example.com/code\n```';
  assert.equal(linkTargets(source).length, 0);
  assert.equal(linkTargets(source, true).length, 2);
});

test('publication copies only referenced public snapshots with content-specific URLs and portable download', async () => temporary(async (store, root) => {
  const first = fixture(), hidden = fixture('hidden', 'https://example.com/private');
  hidden.display = { title: '', note: '', publish: false };
  await store.replace(first); await store.replace(hidden);
  const doc = new JSDOM(`<a href="${first.manifest.url}">First</a><a href="${first.manifest.url}">Again</a><a href="${hidden.manifest.url}">Private</a>`).window.document;
  const publication = new ArchivePublication(store, true); await publication.collect(doc.body);
  assert.equal(doc.querySelectorAll('.nw-archive-link').length, 2);
  assert.equal(publication.bundles.size, 1);
  assert.match(doc.querySelector('.nw-archive-link')!.getAttribute('href')!, new RegExp(sha256(first.manifestBytes)));
  const stage = path.join(root, 'site'); await fs.mkdir(stage); await publication.write(stage);
  const folder = path.join(stage, 'archives', first.manifest.id, sha256(first.manifestBytes));
  const zip = unzipSync(await fs.readFile(path.join(folder, 'archive.zip')));
  assert.equal(Buffer.from(zip['page.html']).toString(), first.files['page.html'].toString());
  assert.equal(Buffer.from(zip['manifest.json']).toString(), first.manifestBytes.toString());
  assert.match(await fs.readFile(path.join(folder, 'index.html'), 'utf8'), /sandbox=""/);
  await fs.writeFile(path.join(stage, 'article.html'), 'keep');
  await pruneArchivePayload(stage);
  assert.deepEqual(await fs.readdir(stage), ['article.html']);
}));

test('viewer escapes display metadata and ZIP preserves exact manifest bytes', () => {
  const bundle = fixture(); bundle.display = { title: '<b>title</b>', note: '<script>note</script>', publish: true };
  const doc = new JSDOM(viewerHtml(bundle, true)).window.document;
  assert.equal(doc.querySelector('h1')!.textContent, '<b>title</b>');
  assert.equal(doc.querySelector('h1 b'), null);
  assert.equal(doc.querySelectorAll('script').length, 1);
  assert.deepEqual(Buffer.from(unzipSync(archiveZip(bundle))['manifest.json']), bundle.manifestBytes);
});

test('timestamp receipt binds manifest and confirmation checks matching roots, headers and independent APIs', async () => {
  const bundle = fixture(); let commitment = Buffer.alloc(0);
  const encodeTree = (hash: Uint8Array, bitcoin = false) => {
    const timestamp: OTS.Timestamp = { version: 1, fileHash: { algorithm: 'sha256', value: hash }, tree: OTS.newTree() };
    const prefix = OTS.write(timestamp).length;
    timestamp.tree.leaves.add(bitcoin ? { type: 'bitcoin', height: 100 } : { type: 'pending', url: new URL('https://alice.btc.calendar.opentimestamps.org') });
    return OTS.write(timestamp).subarray(prefix);
  };
  let incorrectRoot = false;
  const transport: ProofTransport = async (url, body) => {
    if (url.endsWith('/digest')) { commitment = Buffer.from(body!); return encodeTree(commitment); }
    if (url.includes('/timestamp/')) return encodeTree(commitment, true);
    const header = Buffer.alloc(80); commitment.copy(header, 36); header.writeUInt32LE(1700000000, 68);
    if (incorrectRoot) header[36] ^= 1;
    const hash = Buffer.from(sha256(Buffer.from(sha256(header), 'hex')), 'hex').reverse().toString('hex');
    if (url.endsWith('/block-height/100')) return Buffer.from(hash);
    if (url.endsWith('/header')) return Buffer.from(header.toString('hex'));
    if (url.endsWith('/blocks/tip/height')) return Buffer.from('106');
    throw new Error('Unexpected URL');
  };
  const proof = await stamp(bundle.manifestBytes, transport);
  assert.equal(OTS.canUpgrade(readProof(proof, bundle.manifestBytes)), true);
  assert.throws(() => readProof(proof, fixture('changed').manifestBytes), /不属于/);
  const result = await refreshProof(bundle.manifestBytes, proof, transport);
  assert.equal(result.verification.state, 'confirmed');
  assert.equal(result.verification.provenBefore, '2023-11-14T22:13:20.000Z');
  assert.equal(OTS.canVerify(readProof(result.proof, bundle.manifestBytes)), true);
  incorrectRoot = true;
  assert.equal((await refreshProof(bundle.manifestBytes, proof, transport)).verification.state, 'unverified');
  assert.equal(archiveId(bundle.manifest.url), bundle.manifest.id);
});
