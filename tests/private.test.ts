import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { createPrivate, openPrivate, sealPrivate } from '../src/private/crypto.ts';
import { assertPublicDocument, hasPrivateReference, isPrivatePath, isPrivatePlaceholder, PRIVATE_PLACEHOLDER, registerPrivateAlias, unregisterPrivateAlias } from '../src/private/policy.ts';
import { installPrivateWriteGuard } from '../src/private/guard.ts';
import type { App } from 'obsidian';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const key = 'long local recovery phrase for testing';

test('private container round-trips Unicode without storing plaintext and uses a fresh nonce', async () => {
  const { data, unlocked } = await createPrivate(key);
  unlocked.documents.push({ id: 'one', title: '密码备忘录', body: '仅保存在内存中的私密内容', updatedAt: '2026-09-23' });
  const first = await sealPrivate(unlocked);
  const second = await sealPrivate(unlocked);
  assert.notDeepEqual(new Uint8Array(first), new Uint8Array(second));
  assert.equal(Buffer.from(first).includes(Buffer.from('仅保存在内存中的私密内容')), false);
  assert.equal((await openPrivate(first, key)).documents[0].body, '仅保存在内存中的私密内容');
  assert.equal((await openPrivate(data, key)).documents.length, 0);
});

test('wrong key, altered ciphertext, and altered metadata fail closed', async () => {
  const { data } = await createPrivate(key);
  await assert.rejects(openPrivate(data, 'a different long recovery phrase'));
  const value = JSON.parse(Buffer.from(data).toString('utf8'));
  value.ciphertext = Buffer.from('tampered').toString('base64');
  await assert.rejects(openPrivate(new TextEncoder().encode(JSON.stringify(value)).buffer, key));
  value.version = 2;
  await assert.rejects(openPrivate(new TextEncoder().encode(JSON.stringify(value)).buffer, key));
});

test('private paths and references are excluded from outputs', () => {
  assert.equal(isPrivatePath('20 Private/private.nsec'), true);
  assert.equal(isPrivatePath('10 Source/article.md'), false);
  assert.equal(hasPrivateReference('![[20 Private/private.nsec]]'), true);
  assert.equal(hasPrivateReference('[secret](20%20Private/private.nsec)'), true);
  assert.throws(() => assertPublicDocument('20 Private/private.nsec'));
  assert.throws(() => assertPublicDocument('10 Source/article.md', '![[20 Private/private.nsec]]'));
  assert.doesNotThrow(() => assertPublicDocument('10 Source/article.md', '# 普通文稿'));
});

test('marked Markdown entry stays empty of private content and is blocked from output', () => {
  const path = '10 Source/1X 杂项/密码备忘录.md';
  assert.equal(isPrivatePlaceholder(PRIVATE_PLACEHOLDER), true);
  assert.equal(PRIVATE_PLACEHOLDER.includes('密码备忘录'), false);
  registerPrivateAlias(path);
  assert.equal(isPrivatePath(path), true);
  assert.throws(() => assertPublicDocument(path, PRIVATE_PLACEHOLDER));
  unregisterPrivateAlias(path);
  assert.throws(() => assertPublicDocument(path, PRIVATE_PLACEHOLDER));
});

test('direct vault and adapter writes cannot replace a private entry with plaintext', async () => {
  const path = '10 Source/private.md';
  const file = { path };
  const writes: string[] = [];
  const app = { vault: {
    modify: async (_file: unknown, data: string) => { writes.push(data); },
    modifyBinary: async (_file: unknown, data: ArrayBuffer) => { writes.push(new TextDecoder().decode(data)); },
    append: async (_file: unknown, data: string) => { writes.push(data); },
    process: async (_file: unknown, fn: (data: string) => string) => { const result = fn(PRIVATE_PLACEHOLDER); writes.push(result); return result; },
    adapter: {
      write: async (_path: string, data: string) => { writes.push(data); },
      writeBinary: async (_path: string, data: ArrayBuffer) => { writes.push(new TextDecoder().decode(data)); }
    }
  } } as unknown as App;
  registerPrivateAlias(path);
  const remove = installPrivateWriteGuard(app);
  try {
    await assert.rejects(app.vault.modify(file as never, 'plaintext'));
    await assert.rejects(app.vault.modifyBinary(file as never, new TextEncoder().encode('plaintext').buffer));
    await assert.rejects(app.vault.append(file as never, 'plaintext'));
    await assert.rejects(app.vault.process(file as never, () => 'plaintext'));
    await assert.rejects(app.vault.adapter.write(path, 'plaintext'));
    await assert.rejects(app.vault.adapter.writeBinary(path, new TextEncoder().encode('plaintext').buffer));
    assert.equal(writes.length, 0);
    await app.vault.modify(file as never, PRIVATE_PLACEHOLDER);
    assert.deepEqual(writes, [PRIVATE_PLACEHOLDER]);
  } finally { remove(); unregisterPrivateAlias(path); }
});
