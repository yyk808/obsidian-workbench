import { ItemView, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import type NotesWorkbench from '../main';
import type { PrivateDocument } from './crypto';

export const PRIVATE_VIEW_TYPE = 'notes-workbench-private';

export class PrivateView extends ItemView {
  private selected: PrivateDocument | null = null;
  private titleInput: HTMLInputElement | null = null;
  private bodyInput: HTMLTextAreaElement | null = null;
  private status: HTMLElement | null = null;
  private revision = 0;
  private savedRevision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private saveQueue: Promise<void> = Promise.resolve();
  private failure: Error | null = null;
  private locked = true;

  constructor(leaf: WorkspaceLeaf, private plugin: NotesWorkbench) { super(leaf); }
  get isUnlocked(): boolean { return !this.locked; }
  getViewType(): string { return PRIVATE_VIEW_TYPE; }
  getDisplayText(): string { return '私密文档'; }
  getIcon(): string { return 'lock-keyhole'; }

  async onOpen(): Promise<void> {
    this.showLoading();
    try { await this.plugin.privateStore.open(); this.render(); }
    catch (error) { this.showError(error); }
  }

  private showLoading(): void {
    this.contentEl.empty();
    this.contentEl.createEl('p', { cls: 'nw-private-message', text: '正在打开私密文档…' });
  }

  private showError(error: unknown): void {
    this.contentEl.empty();
    this.contentEl.createEl('p', { cls: 'nw-private-message', text: String(error) });
  }

  private render(): void {
    this.locked = false;
    this.contentEl.empty();
    this.contentEl.addClass('nw-private-view');
    const toolbar = this.contentEl.createDiv({ cls: 'nw-private-toolbar' });
    toolbar.createEl('strong', { text: '私密文档' });
    const add = toolbar.createEl('button', { text: '新建' });
    add.addEventListener('click', () => void this.plugin.createPrivateDocument());
    const lock = toolbar.createEl('button', { text: '锁定' });
    lock.addEventListener('click', () => void this.lock());
    this.status = toolbar.createSpan({ cls: 'nw-private-status', text: '仅保存密文' });
    const layout = this.contentEl.createDiv({ cls: 'nw-private-layout' });
    const list = layout.createDiv({ cls: 'nw-private-list' });
    for (const doc of this.plugin.privateStore.documents) {
      const button = list.createEl('button', { text: doc.title || '未命名私密文档' });
      if (doc.id === this.selected?.id) button.addClass('is-active');
      button.addEventListener('click', () => {
        if (doc.path) void this.plugin.openPrivateDocument(doc.path);
        else { this.selected = doc; this.render(); }
      });
    }
    const editor = layout.createDiv({ cls: 'nw-private-editor' });
    if (!this.selected) {
      editor.createEl('p', { cls: 'nw-private-message', text: '选择文档或新建。私密内容不会进入普通笔记、搜索索引和发布流程。' });
    } else {
      this.titleInput = editor.createEl('input', { cls: 'nw-private-title', type: 'text', attr: { 'aria-label': '私密文档标题', autocomplete: 'off', spellcheck: 'false' } });
      this.titleInput.value = this.selected.title;
      this.bodyInput = editor.createEl('textarea', { cls: 'nw-private-body', attr: { 'aria-label': '私密文档内容', autocomplete: 'off', spellcheck: 'false' } });
      this.bodyInput.value = this.selected.body;
      this.titleInput.addEventListener('input', () => { if (!this.selected || !this.titleInput) return; this.selected.title = this.titleInput.value; this.markChanged(); });
      this.bodyInput.addEventListener('input', () => { if (!this.selected || !this.bodyInput) return; this.selected.body = this.bodyInput.value; this.markChanged(); });
    }
    this.resetIdle();
  }

  private markChanged(): void {
    if (this.selected) this.selected.updatedAt = new Date().toISOString();
    this.plugin.privateStore.markDirty();
    this.revision++;
    this.status?.setText('正在保存密文…');
    this.scheduleSave();
    this.resetIdle();
  }

  private scheduleSave(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 700);
  }

  private async flush(): Promise<void> {
    clearTimeout(this.timer);
    const revision = this.revision;
    this.saveQueue = this.saveQueue.catch(() => {}).then(async () => {
      if (revision <= this.savedRevision) return;
      await this.plugin.privateStore.save();
      this.savedRevision = revision;
      this.failure = null;
      if (this.revision === revision) this.status?.setText('已保存密文');
    });
    try { await this.saveQueue; }
    catch (error) {
      this.failure = error instanceof Error ? error : new Error(String(error));
      this.status?.setText('保存失败');
      new Notice(this.failure.message, 12000);
    }
  }

  private resetIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.lock(), 10 * 60_000);
  }

  private async lock(): Promise<void> {
    await this.flush();
    clearTimeout(this.idleTimer);
    if (this.failure) {
      this.status?.setText('保存失败，暂未锁定');
      return;
    }
    if (this.titleInput) this.titleInput.value = '';
    if (this.bodyInput) this.bodyInput.value = '';
    this.selected = null;
    this.locked = true;
    this.plugin.maybeLockPrivateStore(undefined, true);
    this.contentEl.empty();
    const button = this.contentEl.createEl('button', { text: '解锁私密文档', cls: 'nw-private-unlock' });
    button.addEventListener('click', async () => {
      this.showLoading();
      try { await this.plugin.privateStore.open(); this.render(); }
      catch (error) { this.showError(error); }
    });
  }

  async importFile(file: TFile): Promise<void> {
    if (!this.plugin.privateStore.isOpen) await this.plugin.privateStore.open();
    await this.flush();
    if (this.failure) throw this.failure;
    const doc = await this.plugin.privateStore.import(file);
    this.selected = doc.path ? null : doc;
    this.revision++;
    this.savedRevision = this.revision;
    this.render();
  }

  async onClose(): Promise<void> {
    clearTimeout(this.idleTimer);
    await this.flush();
    if (this.failure) {
      // Retain the in-memory draft for a later reopen rather than discarding it.
      new Notice('私密文档未能保存，草稿暂留在当前 Obsidian 会话中。', 12000);
      return;
    }
    if (this.titleInput) this.titleInput.value = '';
    if (this.bodyInput) this.bodyInput.value = '';
    this.plugin.maybeLockPrivateStore(undefined, true);
    this.selected = null;
    this.locked = true;
  }
}
