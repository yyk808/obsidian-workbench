import test from 'node:test';
import assert from 'node:assert/strict';
import { assetId, currentRemote, emptyState, placeholder, providers, validImageUrl, type AssetInput, type Host, type HostingState } from '../shared/image-hosting/model';
import { HostingService, type HostingDependencies } from '../shared/image-hosting/service';
import { checkImage, uploadedUrl, uploadRequest, type HttpResponse } from '../shared/image-hosting/providers';
import { runSteps, type PublicationBridge } from '../modules/workflow/actions/src/runner';
import { parseActions } from '../modules/workflow/actions/src/config';

const input = (index = 1, owner = 'article.md'): AssetInput => ({ bytes: Uint8Array.from([137,80,78,71,13,10,26,10,index]), name: `image-${index}.png`, mime: 'image/png', sourcePath: `images/${index}.png`, owner });
const host = (provider: 'imgbb' | 'freeimage'): Host => ({ id: provider, name: provider, provider, enabled: true, verifiedAt: 1 });
function fixture(overrides: Partial<HostingDependencies> = {}) {
  const state = emptyState(); state.hosts = [host('imgbb'), host('freeimage')];
  const cache = new Map<string, Uint8Array>(), uploads: string[] = [];
  let saved: HostingState = structuredClone(state), checks = 0;
  const service = new HostingService(state, {
    save: async value => { saved = structuredClone(value); },
    cache: async (id, bytes) => { cache.set(id, bytes.slice()); },
    read: async id => { if (!cache.has(id)) throw new Error('missing'); return cache.get(id)!; },
    hasKey: () => true,
    upload: async (target, bytes) => { uploads.push(target.id); return `https://${target.provider === 'imgbb' ? 'i.ibb.co' : 'iili.io'}/${assetId(bytes)}.png`; },
    check: async () => { checks++; return { health: 'ok' }; }, ...overrides,
  });
  return { service, state, cache, uploads, saved: () => saved, checks: () => checks };
}

test('local generation persists recoverable bytes without any network calls', async () => {
  const f = fixture(); const result = await f.service.resolve([input()], false);
  assert.equal(result.pending, 1); assert.equal(result.urls[assetId(input().bytes)], placeholder(assetId(input().bytes)));
  assert.equal(f.uploads.length, 0); assert.equal(f.checks(), 0);
  assert.deepEqual(f.cache.get(assetId(input().bytes)), input().bytes);
});

test('new images alternate shuffled hosts; unchanged and cross-article images reuse links', async () => {
  const f = fixture(), inputs = Array.from({ length: 6 }, (_, i) => input(i));
  const first = await f.service.resolve(inputs, true);
  assert.equal(f.uploads.filter(value => value === 'imgbb').length, 3);
  assert.equal(f.uploads.filter(value => value === 'freeimage').length, 3);
  for (let i = 0; i < 6; i += 2) assert.notEqual(f.uploads[i], f.uploads[i + 1]);
  const second = await f.service.resolve([...inputs, input(0, 'second.md')], true);
  assert.deepEqual(second.urls, first.urls); assert.equal(second.reused, 6); assert.equal(f.uploads.length, 6);
  assert.equal(f.checks(), 6);
  assert.equal(second.usages.length, 7);
});

test('moving an image preserves its link, editing creates a new version without deleting old bytes', async () => {
  const f = fixture(); await f.service.resolve([input()], true);
  await f.service.rename('images', 'assets'); await f.service.rename('article.md', 'renamed.md');
  const original = f.state.assets[assetId(input().bytes)];
  assert.deepEqual(original.paths, ['assets/1.png']); assert.deepEqual(original.owners, ['renamed.md']);
  const edited = { ...input(2), sourcePath: 'assets/1.png' };
  await f.service.resolve([edited], true);
  assert.equal(Object.keys(f.state.assets).length, 2); assert.equal(f.cache.size, 2);
  assert.ok(currentRemote(original));
});

test('upload records survive partial failure and successful uploads are reused on retry', async () => {
  let rejectSecond = true, uploads = 0;
  const f = fixture({ upload: async (_host, bytes) => {
    uploads++; if (rejectSecond && bytes.at(-1) === 2) throw new Error('temporary upload failure');
    return `https://i.ibb.co/${assetId(bytes)}.png`;
  } });
  await assert.rejects(f.service.resolve([input(1), input(2)], true), /没有可用/);
  assert.ok(currentRemote(f.saved().assets[assetId(input(1).bytes)]));
  const before = uploads; rejectSecond = false;
  const retried = await f.service.resolve([input(1), input(2)], true);
  assert.equal(retried.reused, 1); assert.equal(uploads, before + 1);
});

test('repair switches only the selected asset and publication remains old until deployment succeeds', async () => {
  const f = fixture(); const resolved = await f.service.resolve([input(1), input(1, 'also.md'), input(2)], true);
  const ticket = await f.service.prepare('blog', resolved.usages);
  assert.deepEqual(f.state.published, {});
  await assert.rejects(f.service.complete('blog', 'wrong'), /记录已经变化/);
  await f.service.complete('blog', ticket);
  const id = assetId(input(1).bytes), old = currentRemote(f.state.assets[id])!;
  await f.service.repair([id], () => {}, true);
  const replacement = currentRemote(f.state.assets[id])!;
  assert.notEqual(replacement.hostId, old.hostId);
  assert.equal(f.service.usages().filter(usage => usage.assetId === id && usage.url === old.url).length, 2);
  assert.equal(f.state.assets[id].remotes.length, 2);
  assert.equal(f.state.assets[assetId(input(2).bytes)].remotes.length, 1);
  const next = await f.service.resolve([input(1), input(1, 'also.md')], true);
  await f.service.complete('blog', await f.service.prepare('blog', next.usages));
  assert.equal(f.service.usages().length, 2); assert.ok(f.service.usages().every(usage => usage.url === replacement.url));
});

test('disabled host retains old links; failed migration keeps the active address', async () => {
  const f = fixture(); await f.service.resolve([input()], true);
  const asset = f.state.assets[assetId(input().bytes)], original = currentRemote(asset)!;
  for (const target of f.state.hosts) target.enabled = false;
  assert.equal((await f.service.resolve([input()], true)).reused, 1);
  await assert.rejects(f.service.repair([asset.id], () => {}, true), /其他/);
  assert.equal(currentRemote(asset)?.url, original.url);
});

test('unsupported files fail before uploads; known unhealthy links block publishing', async () => {
  const f = fixture();
  await assert.rejects(f.service.resolve([input(), { ...input(2), bytes: new TextEncoder().encode('%PDF-1.7') }], true), /不是图床支持/);
  assert.equal(f.uploads.length, 0);
  let healthy = true;
  const g = fixture({ check: async () => healthy ? { health: 'ok' } : { health: 'suspect' } });
  await g.service.resolve([input()], true); healthy = false;
  assert.equal((await g.service.resolve([input()], true)).reused, 1);
  await g.service.check([assetId(input().bytes)]);
  await assert.rejects(g.service.resolve([input()], true), /未通过检查/);
});

test('multipart upload contains binary bytes, no expiration, no key in URL or errors', () => {
  for (const provider of ['imgbb', 'freeimage'] as const) {
    const request = uploadRequest(provider, 'secret-test-value', input().bytes, 'image/png');
    const body = Buffer.from(request.body!);
    assert.ok(body.includes(Buffer.from(input().bytes)));
    assert.ok(body.includes(Buffer.from(provider === 'imgbb' ? 'name="image"' : 'name="source"')));
    assert.doesNotMatch(request.url, /secret/); assert.doesNotMatch(body.toString(), /expiration|sourcePath|article.md/);
    assert.throws(() => uploadedUrl(provider, { status: 400, text: 'secret-test-value' } as HttpResponse), error => !String(error).includes('secret-test-value'));
  }
  assert.throws(() => validImageUrl('https://i.ibb.co.evil.test/a.png', 'imgbb'));
  assert.throws(() => validImageUrl('http://iili.io/a.png', 'freeimage'));
  assert.throws(() => validImageUrl('https://user:pass@i.ibb.co/a.png', 'imgbb'));
  assert.equal(providers.freeimage.maxBytes, 64 * 1024 * 1024);
});

test('provider responses use original direct URLs, not viewer or thumbnail URLs', () => {
  const response = (value: object): HttpResponse => ({ status: 200, headers: {}, arrayBuffer: new ArrayBuffer(0), text: JSON.stringify(value) });
  assert.equal(uploadedUrl('imgbb', response({ success: true, data: { url_viewer: 'https://ibb.co/viewer', url: 'https://i.ibb.co/display.png', image: { url: 'https://i.ibb.co/original.png' } } })), 'https://i.ibb.co/original.png');
  assert.equal(uploadedUrl('freeimage', response({ status_code: 200, image: { url: 'https://iili.io/original.png' } })), 'https://iili.io/original.png');
  assert.throws(() => uploadedUrl('freeimage', response({ status_code: 400, error: 'credential' })), /拒绝/);
});

test('health checks GET actual bytes, retry failures, and distinguish HTML errors and timeouts', async () => {
  const requests: string[] = [];
  const check = await checkImage(async request => {
    requests.push(request.method);
    if (requests.length === 1) throw new Error('timeout');
    return { status: 200, headers: {}, text: '', arrayBuffer: Uint8Array.from(input().bytes).buffer };
  }, 'https://i.ibb.co/a.png', 'imgbb');
  assert.equal(check.health, 'ok'); assert.deepEqual(requests, ['GET', 'GET']);
  assert.equal((await checkImage(async () => ({ status: 200, headers: {}, text: '<html>', arrayBuffer: new TextEncoder().encode('<html>').buffer }), 'https://iili.io/a.png', 'freeimage')).health, 'unreachable');
  assert.equal((await checkImage(async () => { throw new Error('timeout'); }, 'https://iili.io/a.png', 'freeimage')).health, 'suspect');
});

test('deployment waits for upload, records only success, and stops immediately on failure', async () => {
  const steps = parseActions({ version: 2, actions: [{ id: 'deploy', name: 'Deploy', cwd: '.', steps: [
    { kind: 'publication', phase: 'prepare' }, { kind: 'process', program: 'hugo', args: [] },
    { kind: 'process', program: 'deploy', args: [] }, { kind: 'publication', phase: 'complete' },
  ] }] })[0].steps;
  const events: string[] = [];
  const bridge: PublicationBridge = { preparePublication: async () => { await Promise.resolve(); events.push('upload'); return 'ticket'; },
    completePublication: async ticket => { assert.equal(ticket, 'ticket'); events.push('complete'); }, cancelPublication: () => { events.push('cancel'); } };
  await runSteps(steps, '', '.', bridge, () => {}, async program => { events.push(program); return ''; });
  assert.deepEqual(events, ['upload', 'hugo', 'deploy', 'complete']); events.length = 0;
  await assert.rejects(runSteps(steps, '', '.', bridge, () => {}, async program => { events.push(program); throw new Error('build failure'); }), /build failure/);
  assert.deepEqual(events, ['upload', 'hugo', 'cancel']); events.length = 0;
  await assert.rejects(runSteps(steps, '', '.', { ...bridge, preparePublication: async () => { throw new Error('upload failure'); } }, () => {}, async () => { events.push('unexpected'); return ''; }), /upload failure/);
  assert.deepEqual(events, []);
});

test('protected HDR uses the downloaded original, rejects even decodable rewrites and checks old links once', async () => {
  const signal = Buffer.from('http://ns.adobe.com/hdr-gain-map/1.0/');
  const bytes = Buffer.concat([Buffer.from([255,216,255,225,0,signal.length+2]), signal, Buffer.from([255,217])]);
  const photo = { ...input(), bytes, name: 'hdr.jpg', mime: 'image/jpeg' };
  const id = assetId(bytes);
  let enabled = false, downloaded = bytes.subarray(0, 5);
  const expected: (string | undefined)[] = [];
  const f = fixture({
    preserveHDR: () => enabled,
    check: async (remote, hash) => {
      expected.push(hash);
      return checkImage(async () => ({ status: 200, headers: {}, text: '', arrayBuffer: Uint8Array.from(downloaded).buffer }),
        remote.url, remote.provider, undefined, hash);
    },
  });
  await f.service.resolve([photo], true);
  assert.deepEqual(expected, [undefined]);
  enabled = true;
  await assert.rejects(f.service.resolve([photo], true), /HDR/);
  assert.equal(currentRemote(f.state.assets[id])?.health, 'suspect');
  downloaded = bytes;
  await f.service.check([id]);
  assert.equal((await f.service.resolve([photo], true)).reused, 1);
  assert.deepEqual(expected, [undefined,id,id]);
  assert.equal(f.uploads.length, 1);
  assert.equal(currentRemote(f.state.assets[id])?.hdrVerified, true);
});

test('HDR upload falls back to the other host and never publishes a modified file', async () => {
  const signal = Buffer.from('urn:iso:std:iso:ts:21496:-1');
  const bytes = Buffer.concat([Buffer.from([255,216,255,226,0,signal.length+2]),signal]);
  const photo = { ...input(), bytes, name: 'hdr.jpg', mime: 'image/jpeg' };
  for (const allowSecond of [true,false]) {
    let checks = 0;
    const f = fixture({check: async (_remote, expected) => {
      assert.equal(expected, assetId(bytes));
      return ++checks === 2 && allowSecond ? {health:'ok'} : {health:'suspect',error:'HDR'};
    }});
    if (allowSecond) assert.equal((await f.service.resolve([photo],true)).uploaded,1);
    else await assert.rejects(f.service.resolve([photo],true), /HDR/);
    assert.equal(f.uploads.length,2);
    assert.equal(!!currentRemote(f.state.assets[assetId(bytes)]), allowSecond);
  }
});

test('a publication recipe refers to the existing verified asset cache, never a corrupt copy', async () => {
  const f = fixture();
  const photo = { ...input(), variantKey: 'web-1600' };
  const id = assetId(photo.bytes);
  assert.equal(await f.service.cachedVariant('web-1600'), undefined);
  await f.service.resolve([photo], false);
  assert.equal(f.state.variants?.['web-1600'], id);
  assert.deepEqual(await f.service.cachedVariant('web-1600'), photo.bytes);
  assert.equal(await f.service.cachedVariant('web-1280'), undefined);
  f.cache.set(id, input(2).bytes);
  assert.equal(await f.service.cachedVariant('web-1600'), undefined);
  assert.equal(f.uploads.length, 0);
});
