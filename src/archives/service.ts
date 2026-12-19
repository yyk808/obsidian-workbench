import { FileSystemAdapter, requestUrl, type App } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ARCHIVE_FOLDER, archiveId, sha256, type ArchiveBundle, type CaptureOptions, type Verification } from './model';
import { ArchiveStore } from './store';
import { capturePage } from './capture';
import { stamp, refreshProof, type ProofTransport } from './proof';

export const proofRequest: ProofTransport = async (url, body) => {
  let timer: ReturnType<typeof setTimeout>;
  const response = await Promise.race([
    requestUrl({ url, method: body ? 'POST' : 'GET', body: body ? Uint8Array.from(body).buffer : undefined,
      headers: { Accept: 'application/vnd.opentimestamps.v1', ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, throw: false }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('时间证明网络请求超时。')), 15000); })
  ]).finally(() => clearTimeout(timer));
  if (response.status !== 200 || response.arrayBuffer.byteLength > 256 * 1024) throw new Error(`时间证明服务返回 HTTP ${response.status}。`);
  return new Uint8Array(response.arrayBuffer);
};
export class ArchiveService {
  store!: ArchiveStore;
  readonly listeners = new Set<() => void>();
  private refreshing = new Set<string>();
  private stopped = false;
  private timer?: ReturnType<typeof setInterval>;
  constructor(private app: App) {}
  async init(): Promise<void> {
    if (!(this.app.vault.adapter instanceof FileSystemAdapter)) throw new Error('网页存档需要桌面文件系统。');
    let root = await fs.realpath(this.app.vault.adapter.getBasePath());
    for (const segment of ARCHIVE_FOLDER.split('/')) {
      root = path.join(root, segment); await fs.mkdir(root).catch((error: any) => { if (error.code !== 'EEXIST') throw error; });
      const stat = await fs.lstat(root);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('存档路径必须是仓库中的普通文件夹。');
    }
    this.store = new ArchiveStore(root); await this.store.init();
    this.timer = setInterval(() => void this.refreshPending(), 30 * 60 * 1000);
    // Existing receipts are refreshed after startup without blocking Obsidian's load.
    setTimeout(() => { if (!this.stopped) void this.refreshPending(); }, 15000);
  }
  dispose(): void { this.stopped = true; clearInterval(this.timer); this.listeners.clear(); }
  changed(): void { for (const callback of this.listeners) callback(); }
  capture(url: string, options: Partial<CaptureOptions>, progress: (message: string) => void, signal?: AbortSignal): Promise<ArchiveBundle> {
    return capturePage(url, options, progress, signal);
  }
  async adopt(bundle: ArchiveBundle, expected?: string): Promise<void> {
    await this.store.replace(bundle, expected); this.changed(); void this.refresh(bundle.manifest.id);
  }
  async refresh(id: string): Promise<void> {
    if (this.stopped || this.refreshing.has(id)) return;
    this.refreshing.add(id);
    let bundle: ArchiveBundle | undefined;
    try {
      bundle = await this.store.read(id);
      const hash = sha256(bundle.manifestBytes);
      const proof = bundle.proof ?? await stamp(bundle.manifestBytes, proofRequest);
      if (this.stopped) return;
      // Persist the pending receipt BEFORE attempting to upgrade it.
      const pending: Verification = { manifestHash: hash, proofHash: sha256(proof), checkedAt: new Date().toISOString(), state: 'pending' };
      if (!bundle.proof && !await this.store.updateProof(id, hash, proof, pending)) return;
      const result = await refreshProof(bundle.manifestBytes, proof, proofRequest);
      if (!this.stopped) await this.store.updateProof(id, hash, result.proof, result.verification);
    } catch (error) {
      if (bundle && !this.stopped) {
        const current = await this.store.read(id).catch(() => undefined);
        if (current && sha256(current.manifestBytes) === sha256(bundle.manifestBytes)) {
          await this.store.updateProof(id, sha256(bundle.manifestBytes), current.proof, {
            manifestHash: sha256(bundle.manifestBytes), proofHash: current.proof ? sha256(current.proof) : undefined,
            checkedAt: new Date().toISOString(), state: 'unverified', error: String(error)
          }).catch(() => {});
        }
      }
    } finally {
      this.refreshing.delete(id);
      if (!this.stopped) {
        this.changed();
        const latest = await this.store.currentHash(id).catch(() => undefined);
        if (bundle && latest && latest !== sha256(bundle.manifestBytes)) void this.refresh(id);
      }
    }
  }
  async refreshPending(): Promise<void> {
    for (const id of [...this.store.index.keys()]) {
      if (this.stopped) break;
      const bundle = await this.store.read(id).catch(() => undefined);
      if (bundle?.verification?.state !== 'confirmed') await this.refresh(id);
    }
  }
  async forUrl(url: string): Promise<ArchiveBundle | undefined> {
    const id = archiveId(url); return this.store.index.has(id) ? this.store.read(id) : undefined;
  }
}
