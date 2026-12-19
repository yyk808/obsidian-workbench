import { hdrMime } from './hdr';
import { assetId, currentRemote, HostPicker, imageMime, newId, placeholder, providers,
  type Asset, type AssetInput, type Host, type HostingState, type Remote, type Resolution, type Usage } from './model';
import type { Check } from './providers';

export interface HostingDependencies {
  save(state: HostingState): Promise<void>;
  cache(id: string, bytes: Uint8Array): Promise<void>;
  read(id: string): Promise<Uint8Array>;
  hasKey(host: Host): boolean;
  upload(host: Host, bytes: Uint8Array, mime: string): Promise<string>;
  preserveHDR?(): boolean;
  check(remote: Pick<Remote, 'url' | 'provider'>, expectedHDR?: string): Promise<Check>;
}

export class HostingService {
  private locked = false;
  constructor(readonly state: HostingState, private deps: HostingDependencies) {}

  async exclusive<T>(work: () => Promise<T>): Promise<T> {
    if (this.locked) throw new Error('正在处理图片托管任务，请完成后再试。');
    this.locked = true;
    try { return await work(); } finally { this.locked = false; }
  }
  get busy(): boolean { return this.locked; }
  async save(): Promise<void> { await this.deps.save(this.state); }

  async cachedVariant(key: string): Promise<Uint8Array | undefined> {
    const id = this.state.variants?.[key];
    if (!id || !this.state.assets[id]) return;
    try {
      const bytes = await this.deps.read(id);
      if (assetId(bytes) === id) return bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private candidates(asset: Asset, exclude?: string): Host[] {
    return this.state.hosts.filter(host => (asset.mime !== 'image/avif' || host.provider === 'imgbb') && host.enabled && host.verifiedAt && host.id !== exclude &&
      this.deps.hasKey(host) && asset.size <= providers[host.provider].maxBytes);
  }

  private protect(asset: Asset): boolean {
    return !!asset.hdr && this.deps.preserveHDR?.() !== false;
  }

  private async verify(asset: Asset, remote: Remote): Promise<void> {
    const protect = this.protect(asset);
    const result = await this.deps.check(remote, protect ? asset.id : undefined);
    remote.health = result.health;
    remote.error = result.error;
    remote.checkedAt = Date.now();
    if (asset.hdr) remote.hdrVerified = protect && result.health === 'ok';
  }

  private async upload(asset: Asset, picker: HostPicker, excluded?: string): Promise<Remote> {
    const bytes = await this.deps.read(asset.id);
    if (assetId(bytes) !== asset.id) throw new Error(`${asset.name} 的本地保留副本校验失败。`);
    asset.hdr ??= !!hdrMime(bytes);
    const attempted = new Set<string>();
    let host: Host | undefined;
    while ((host = picker.next(this.candidates(asset, excluded).filter(item => !attempted.has(item.id))))) {
      attempted.add(host.id);
      try {
        const url = await this.deps.upload(host, bytes, asset.mime);
        const remote: Remote = { id: newId(), hostId: host.id, provider: host.provider, url, uploadedAt: Date.now(), health: 'unknown' };
        asset.remotes.push(remote);
        // Persist successful uploads before checking or moving to the next asset: retry reuses them.
        await this.save();
        await this.verify(asset, remote);
        await this.save();
        if (remote.health !== 'ok') { host.lastError = remote.error; continue; }
        asset.current = remote.id;
        delete host.lastError;
        await this.save();
        return remote;
      } catch (error) {
        host.lastError = error instanceof Error ? error.message : '上传失败，请稍后重试。';
        await this.save();
      }
    }
    if (this.protect(asset) && attempted.size) throw new Error(`${asset.name} 没有图床通过 HDR 副本上传和校验。请检查图床状态或改用带增益图的 JPEG。`);
    throw new Error(`${asset.name} 没有可用的${excluded ? '其他' : ''}图床。请检查图床启用状态、密钥、大小限制及连接；已成功上传的图片会保留。`);
  }

  async resolve(inputs: AssetInput[], upload: boolean, progress: (text: string) => void = () => {}): Promise<Resolution> {
    return this.exclusive(async () => {
      const result: Resolution = { urls: {}, pending: 0, uploaded: 0, reused: 0, usages: [] };
      const unique = new Map<string, AssetInput>();
      // Validate every asset before the first network upload.
      for (const input of inputs) {
        if (!imageMime(input.bytes)) throw new Error(`${input.name} 不是图床支持的图片，请先转换为 PNG、JPEG、GIF、WebP 或 BMP。`);
        if (input.bytes.byteLength > 64 * 1024 * 1024) throw new Error(`${input.name} 超过当前发布流程的 64 MiB 限制。`);
        const id = assetId(input.bytes);
        unique.set(id, input);
        let asset = this.state.assets[id];
        if (!asset) asset = this.state.assets[id] = { id, name: input.name, mime: imageMime(input.bytes)!, size: input.bytes.length, paths: [], owners: [], remotes: [] };
        asset.hdr = !!hdrMime(input.bytes);
        if (input.sourcePath && !asset.paths.includes(input.sourcePath)) asset.paths.push(input.sourcePath);
        if (!asset.owners.includes(input.owner)) asset.owners.push(input.owner);
        await this.deps.cache(id, input.bytes);
        if (input.variantKey) (this.state.variants ??= {})[input.variantKey] = id;
      }
      await this.save();
      if (upload) for (const id of unique.keys()) {
        const asset = this.state.assets[id];
        if (!currentRemote(asset) && !this.candidates(asset).length) throw new Error(`${asset.name} 没有已验证并启用的适用图床，请先到“图片 → 图床与发布”配置。`);
      }
      const picker = new HostPicker();
      for (const id of unique.keys()) {
        const asset = this.state.assets[id];
        progress(`图片 ${Object.keys(result.urls).length + 1}/${unique.size} · ${asset.name}`);
        let remote = currentRemote(asset);
        if (upload) {
          if (remote) {
            // Legacy links and links uploaded with protection off have no integrity check yet.
            if (this.protect(asset) && !remote.hdrVerified && remote.health === 'ok') {
              await this.verify(asset, remote);
              await this.save();
            }
            if (remote.health !== 'ok') throw new Error(`${asset.name} 的已托管链接未通过检查。${remote.error ?? ""}请在图片托管维护中重查或切换图床，再发布。`);
            result.reused++;
          } else {
            // Reconcile earlier successful uploads whose availability check was interrupted.
            for (const candidate of asset.remotes.slice().reverse()) {
              await this.verify(asset, candidate);
              if (candidate.health === 'ok') { remote = candidate; asset.current = candidate.id; result.reused++; break; }
            }
            if (!remote) { remote = await this.upload(asset, picker); result.uploaded++; }
          }
        }
        result.urls[id] = remote?.url ?? placeholder(id);
        if (!remote) result.pending++;
      }
      result.usages = [...new Map(inputs.map(input => {
        const id = assetId(input.bytes), usage = { assetId: id, owner: input.owner, url: result.urls[id] };
        return [JSON.stringify(usage), usage];
      })).values()];
      await this.save();
      return result;
    });
  }

  async prepare(site: string, usages: Usage[]): Promise<string> {
    return this.exclusive(async () => {
      for (const usage of usages) {
        const asset = this.state.assets[usage.assetId];
        const remote = asset?.remotes.find(item => item.url === usage.url && item.health === 'ok');
        if (!remote) throw new Error('图片发布记录不完整，已停止部署。');
        if (this.protect(asset) && !remote.hdrVerified) throw new Error(`${asset.name} 尚未校验 HDR 原图，请重新生成后发布。`);
      }
      const publication = { id: newId(), at: Date.now(), usages: structuredClone(usages) };
      this.state.prepared[site] = publication;
      await this.save();
      return publication.id;
    });
  }
  async complete(site: string, ticket: string): Promise<void> {
    return this.exclusive(async () => {
      const publication = this.state.prepared[site];
      if (!publication || publication.id !== ticket) throw new Error('发布记录已经变化，请重新生成并发布。');
      this.state.published[site] = publication;
      delete this.state.prepared[site];
      await this.save();
    });
  }
  usages(): Usage[] { return Object.values(this.state.published).flatMap(publication => publication.usages); }

  async check(ids: string[], progress: (text: string) => void = () => {}): Promise<void> {
    return this.exclusive(async () => {
      for (const [index, id] of ids.entries()) {
        const asset = this.state.assets[id];
        if (!asset) continue;
        progress(`检查 ${index + 1}/${ids.length} · ${asset.name}`);
        if (asset.hdr === undefined && this.deps.preserveHDR?.() !== false) {
          asset.hdr = !!hdrMime(await this.deps.read(id));
        }
        const publishedUrls = new Set(this.usages().filter(usage => usage.assetId === id).map(usage => usage.url));
        for (const remote of asset.remotes.filter(remote => remote.id === asset.current || publishedUrls.has(remote.url))) {
          await this.verify(asset, remote);
        }
        await this.save();
      }
    });
  }
  async repair(ids: string[], progress: (text: string) => void = () => {}, force = false): Promise<void> {
    return this.exclusive(async () => {
      const picker = new HostPicker();
      for (const [index, id] of ids.entries()) {
        const asset = this.state.assets[id];
        if (!asset) continue;
        const current = currentRemote(asset);
        if (!force && current?.health === 'ok') continue;
        progress(`补传 ${index + 1}/${ids.length} · ${asset.name}`);
        await this.upload(asset, picker, current?.hostId);
      }
    });
  }
  async rename(previous: string, next: string): Promise<void> {
    const renamed = (value: string) => value === previous || value.startsWith(previous + '/') ? next + value.slice(previous.length) : value;
    for (const asset of Object.values(this.state.assets)) { asset.paths = asset.paths.map(renamed); asset.owners = asset.owners.map(renamed); }
    for (const publication of [...Object.values(this.state.published), ...Object.values(this.state.prepared)]) {
      for (const usage of publication.usages) if (usage.owner === previous || usage.owner.startsWith(previous + '/')) usage.owner = next + usage.owner.slice(previous.length);
    }
    await this.save();
  }
}
