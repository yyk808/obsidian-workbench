import { hdrMime } from './hdr';
import { createHash, randomUUID } from 'node:crypto';

export type Provider = 'imgbb' | 'freeimage';
export type Health = 'unknown' | 'ok' | 'suspect' | 'unreachable';
export interface Host {
  id: string; provider: Provider; name: string; enabled: boolean;
  verifiedAt?: number; lastError?: string; testUrl?: string;
}
export interface Remote {
  id: string; hostId: string; provider: Provider; url: string; uploadedAt: number;
  health: Health; checkedAt?: number; error?: string; hdrVerified?: boolean;
}
export interface Asset {
  id: string; name: string; mime: string; size: number; paths: string[]; owners: string[];
  remotes: Remote[]; current?: string; hdr?: boolean;
}
export interface PublicationImage { bytes: Uint8Array; variantKey?: string }
export interface AssetInput extends PublicationImage {
  name: string; mime: string; sourcePath?: string; owner: string;
}
export interface Usage { assetId: string; url: string; owner: string }
export interface Publication { id: string; at: number; usages: Usage[] }
export interface HostingState {
  variants?: Record<string, string>;
  version: 1; hosts: Host[]; assets: Record<string, Asset>;
  published: Record<string, Publication>; prepared: Record<string, Publication>;
}
export interface Resolution { urls: Record<string, string>; pending: number; uploaded: number; reused: number; usages: Usage[] }
export interface HostingApi {
  readonly preserveHDR: boolean;
  lookup?(id: string): string | undefined;
  convert?(input: PublicationImage & { name: string; mime: string }): Promise<PublicationImage>;
  version: 1;
  resolve(inputs: AssetInput[], upload: boolean, progress?: (text: string) => void): Promise<Resolution>;
  prepare(site: string, usages: Usage[]): Promise<string>;
  complete(site: string, ticket: string): Promise<void>;
}

export const providers: Record<Provider, { name: string; maxBytes: number; docs: string }> = {
  imgbb: { name: 'ImgBB', maxBytes: 32_000_000, docs: 'https://api.imgbb.com/' },
  freeimage: { name: 'Freeimage.host', maxBytes: 64 * 1024 * 1024, docs: 'https://freeimage.host/api' },
};
export const emptyState = (): HostingState => ({ version: 1, hosts: [], assets: {}, published: {}, prepared: {} });
export const assetId = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
export const newId = (): string => randomUUID();
export const placeholder = (id: string): string => `https://nw-images.invalid/${id}`;
export const currentRemote = (asset: Asset): Remote | undefined => asset.remotes.find(remote => remote.id === asset.current);
export const secretId = (id: string): string => `notes-images-${id}`;

export function validImageUrl(value: unknown, provider: Provider): string {
  if (typeof value !== 'string') throw new Error('图床没有返回图片直链。');
  const url = new URL(value);
  const domains = provider === 'imgbb' ? ['i.ibb.co'] : ['iili.io', 'freeimage.host'];
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !domains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))) {
    throw new Error('图床返回了不受支持的图片地址。');
  }
  return url.href;
}

export function imageMime(bytes: Uint8Array): string | undefined {
  const head = Buffer.from(bytes.subarray(0, 16));
  if (head.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (head[0] === 255 && head[1] === 216 && head[2] === 255) return 'image/jpeg';
  if (/^GIF8[79]a/.test(head.toString('ascii'))) return 'image/gif';
  if (head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (head.toString('ascii', 0, 2) === 'BM') return 'image/bmp';
  if (head.toString('ascii', 4, 8) === 'ftyp' && hdrMime(bytes) === 'image/avif') return 'image/avif';
  return undefined;
}

/** A shuffled bag distributes new assets evenly; persisted links never get reshuffled. */
export class HostPicker {
  private bag: string[] = [];
  constructor(private random = Math.random) {}
  next(hosts: Host[]): Host | undefined {
    const ids = new Set(hosts.map(host => host.id));
    this.bag = this.bag.filter(id => ids.has(id));
    if (!this.bag.length) {
      this.bag = [...ids];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
    }
    const id = this.bag.pop();
    return hosts.find(host => host.id === id);
  }
}
