/** Versioned, authenticated container. Only ciphertext is passed to the vault API. */
export const PRIVATE_PATH = '20 Private/private.nsec';
const FORMAT = 'notes-workbench-private';
const ITERATIONS = 600_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export interface PrivateDocument {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
  /** Vault entry for opening this document; its contents are only a marker. */
  path?: string;
}

interface Container {
  format: typeof FORMAT;
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  cipher: 'AES-256-GCM';
  nonce: string;
  ciphertext: string;
}

export interface UnlockedPrivate {
  key: CryptoKey;
  salt: Uint8Array<ArrayBuffer>;
  documents: PrivateDocument[];
}

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
function fromBase64(value: string, length?: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('私密文档格式无效。');
  const bytes = Uint8Array.from(Buffer.from(value, 'base64'));
  if (length !== undefined && bytes.length !== length) throw new Error('私密文档格式无效。');
  return bytes;
}

function parse(bytes: ArrayBuffer): Container {
  let value: unknown;
  try { value = JSON.parse(decoder.decode(bytes)); } catch { throw new Error('私密文档格式无效。'); }
  if (!value || typeof value !== 'object') throw new Error('私密文档格式无效。');
  const data = value as Partial<Container>;
  if (data.format !== FORMAT || data.version !== 1 || data.kdf !== 'PBKDF2-SHA256' || data.iterations !== ITERATIONS || data.cipher !== 'AES-256-GCM') throw new Error('私密文档版本不受支持。');
  fromBase64(data.salt!, 32); fromBase64(data.nonce!, 12); fromBase64(data.ciphertext!);
  return data as Container;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (passphrase.length < 12) throw new Error('口令至少需要 12 个字符。');
  const raw = encoder.encode(passphrase);
  try {
    const source = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, source, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally { raw.fill(0); }
}

function aad(salt: Uint8Array, nonce: Uint8Array): Uint8Array<ArrayBuffer> {
  const prefix = encoder.encode(`${FORMAT}:1:${ITERATIONS}:`);
  const value = new Uint8Array(prefix.length + salt.length + nonce.length);
  value.set(prefix); value.set(salt, prefix.length); value.set(nonce, prefix.length + salt.length);
  return value;
}

function validateDocuments(value: unknown): PrivateDocument[] {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { documents?: unknown }).documents)) throw new Error('私密文档内容无效。');
  const documents = (value as { documents: unknown[] }).documents;
  if (documents.some(doc => !doc || typeof doc !== 'object' || typeof (doc as PrivateDocument).id !== 'string' || typeof (doc as PrivateDocument).title !== 'string' || typeof (doc as PrivateDocument).body !== 'string' || typeof (doc as PrivateDocument).updatedAt !== 'string' || ((doc as PrivateDocument).path !== undefined && (typeof (doc as PrivateDocument).path !== 'string' || !(doc as PrivateDocument).path!.endsWith('.md'))))) throw new Error('私密文档内容无效。');
  return documents as PrivateDocument[];
}

export async function createPrivate(passphrase: string): Promise<{ data: ArrayBuffer; unlocked: UnlockedPrivate }> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const key = await deriveKey(passphrase, salt);
  const unlocked = { key, salt, documents: [] };
  return { data: await sealPrivate(unlocked), unlocked };
}

export async function openPrivate(data: ArrayBuffer, passphrase: string): Promise<UnlockedPrivate> {
  const file = parse(data);
  const salt = fromBase64(file.salt, 32);
  const nonce = fromBase64(file.nonce, 12);
  const key = await deriveKey(passphrase, salt);
  let plaintext: ArrayBuffer;
  try { plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad(salt, nonce), tagLength: 128 }, key, fromBase64(file.ciphertext)); }
  catch { throw new Error('口令不正确，或私密文件已损坏。'); }
  try { return { key, salt, documents: validateDocuments(JSON.parse(decoder.decode(plaintext))) }; }
  catch { throw new Error('私密文档内容无效。'); }
  finally { new Uint8Array(plaintext).fill(0); }
}

export async function sealPrivate(unlocked: UnlockedPrivate): Promise<ArrayBuffer> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({ documents: unlocked.documents }));
  try {
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aad(unlocked.salt, nonce), tagLength: 128 }, unlocked.key, plaintext);
    const file: Container = { format: FORMAT, version: 1, kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: toBase64(unlocked.salt), cipher: 'AES-256-GCM', nonce: toBase64(nonce), ciphertext: toBase64(new Uint8Array(encrypted)) };
    return encoder.encode(JSON.stringify(file)).buffer;
  } finally { plaintext.fill(0); }
}
