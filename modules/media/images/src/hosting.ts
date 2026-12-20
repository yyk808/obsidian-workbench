import { App, FileSystemAdapter, Modal, Notice, Plugin, Setting, requestUrl } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { assetId, currentRemote, emptyState, newId, providers, secretId,
  type Asset, type Host, type HostingApi, type HostingState, type Provider } from '../../../../shared/image-hosting/model';
import { HostingService } from '../../../../shared/image-hosting/service';
import { checkImage, uploadImage, type HttpRequest, type HttpResponse } from '../../../../shared/image-hosting/providers';

const healthNames = { unknown: '尚未检查', ok: '可用', suspect: '疑似异常', unreachable: '不可达' };
// A neutral one-pixel PNG is used only after the user clicks the explicitly labelled upload check.
const probe = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64'));

async function transport(request: HttpRequest): Promise<HttpResponse> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      requestUrl({ ...request, throw: false }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('图床请求超时，请稍后检查或重试。')), 30_000); }),
    ]);
  } catch { throw new Error('图床连接失败或超时，请检查网络后重试。'); }
  finally { clearTimeout(timer); }
}

async function decode(bytes: ArrayBuffer, mime: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const image = new Image(); image.src = url;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([image.decode(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('图片解码超时。')), 10_000); })]);
    if (!image.naturalWidth) throw new Error('无效图片。');
  } finally { clearTimeout(timer); URL.revokeObjectURL(url); }
}

export class ImageHosting {
  service!: HostingService;
  error?: string;
  private saveTail: Promise<void> = Promise.resolve();
  private directory!: string;
  get pluginDirectory(): string { return path.dirname(this.directory); }
  constructor(readonly plugin: Plugin & { settings: { preserveHDR: boolean } }) {}
  get app(): App { return this.plugin.app; }

  async initialize(): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error('图片托管只支持桌面本地仓库。');
    this.directory = path.join(adapter.getBasePath(), this.app.vault.configDir, 'plugins', this.plugin.manifest.id, 'hosting');
    await fs.mkdir(path.join(this.directory, 'originals'), { recursive: true });
    let state: HostingState;
    try {
      state = JSON.parse(await fs.readFile(path.join(this.directory, 'index.json'), 'utf8'));
      if (state.version !== 1 || !Array.isArray(state.hosts) || !state.assets || !state.published || !state.prepared ||
          state.hosts.some(host => !providers[host.provider]) || Object.entries(state.assets).some(([id, asset]) => !/^[a-f0-9]{64}$/.test(id) || asset.id !== id || !Array.isArray(asset.remotes))) {
        throw new Error('无法识别图片托管记录，请保留文件并恢复备份。');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      state = emptyState();
      state.hosts = (['imgbb', 'freeimage'] as const).map(provider => ({ id: provider, provider, name: providers[provider].name, enabled: false }));
    }
    this.service = new HostingService(state, {
      save: async value => {
        const serialized = JSON.stringify(value, null, 2) + '\n';
        const work = this.saveTail.catch(() => {}).then(async () => {
          const temp = path.join(this.directory, `index-${newId()}.tmp`);
          try {
            await fs.writeFile(temp, serialized, { mode: 0o600 });
            await fs.rename(temp, path.join(this.directory, 'index.json'));
          } finally { await fs.rm(temp, { force: true }); }
        });
        this.saveTail = work;
        await work;
      },
      cache: async (id, bytes) => {
        const target = path.join(this.directory, 'originals', id);
        try { if (assetId(await fs.readFile(target)) === id) return; }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        if (assetId(bytes) !== id) throw new Error('本地发布图片校验失败。');
        const temp = target + '-' + newId() + '.tmp';
        try { await fs.writeFile(temp, bytes, { mode: 0o600 }); await fs.rename(temp, target); }
        finally { await fs.rm(temp, { force: true }); }
      },
      read: async id => {
        if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('无效的图片记录。');
        return fs.readFile(path.join(this.directory, 'originals', id));
      },
      hasKey: host => !!this.app.secretStorage?.getSecret(secretId(host.id)),
      upload: async (host, bytes, mime) => uploadImage(transport, host, this.app.secretStorage?.getSecret(secretId(host.id)) ?? '', bytes, mime),
      preserveHDR: () => this.plugin.settings.preserveHDR,
      check: (remote, expected) => checkImage(transport, remote.url, remote.provider, decode, expected),
    });
    this.plugin.registerEvent(this.app.vault.on('rename', (file, old) => {
      void this.service.rename(old, file.path).catch(() => new Notice('图片托管路径更新失败，请检查本地记录。'));
    }));
    this.plugin.addCommand({ id: 'hosting-maintenance', name: '管理图床与已托管图片', callback: () => this.openMaintenance() });
    this.plugin.addCommand({ id: 'hosting-check-current', name: '检查当前文章的托管图片', callback: () => {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== 'md') { new Notice('请先打开需要检查的 Markdown 文稿。'); return; }
      this.openMaintenance(file.path, true);
    } });
    this.plugin.addCommand({ id: 'hosting-check-published', name: '检查全部已发布图片', callback: () => this.openMaintenance(undefined, true, true) });
  }

  get api(): HostingApi {
    return { version: 1, preserveHDR: this.plugin.settings.preserveHDR,
      lookup: id => {
        const asset = this.service.state.assets[id];
        return asset && currentRemote(asset)?.url;
      },
      resolve: (...args) => this.service.resolve(...args),
      prepare: (...args) => this.service.prepare(...args),
      complete: (...args) => this.service.complete(...args),
    };
  }

  async task(work: (progress: (text: string) => void) => Promise<void>, done: string, refresh?: () => void): Promise<void> {
    const notice = new Notice('正在处理图片托管任务…', 0);
    try { await work(text => notice.setMessage(text)); new Notice(done); }
    catch (error) { new Notice(error instanceof Error ? error.message : '图片托管任务失败。', 12_000); }
    finally { notice.hide(); refresh?.(); }
  }

  renderSettings(root: HTMLElement, refresh: () => void): void {
    root.createEl('h3', { text: '图床与发布' });
    root.createEl('p', { text: '本地图片始终保留。部署时将新图片随机、均匀地分配到已启用图床；已有图片复用链接。生成博客文章只整理清单，不上传。' });
    if (this.error || !this.service) { root.createEl('p', { text: this.error ?? '图床模块尚未就绪。' }); return; }
    const state = this.service.state;
    for (const host of state.hosts) {
      const section = root.createDiv({ cls: 'nw-host-section' });
      new Setting(section).setName(host.name).setDesc(host.verifiedAt ? `已验证 · ${new Date(host.verifiedAt).toLocaleString()}` : '尚未验证，先保存密钥，再验证上传与直链。')
        .addToggle(toggle => toggle.setValue(host.enabled).setDisabled(!host.verifiedAt || this.service.busy).onChange(value => {
          void this.task(async () => this.service.exclusive(async () => { host.enabled = value; await this.service.save(); }), value ? '已加入随机分配。' : '已停止接收新图片，旧链接仍保留。', refresh);
        }));
      let key = '';
      new Setting(section).setName('API 密钥').setDesc('保存在 Obsidian 密钥存储中；留空保持现有密钥。')
        .addText(text => {
          text.inputEl.type = 'password'; text.inputEl.autocomplete = 'new-password';
          text.setPlaceholder(this.app.secretStorage?.getSecret(secretId(host.id)) ? '已保存密钥' : '输入 API 密钥').onChange(value => { key = value.trim(); });
        })
        .addButton(button => button.setButtonText('保存密钥').setDisabled(this.service.busy).onClick(() => {
          if (!key) { new Notice('请输入新的 API 密钥。'); return; }
          void this.task(async () => this.service.exclusive(async () => {
            if (!this.app.secretStorage) throw new Error('需要 Obsidian 1.11.4 或更高版本的密钥存储。');
            this.app.secretStorage.setSecret(secretId(host.id), key);
            host.enabled = false; delete host.verifiedAt; delete host.lastError;
            await this.service.save();
          }), '密钥已保存，请验证后启用。', refresh);
        }));
      new Setting(section).setName('连接验证').setDesc('上传一张微小测试图片并读取直链；测试图片会保留在图床。')
        .addButton(button => button.setButtonText('获取密钥').onClick(() => window.open(providers[host.provider].docs)))
        .addButton(button => button.setButtonText('验证上传与直链').setDisabled(this.service.busy).onClick(() => {
          void this.task(async () => this.service.exclusive(async () => {
            try {
              const token = this.app.secretStorage?.getSecret(secretId(host.id)) ?? '';
              host.testUrl = await uploadImage(transport, host, token, probe, 'image/png');
              const checked = await checkImage(transport, host.testUrl, host.provider, decode);
              if (checked.health !== 'ok') throw new Error(checked.error);
              host.verifiedAt = Date.now(); delete host.lastError;
            } catch (error) {
              host.enabled = false; delete host.verifiedAt;
              host.lastError = error instanceof Error ? error.message : '验证失败。'; throw error;
            } finally { await this.service.save(); }
          }), '上传和直链验证通过，可以启用此图床。', refresh);
        }));
      if (host.lastError) section.createEl('p', { cls: 'nw-host-error', text: host.lastError });
    }
    new Setting(root).setName('托管维护').setDesc('检查当前文章、全部已发布图片或指定图床；失效时从本地副本切换到其他图床。')
      .addButton(button => button.setButtonText('管理图片').onClick(() => this.openMaintenance()));
    root.createEl('p', { cls: 'setting-item-description', text: '更换图床后需重新发布，线上页面才会使用新地址。图床直链是公开链接。本模块不会删除本地原图或远程历史副本。' });
  }

  openMaintenance(owner?: string, check = false, publishedOnly = false): void {
    if (!this.service) { new Notice(this.error ?? '图床模块尚未就绪。'); return; }
    new HostingModal(this, owner, check, publishedOnly).open();
  }
}

class HostingModal extends Modal {
  private host = '';
  private query = '';
  private selected = new Set<string>();
  constructor(private hosting: ImageHosting, private owner?: string, private checkOnOpen = false, private publishedOnly = false) { super(hosting.app); }
  private assets(): Asset[] {
    const service = this.hosting.service;
    const published = new Set(service.usages().map(usage => usage.assetId));
    return Object.values(service.state.assets).filter(asset =>
      (!this.owner || asset.owners.includes(this.owner)) && (!this.publishedOnly || published.has(asset.id)) &&
      (!this.host || currentRemote(asset)?.hostId === this.host) &&
      (!this.query || [asset.name, ...asset.paths, ...asset.owners].some(value => value.toLowerCase().includes(this.query.toLowerCase()))));
  }
  onOpen(): void {
    this.modalEl.addClass('nw-host-maintenance'); this.render();
    if (this.checkOnOpen) void this.runCheck();
  }
  private async runCheck(): Promise<void> {
    const ids = this.selected.size ? [...this.selected] : this.assets().map(asset => asset.id);
    await this.hosting.task(progress => this.hosting.service.check(ids, progress), `已检查 ${ids.length} 张图片。`, () => this.render());
  }
  private render(): void {
    const root = this.contentEl; root.empty();
    const service = this.hosting.service;
    root.createEl('h2', { text: '图片托管维护' });
    root.createEl('p', { text: this.owner ? `当前文章：${this.owner}` : '本地原图和发布副本始终保留；检查只读取远程图片，切换会上传到其他已启用图床。' });
    new Setting(root).setName('查看范围')
      .addDropdown(dropdown => dropdown.addOptions({ all: '全部已记录图片', published: '已发布图片' }).setValue(this.publishedOnly ? 'published' : 'all').onChange(value => { this.publishedOnly = value === 'published'; this.selected.clear(); this.render(); }))
      .addDropdown(dropdown => {
        dropdown.addOption('', '全部图床');
        for (const host of service.state.hosts) dropdown.addOption(host.id, host.name);
        dropdown.setValue(this.host).onChange(value => { this.host = value; this.selected.clear(); this.render(); });
      });
    new Setting(root).setName('查找图片或文章').addSearch(search => search.setValue(this.query).setPlaceholder('名称或路径').onChange(value => { this.query = value; this.selected.clear(); this.renderRows(list); }));
    new Setting(root).setName('维护操作').setDesc('未勾选时检查当前列表；切换仅处理勾选图片。补传后显示“待重新发布”。')
      .addButton(button => button.setButtonText('检查可用性').setDisabled(service.busy).onClick(() => void this.runCheck()))
      .addButton(button => button.setButtonText('切换所选图床').setDisabled(service.busy).onClick(() => {
        if (!this.selected.size) { new Notice('请先勾选需要切换的图片。'); return; }
        void this.hosting.task(progress => service.repair([...this.selected], progress, true), '已补传到其他图床，请重新发布受影响的文章。', () => this.render());
      }));
    const list = root.createDiv({ cls: 'nw-host-assets' });
    this.renderRows(list);
    new Setting(root).setName('更新线上页面').setDesc('重新生成所有允许发布的文章，并沿用现有部署确认流程。')
      .addButton(button => button.setButtonText('重新发布').setDisabled(service.busy).onClick(() => {
        const actions = (this.app as App & { plugins?: { plugins?: Record<string, { runAction?: (id: string) => Promise<void> }> } }).plugins?.plugins?.['notes-actions'];
        if (!actions?.runAction) { new Notice('请启用“仓库动作”插件后执行“构建并部署博客”。'); return; }
        this.close(); void actions.runAction('deploy-blog');
      }));
  }
  private renderRows(list: HTMLElement): void {
    list.empty();
    const service = this.hosting.service, assets = this.assets();
    list.createEl('p', { text: `${assets.length} 张图片` });
    if (!assets.length) { list.createEl('p', { text: '暂无记录。生成博客文章后，会自动收集待发布的图片。' }); return; }
    for (const asset of assets) {
      const remote = currentRemote(asset);
      const usages = service.usages().filter(usage => usage.assetId === asset.id);
      const pending = remote && usages.some(usage => usage.url !== remote.url);
      const host = service.state.hosts.find(host => host.id === remote?.hostId);
      const description = [host?.name ?? '待上传', remote ? healthNames[remote.health] : '仅本地',
        pending ? '待重新发布' : usages.length ? '已发布' : '尚未发布', `${Math.ceil(asset.size / 1024)} KB`,
        remote?.checkedAt ? `检查于 ${new Date(remote.checkedAt).toLocaleString()}` : '', remote?.error ?? '',
        `引用文章：${asset.owners.join('、')}`].filter(Boolean).join(' · ');
      const row = new Setting(list).setName(asset.name).setDesc(description)
        .addToggle(toggle => { toggle.toggleEl.setAttribute('aria-label', `选择 ${asset.name}`); toggle.setValue(this.selected.has(asset.id)).onChange(value => { if (value) this.selected.add(asset.id); else this.selected.delete(asset.id); }); });
      if (remote) row.addButton(button => button.setButtonText('复制链接').onClick(() => void navigator.clipboard.writeText(remote.url).then(() => new Notice('已复制图片链接。'))));
    }
  }
  onClose(): void { this.contentEl.empty(); }
}
