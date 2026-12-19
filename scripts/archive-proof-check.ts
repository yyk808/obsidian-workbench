/** Explicit online check using public historical fixtures and an innocuous test digest. */
import { readProof, refreshProof, stamp, type ProofTransport } from '../src/archives/proof.ts';
const request: ProofTransport = async (url, body) => {
  const response = await fetch(url, { method: body ? 'POST' : 'GET', body: body ? Uint8Array.from(body) : undefined,
    headers: { Accept: 'application/vnd.opentimestamps.v1', ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return new Uint8Array(await response.arrayBuffer());
};
const base = 'https://raw.githubusercontent.com/opentimestamps/opentimestamps-client/master/examples/hello-world.txt';
const [original, historicalProof] = await Promise.all([request(base), request(base + '.ots')]);
readProof(historicalProof, original);
const verified = await refreshProof(original, historicalProof, request);
if (verified.verification.state !== 'confirmed') throw new Error(JSON.stringify(verified.verification));
const sample = new TextEncoder().encode('Notes Workbench archive integration check. No user document or URL is included.\n');
const receipt = await stamp(sample, request);
readProof(receipt, sample);
console.log(JSON.stringify({ historical: verified.verification, freshReceiptBytes: receipt.length, freshReceiptState: 'pending; confirmation is asynchronous' }, null, 2));
