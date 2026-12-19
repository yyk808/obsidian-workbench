import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { assetId, placeholder } from '../shared/image-hosting/model';

const bundled = await build({ entryPoints: ['src/hosted-resources.ts'], bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{
  name: 'obsidian-fixture', setup(builder) {
    builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: 'obsidian', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export class TFile {} export const requestUrl=()=>{throw new Error("No network in rendering test")};' }));
  },
}] });
const { HostedResources, replaceHostedUrls } = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const bytes = Uint8Array.from([137,80,78,71,13,10,26,10,1]);
const dom = new JSDOM('<!doctype html>');
Object.assign(globalThis, { DOMParser: dom.window.DOMParser });
const doc = dom.window.document;
const app = { vault: { readBinary: async () => bytes.buffer } };
const resolve = (url: string) => url === 'image.png' ? { name: 'image.png', path: 'assets/image.png', extension: 'png' } : null;

test('collects attachments, data images, backgrounds, links and nested visualization images without base64 output', async () => {
  const root = doc.createElement('div');
  const page = doc.createElement('div'); page.setAttribute('data-nw-page-source', '<section><img src="image.png"><div style="background-image:url(image.png)">x</div></section>');
  root.innerHTML = `<img src="image.png" width="320" alt="Caption"><img src="data:image/png;base64,${Buffer.from(bytes).toString('base64')}"><a class="internal-link" data-href="image.png" href="image.png">download</a>`;
  root.append(page);
  const collected = new HostedResources(app);
  await collected.collect(root, 'article.md', resolve);
  assert.doesNotMatch(root.outerHTML, /base64/);
  assert.match(root.outerHTML, /nw-images.invalid/);
  assert.equal(root.querySelector('img')?.getAttribute('width'), '320');
  assert.equal(root.querySelector('img')?.getAttribute('alt'), 'Caption');
  assert.equal(root.querySelector('a')?.hasAttribute('data-href'), false);
  assert.ok(collected.inputs.every((value: { owner: string }) => value.owner === 'article.md'));
  assert.ok(collected.inputs.some((value: { sourcePath: string }) => value.sourcePath === 'assets/image.png'));
  const mapped = replaceHostedUrls(root.outerHTML, { [assetId(bytes)]: 'https://i.ibb.co/image.png?a=1&b=2' });
  const output = new JSDOM(mapped).window.document;
  assert.equal(output.querySelector('img')?.src, 'https://i.ibb.co/image.png?a=1&b=2');
  const nested = new JSDOM(output.querySelector('[data-nw-page-source]')!.getAttribute('data-nw-page-source')!).window.document;
  assert.equal(nested.querySelector('img')?.src, 'https://i.ibb.co/image.png?a=1&b=2');
  assert.doesNotMatch(mapped, /nw-images.invalid|base64/);
});

test('private and non-image attachments fail during collection, before any upload', async () => {
  for (const src of ['20 Private/secret.png', 'file.nsec']) {
    const root = doc.createElement('div'); root.innerHTML = `<img src="${src}">`;
    await assert.rejects(new HostedResources(app).collect(root, 'article.md', resolve), /私密/);
  }
  const root = doc.createElement('div'); root.innerHTML = '<audio src="voice.mp3"></audio>';
  await assert.rejects(new HostedResources({ vault: { readBinary: async () => new TextEncoder().encode('not an image').buffer } }).collect(root, 'article.md', () => ({ path: 'voice.mp3', name: 'voice.mp3', extension: 'mp3' })), /不是图片/);
});

test('full HTML and article fragments replace references without losing document shell or page content', () => {
  const source = `<!doctype html><html><head><title>Test</title></head><body><img src="${placeholder(assetId(bytes))}"></body></html>`;
  const replaced = replaceHostedUrls(source, { [assetId(bytes)]: 'https://iili.io/picture.png' });
  assert.match(replaced, /^<!doctype html>/); assert.match(replaced, /<title>Test<\/title>/);
  assert.match(replaced, /https:\/\/iili.io\/picture.png/);
});

test('protected HDR AVIF bypasses the PNG canvas and unsupported HDR HEIC fails explicitly', async () => {
  for (const brand of ['avif','heic']) {
    const encoded = Uint8Array.from(Buffer.concat([Buffer.from([0,0,0,16]),Buffer.from('ftyp'+brand+'0000'),
      Buffer.from([0,0,0,27]),Buffer.from('meta'),Buffer.from([0,0,0,19]),Buffer.from('colrnclx'),Buffer.from([0,9,0,16,0,9,128])]));
    const host = { version: 1, preserveHDR: true };
    const collected = new HostedResources({ vault: {readBinary: async () => encoded.buffer},
      plugins: {plugins: {'notes-images': {hostingApi:host}}} });
    const root = doc.createElement('div'); root.innerHTML = '<img src="photo.'+brand+'">';
    const collect = () => collected.collect(root, 'article.md', () => ({name:'photo.'+brand,path:'photo.'+brand,extension:brand}));
    if (brand === 'heic') await assert.rejects(collect(), /HDR/);
    else {
      await collect();
      assert.equal(collected.inputs[0].mime,'image/avif');
      assert.deepEqual(collected.inputs[0].bytes,encoded);
    }
  }
});

test('a shared cover and inline photo use one conversion, preserve the source path, and hash the delivered bytes', async () => {
  const root = doc.createElement('div');
  const jpeg = Uint8Array.from([255,216,255,218,0,2,255,217]);
  let conversions = 0;
  const hostingApi = { version: 1, preserveHDR: true, convert: async (photo: {bytes: Uint8Array}) => {
    conversions++;
    assert.deepEqual(photo.bytes, bytes);
    return {bytes: jpeg, variantKey:'preset-hash'};
  }};
  const collected = new HostedResources({...app, plugins:{plugins:{'notes-images':{hostingApi}}}});
  for (const path of ['article.md','second.md']) {
    root.innerHTML = '<img src="image.png" width="320">';
    await collected.collect(root,path,resolve);
    assert.equal(root.querySelector('img')?.src,placeholder(assetId(jpeg)));
  }
  assert.equal(conversions,1);
  assert.equal(collected.inputs.length,2);
  assert.deepEqual(collected.inputs[0],{name:'image.jpg',bytes:jpeg,mime:'image/jpeg',sourcePath:'assets/image.png',owner:'article.md',variantKey:'preset-hash'});
});
