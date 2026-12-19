import { randomBytes } from 'node:crypto';
import * as OTS from '@vitrified/typescript-opentimestamps';
import type { Timestamp, Tree, Leaf } from '@vitrified/typescript-opentimestamps';
import { sha256, type Verification } from './model';

export type ProofTransport = (url: string, body?: Uint8Array) => Promise<Uint8Array>;
const CALENDARS = ['https://alice.btc.calendar.opentimestamps.org', 'https://bob.btc.calendar.opentimestamps.org', 'https://finney.calendar.eternitywall.com'];
const PROVIDERS = ['https://blockstream.info/api', 'https://mempool.space/api'];
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const digest = (bytes: Uint8Array) => Buffer.from(sha256(bytes), 'hex');
const empty = (hash: Uint8Array): Timestamp => ({ version: 1, fileHash: { algorithm: 'sha256', value: hash }, tree: OTS.newTree() });

function checkTree(tree: Tree, depth = 0, budget = { nodes: 0 }): void {
  if (depth > 128 || ++budget.nodes > 2048 || tree.leaves.size() > 32) throw new Error('时间证明结构超出限制。');
  for (const [, child] of tree.edges.entries()) checkTree(child, depth + 1, budget);
}
function readTree(bytes: Uint8Array, hash: Uint8Array): Tree {
  if (!bytes.length || bytes.length > 256 * 1024) throw new Error('时间证明大小无效。');
  const tree = OTS.read(Buffer.concat([OTS.write(empty(hash)), bytes])).tree;
  checkTree(tree); return tree;
}
export function readProof(bytes: Uint8Array, manifest: Uint8Array): Timestamp {
  if (!bytes.length || bytes.length > 256 * 1024) throw new Error('时间证明大小无效。');
  const timestamp = OTS.read(bytes);
  if (timestamp.fileHash.algorithm !== 'sha256' || hex(timestamp.fileHash.value) !== sha256(manifest)) throw new Error('时间证明不属于当前快照。');
  checkTree(timestamp.tree); return timestamp;
}
function merge(into: Tree, from: Tree): void { into.leaves.incorporate(from.leaves); into.edges.incorporate(from.edges); }

export async function stamp(manifest: Uint8Array, request: ProofTransport): Promise<Buffer> {
  const hash = digest(manifest), nonce = randomBytes(32), commitment = digest(Buffer.concat([hash, nonce]));
  const leaves = OTS.newTree();
  const responses = await Promise.allSettled(CALENDARS.map(async url => readTree(await request(url + '/digest', commitment), commitment)));
  for (const response of responses) if (response.status === 'fulfilled') merge(leaves, response.value);
  if (!leaves.leaves.size() && !leaves.edges.size()) throw new Error('时间戳服务暂不可用，已保留快照，稍后自动重试。');
  const timestamp = empty(hash), hashed = OTS.newTree();
  hashed.edges.add({ type: 'sha256' }, leaves);
  timestamp.tree.edges.add({ type: 'append', operand: nonce }, hashed);
  return Buffer.from(OTS.write(timestamp));
}

export async function refreshProof(manifest: Uint8Array, proof: Uint8Array, request: ProofTransport): Promise<{ proof: Buffer; verification: Verification }> {
  let timestamp = readProof(proof, manifest);
  const owners = new Map<Leaf, Tree>();
  const visit = (tree: Tree) => { for (const leaf of tree.leaves.values()) owners.set(leaf, tree); for (const child of tree.edges.values()) visit(child); };
  visit(timestamp.tree);
  // Library executes the proof operations; only fixed, known calendar origins are contacted.
  await OTS.verify(timestamp, { upgrade: async (msg, leaf) => {
    if (leaf.type !== 'pending' || !CALENDARS.includes(leaf.url.origin) || !['', '/'].includes(leaf.url.pathname) || leaf.url.search || leaf.url.username) return;
    try {
      const upgraded = readTree(await request(`${leaf.url.origin}/timestamp/${hex(msg)}`), msg);
      const owner = owners.get(leaf)!;
      merge(owner, upgraded); owner.leaves.remove(leaf);
    } catch { /* Offline calendars do not invalidate the existing receipt. */ }
    return undefined;
  } });
  const verification: Verification = { manifestHash: sha256(manifest), checkedAt: new Date().toISOString(), state: OTS.canVerify(timestamp) ? 'unverified' : 'pending' };
  const text = async (url: string) => Buffer.from(await request(url)).toString('utf8').trim();
  const observed: Array<{ time: number; height: number; hash: string }> = [];
  const blockCache = new Map<number, Promise<{ time: number; hash: string; merkle: string }>>();
  const blockAt = (height: number) => {
    if (!blockCache.has(height)) blockCache.set(height, (async () => {
      const blocks = await Promise.all(PROVIDERS.map(async provider => {
        const hash = await text(`${provider}/block-height/${height}`);
        if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('区块服务返回无效区块编号。');
        const headerHex = await text(`${provider}/block/${hash}/header`);
        if (!/^[a-f0-9]{160}$/.test(headerHex)) throw new Error('区块头格式无效。');
        const header = Buffer.from(headerHex, 'hex');
        if (hex(digest(digest(header)).reverse()) !== hash) throw new Error('区块头哈希不一致。');
        const tip = Number(await text(`${provider}/blocks/tip/height`));
        if (!Number.isSafeInteger(tip) || tip - height < 5) throw new Error('正在等待六次区块确认。');
        return { hash, time: header.readUInt32LE(68), merkle: hex(header.subarray(36, 68)) };
      }));
      if (JSON.stringify(blocks[0]) !== JSON.stringify(blocks[1])) throw new Error('区块服务结果不一致，暂不确认时间。');
      return blocks[0];
    })());
    return blockCache.get(height)!;
  };
  const result = await OTS.verify(timestamp, { bitcoin: async (msg, leaf) => {
    if (leaf.type !== 'bitcoin') return;
    const block = await blockAt(leaf.height);
    if (hex(msg) !== block.merkle) throw new Error('时间证明与区块的 Merkle 根不一致。');
    observed.push({ time: block.time, height: leaf.height, hash: block.hash }); return block.time;
  } });
  if (observed.length) {
    const earliest = observed.sort((a, b) => a.time - b.time)[0];
    Object.assign(verification, { state: 'confirmed', provenBefore: new Date(earliest.time * 1000).toISOString(), blockHeight: earliest.height, blockHash: earliest.hash,
      method: 'Blockstream + mempool.space HTTPS APIs; 6 confirmations; not a local full-node verification' });
    // Keep the full portable receipt; a pending sibling never weakens its verified path.
  } else if (result.errors.bitcoin?.length) verification.error = result.errors.bitcoin[0].message;
  const output = Buffer.from(OTS.write(timestamp)); verification.proofHash = sha256(output);
  return { proof: output, verification };
}
