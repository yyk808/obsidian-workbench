import { createHash } from 'node:crypto';
import { webUrl } from '../link-cards/model';

export const ARCHIVE_FOLDER = '00 Assets/06 Archives';
export const ARCHIVE_FILES = ['page.html', 'screenshot.webp', 'content.txt'] as const;
export const OFFLINE_POLICY = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data:; media-src data:; script-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none';";
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export interface CaptureOptions { waitMs: number; scroll: boolean }
export interface ArchiveManifest {
  schema: 1; id: string; url: string; finalUrl: string; title: string;
  startedAt: string; finishedAt: string; clock: 'local';
  generator: string; options: CaptureOptions; environment: Record<string, unknown>;
  redirects: string[]; status: number; responseHeaders: Record<string, string>;
  warnings: string[]; edited?: boolean; editedAt?: string;
  files: Array<{ path: typeof ARCHIVE_FILES[number]; bytes: number; sha256: string; type: string }>;
}
export interface ArchiveBundle { manifest: ArchiveManifest; manifestBytes: Buffer; files: Record<typeof ARCHIVE_FILES[number], Buffer>; proof?: Buffer; verification?: Verification; display?: DisplayInfo }
export interface DisplayInfo { title: string; note: string; publish: boolean }
export interface Verification {
  manifestHash: string; proofHash?: string; checkedAt: string;
  state: 'pending' | 'confirmed' | 'unverified'; provenBefore?: string;
  blockHeight?: number; blockHash?: string; method?: string; error?: string;
}
export const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');
export function archiveId(url: string): string {
  const normalized = webUrl(url);
  if (!normalized) throw new Error('请输入完整的 HTTP 或 HTTPS 地址。');
  return sha256(normalized).slice(0, 32);
}
export function captureOptions(value: Partial<CaptureOptions> = {}): CaptureOptions {
  return { waitMs: Math.max(250, Math.min(15000, Number(value.waitMs) || 2000)), scroll: value.scroll !== false };
}
export function makeBundle(metadata: Omit<ArchiveManifest, 'schema' | 'id' | 'clock' | 'files'>, files: ArchiveBundle['files']): ArchiveBundle {
  if (ARCHIVE_FILES.reduce((size, name) => size + files[name].length, 0) > MAX_ARCHIVE_BYTES) throw new Error('快照超过 64 MB，请减少加载内容后重试。');
  const types = ['text/html', 'image/webp', 'text/plain'];
  const manifest: ArchiveManifest = { ...metadata, schema: 1, id: archiveId(metadata.url), clock: 'local',
    files: ARCHIVE_FILES.map((name, i) => ({ path: name, bytes: files[name].length, sha256: sha256(files[name]), type: types[i] })) };
  return { manifest, manifestBytes: Buffer.from(JSON.stringify(manifest, null, 2) + '\n'), files };
}
export function validateBundle(bundle: ArchiveBundle): void {
  const m = JSON.parse(bundle.manifestBytes.toString('utf8')) as ArchiveManifest;
  if (m.schema !== 1 || archiveId(m.url) !== m.id || !webUrl(m.finalUrl) || !Array.isArray(m.files) || m.files.length !== 3
    || !Number.isFinite(Date.parse(m.finishedAt)) || !Array.isArray(m.warnings)) throw new Error('快照清单格式不正确。');
  for (const name of ARCHIVE_FILES) {
    const record = m.files.find(file => file.path === name), data = bundle.files[name];
    if (!record || !data || data.length > MAX_ARCHIVE_BYTES || record.bytes !== data.length || record.sha256 !== sha256(data)) {
      throw new Error(`快照完整性检查失败：${name}。请重新抓取，或将修改内容作为新快照保存。`);
    }
  }
  if (JSON.stringify(m) !== JSON.stringify(bundle.manifest)) throw new Error('快照清单不一致。');
}

/** Sanitize once BEFORE hashing. The saved bytes are the bytes readers see. */
export function offlineHtml(doc: Document): string {
  doc.querySelectorAll('script,iframe,object,embed,base,link,meta[http-equiv],svg foreignObject').forEach(el => el.remove());
  doc.querySelectorAll('form').forEach(el => el.replaceWith(...el.childNodes));
  doc.querySelectorAll('input,button,select,textarea').forEach(el => { (el as HTMLInputElement).disabled = true; });
  for (const el of doc.querySelectorAll('*')) for (const attr of [...el.attributes]) {
    if (/^on/i.test(attr.name) || ['srcdoc', 'ping', 'action', 'formaction', 'autofocus', 'contenteditable', 'srcset'].includes(attr.name)) el.removeAttribute(attr.name);
    if (['href', 'xlink:href'].includes(attr.name) && !attr.value.startsWith('#') && !attr.value.startsWith('data:image/')) el.removeAttribute(attr.name);
    if (['src', 'poster', 'background'].includes(attr.name) && !/^data:(?:image|audio|video)\//i.test(attr.value)) el.removeAttribute(attr.name);
  }
  const policy = doc.createElement('meta'); policy.httpEquiv = 'Content-Security-Policy'; policy.content = OFFLINE_POLICY;
  doc.head.prepend(policy);
  return '<!doctype html>\n' + doc.documentElement.outerHTML;
}
