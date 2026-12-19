import { ItemView, Modal, Notice, Setting, type WorkspaceLeaf } from 'obsidian';
import { archiveId, sha256, type ArchiveBundle } from './model';
import { archiveZip, proofLabel } from './viewer';
import type { ArchiveService } from './service';
import { editCapturedPage } from './capture';

export const ARCHIVE_VIEW = 'notes-workbench-archive';
export class ArchiveView extends ItemView {
  private url = '';
  private current?: ArchiveBundle;
  private baseline?: string;
  private candidate?: ArchiveBundle;
  private candidateBase?: string;
  private showingCandidate = true;
  private closed = false;
  private busy = false;
  private controller?: AbortController;
  private status!: HTMLElement;
  private panel!: HTMLElement;
  private actions!: HTMLElement;
  private urlInput!: HTMLInputElement;
  private waitInput!: HTMLInputElement;
  private scrollInput!: HTMLInputElement;
  private tab = 'page';
  private revision = 0;
  constructor(leaf: WorkspaceLeaf, readonly archives: ArchiveService) { super(leaf); }
  getViewType(): string { return ARCHIVE_VIEW; }
  getDisplayText(): string { return this.current?.display?.title || this.current?.manifest.title || '网页存档'; }
  getIcon(): string { return 'archive'; }
  getState(): Record<string, unknown> { return { url: this.url }; }
  async setState(state: { url?: string }, result: any): Promise<void> {
    this.controller?.abort(); this.url = state.url || ''; this.current = undefined; this.candidate = undefined;
    await super.setState(state, result); if (this.urlInput) { this.urlInput.value = this.url; await this.reload(); }
  }
  async onOpen(): Promise<void> {
    this.closed = false; this.contentEl.empty(); this.contentEl.addClass('nw-archive-view');
    const form = this.contentEl.createDiv({ cls: 'nw-archive-form' });
    this.urlInput = form.createEl('input', { type: 'url', placeholder: 'https://example.com/article', attr: { 'aria-label': '需要存档的网页地址' } }); this.urlInput.value = this.url;
    const fetch = form.createEl('button', { text: '抓取 / 重新抓取' }); fetch.onclick = () => void this.capture();
    const options = this.contentEl.createDiv({ cls: 'nw-archive-options' });
    const wait = options.createEl('label', { text: '加载后等待（秒） ' });
    this.waitInput = wait.createEl('input', { type: 'number', value: '2', attr: { min: '0.25', max: '15', step: '0.5' } });
    const scroll = options.createEl('label'); this.scrollInput = scroll.createEl('input', { type: 'checkbox' }); this.scrollInput.checked = true; scroll.appendText(' 滚动加载长页面');
    this.status = this.contentEl.createDiv({ cls: 'nw-archive-status', attr: { role: 'status' } });
    this.actions = this.contentEl.createDiv({ cls: 'nw-archive-actions' });
    this.panel = this.contentEl.createDiv({ cls: 'nw-archive-panel' });
    const update = () => { if (!this.busy && !this.closed) void this.reload(); };
    this.archives.listeners.add(update); this.register(() => this.archives.listeners.delete(update));
    await this.reload();
  }
  private async reload(): Promise<void> {
    const revision = ++this.revision;
    try {
      this.baseline = this.url ? await this.archives.store.currentHash(archiveId(this.url)) : undefined;
      const bundle = this.url ? await this.archives.forUrl(this.url) : undefined;
      if (this.closed || revision !== this.revision) return;
      this.current = bundle; this.draw();
    } catch (error) { if (!this.closed) { this.status.setText(String(error)); this.draw(false); } }
  }
  private draw(updateStatus = true): void {
    this.actions.empty(); this.panel.empty();
    const bundle = this.candidate && this.showingCandidate ? this.candidate : this.current;
    const button = (text: string, action: () => void) => { const b = this.actions.createEl('button', { text }); b.onclick = action; b.disabled = this.busy; return b; };
    if (this.candidate) {
      button('采用新快照并替换', () => void this.adopt()).addClass('mod-cta');
      button(this.showingCandidate ? '对照当前快照' : '查看新快照', () => { this.showingCandidate = !this.showingCandidate; this.draw(); });
      button('放弃新快照', () => { this.candidate = undefined; this.draw(); });
    }
    if (!bundle) {
      if (updateStatus) this.status.setText(this.url ? '尚未保存这个 URL，可以开始抓取。' : '选择已存档网页，或输入 URL 创建快照。');
      for (const m of [...this.archives.store.index.values()].sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))) {
        const entry = this.panel.createEl('button', { cls: 'nw-archive-entry', text: `${m.title} · ${m.finishedAt.slice(0, 10)}` });
        entry.onclick = () => { this.url = m.url; this.urlInput.value = this.url; void this.reload(); };
      }
      return;
    }
    const candidate = bundle === this.candidate;
    if (updateStatus) this.status.setText(`${candidate ? '待采用的新快照' : '当前快照'}${bundle.manifest.edited ? ' · 手动编辑副本' : ''} · 本机记录 ${bundle.manifest.finishedAt} · ${candidate ? '采用后申请时间证明' : proofLabel(bundle)}`);
    button('打开原网页', () => window.open(bundle.manifest.url, '_blank', 'noopener,noreferrer'));
    button('下载存档包', () => {
      const url = URL.createObjectURL(new Blob([Uint8Array.from(archiveZip(bundle)).buffer], { type: 'application/zip' }));
      const a = document.createElement('a'); a.href = url; a.download = 'archive-' + bundle.manifest.id + '.zip'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    });
    if (!candidate) {
      button('编辑保存内容', () => new EditArchive(this.app, bundle, next => { if (!this.closed) { this.candidate = next; this.candidateBase = sha256(bundle.manifestBytes); this.showingCandidate = true; this.draw(); } }).open());
      button('检查时间证明', () => { this.status.setText('正在检查时间证明…'); void this.archives.refresh(bundle.manifest.id); });
      button('标题、备注与发布', () => new ArchiveSettings(this.app, bundle, async display => { await this.archives.store.updateDisplay(bundle.manifest.id, display); this.archives.changed(); }).open());
      button('删除存档', () => new DeleteArchive(this.app, async () => {
        await this.archives.store.remove(bundle.manifest.id, sha256(bundle.manifestBytes)); this.current = undefined; this.archives.changed(); await this.reload();
      }).open());
    }
    const tabs = this.panel.createDiv({ cls: 'nw-archive-tabs' });
    for (const [key, name] of [['page', '网页'], ['image', '截图'], ['text', '正文'], ['info', '存档信息']]) {
      const b = tabs.createEl('button', { text: name, attr: { 'aria-pressed': String(this.tab === key) } }); b.onclick = () => { this.tab = key; this.draw(); };
    }
    const content = this.panel.createDiv({ cls: 'nw-archive-content' });
    if (this.tab === 'page') {
      const frame = content.createEl('iframe', { attr: { sandbox: '', title: '实际保存的离线网页' } });
      frame.onload = () => { frame.dataset.loaded = 'true'; };
      frame.srcdoc = bundle.files['page.html'].toString();
    } else if (this.tab === 'image') content.createEl('img', { attr: { src: 'data:image/webp;base64,' + bundle.files['screenshot.webp'].toString('base64'), alt: '抓取时的截图' } });
    else if (this.tab === 'text') content.createEl('pre', { text: bundle.files['content.txt'].toString() });
    else {
      content.createEl('p', { text: '文件完整性检查通过。本机时间是记录值；外部时间证明约束存在时间，不证明网页来源。' });
      if (bundle.manifest.edited) content.createEl('p', { text: `手动编辑副本，编辑时间：${bundle.manifest.editedAt}。` });
      for (const warning of bundle.manifest.warnings) content.createEl('p', { text: warning });
      if (bundle.verification?.error) content.createEl('p', { text: bundle.verification.error });
      if (bundle.verification?.checkedAt) content.createEl('p', { text: `上次核验：${bundle.verification.checkedAt}。确认状态依赖 Blockstream 与 mempool.space 区块 API，可下载凭证独立验证。` });
      content.createEl('pre', { text: bundle.manifestBytes.toString() });
    }
  }
  private async capture(): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.controller = new AbortController();
    const controller = this.controller;
    let success = false;
    try {
      const url = this.urlInput.value.trim(); archiveId(url);
      if (url !== this.url) { this.url = url; this.candidate = undefined; this.baseline = await this.archives.store.currentHash(archiveId(url)); this.current = await this.archives.forUrl(url).catch(() => undefined); }
      this.draw();
      const baseline = await this.archives.store.currentHash(archiveId(url));
      const bundle = await this.archives.capture(url, { waitMs: Number(this.waitInput.value) * 1000, scroll: this.scrollInput.checked }, message => { if (!this.closed) this.status.setText(message); }, controller.signal);
      if (!this.closed && this.controller === controller && !controller.signal.aborted) {
        if (this.urlInput.value.trim() !== url) throw new Error('地址已改变，请重新抓取。');
        this.candidate = bundle; this.candidateBase = baseline; this.showingCandidate = true; this.tab = 'page'; success = true;
      }
    } catch (error) { if (!this.closed) { this.status.setText(String(error)); new Notice(String(error)); } }
    finally { this.busy = false; if (!this.closed) this.draw(success); }
  }
  private async adopt(): Promise<void> {
    if (!this.candidate || this.busy) return;
    this.busy = true;
    try {
      await this.archives.adopt(this.candidate, this.candidateBase);
      this.current = this.candidate; this.candidate = undefined; new Notice('快照已替换，旧数据已删除。');
    } catch (error) { new Notice(String(error)); }
    finally { this.busy = false; if (!this.closed) await this.reload(); }
  }
  async onClose(): Promise<void> { this.closed = true; this.revision++; this.controller?.abort(); this.candidate = undefined; this.current = undefined; this.contentEl.empty(); }
}

class EditArchive extends Modal {
  constructor(app: any, private bundle: ArchiveBundle, private ready: (bundle: ArchiveBundle) => void) { super(app); }
  onOpen(): void {
    this.setTitle('编辑保存内容'); this.modalEl.addClass('nw-archive-edit');
    this.contentEl.createEl('p', { text: '点击网页正文直接修改。生成预览后再决定是否采用；采用时将重新申请时间证明，并标记为手动编辑副本。' });
    const status = this.contentEl.createDiv({ attr: { role: 'status' } });
    const frame = this.contentEl.createEl('iframe', { attr: { sandbox: 'allow-same-origin', title: '编辑已保存的网页正文' } });
    frame.onload = () => { if (frame.contentDocument) { frame.contentDocument.body.contentEditable = 'true'; frame.contentDocument.body.spellcheck = false; } };
    frame.srcdoc = this.bundle.files['page.html'].toString();
    new Setting(this.contentEl).addButton(b => b.setButtonText('取消').onClick(() => this.close())).addButton(b => b.setButtonText('生成修改预览').setCta().onClick(async () => {
      const doc = frame.contentDocument; if (!doc) return;
      b.setDisabled(true); status.setText('正在生成新的截图和清单…');
      try { const next = await editCapturedPage(this.bundle, doc.documentElement.outerHTML); if (this.contentEl.isConnected) { this.ready(next); this.close(); } }
      catch (error) { status.setText(String(error)); }
      finally { b.setDisabled(false); }
    }));
  }
  onClose(): void { this.contentEl.empty(); }
}

class ArchiveSettings extends Modal {
  constructor(app: any, private bundle: ArchiveBundle, private save: (display: { title: string; note: string; publish: boolean }) => Promise<void>) { super(app); }
  onOpen(): void {
    this.setTitle('快照显示与发布');
    const display = { title: '', note: '', publish: true, ...this.bundle.display };
    new Setting(this.contentEl).setName('展示标题').addText(input => input.setValue(display.title).setPlaceholder(this.bundle.manifest.title).onChange(value => display.title = value.slice(0, 300)));
    new Setting(this.contentEl).setName('备注').addTextArea(input => input.setValue(display.note).onChange(value => display.note = value.slice(0, 5000)));
    new Setting(this.contentEl).setName('随引用它的公开文章发布').setDesc('关闭时仅在本地查看。').addToggle(input => input.setValue(display.publish).onChange(value => display.publish = value));
    new Setting(this.contentEl).addButton(b => b.setButtonText('保存').setCta().onClick(async () => { try { await this.save(display); this.close(); } catch (error) { new Notice(String(error)); } }));
  }
  onClose(): void { this.contentEl.empty(); }
}
class DeleteArchive extends Modal {
  constructor(app: any, private remove: () => Promise<void>) { super(app); }
  onOpen(): void {
    this.setTitle('删除这份存档？'); this.contentEl.createEl('p', { text: '删除保存的网页、截图和凭证，文稿里的原 URL 保留。下次发布会移除对应的快照资源。' });
    new Setting(this.contentEl).addButton(b => b.setButtonText('取消').onClick(() => this.close())).addButton(b => b.setButtonText('删除存档').setWarning().onClick(async () => { try { await this.remove(); this.close(); } catch (error) { new Notice(String(error)); } }));
  }
  onClose(): void { this.contentEl.empty(); }
}
