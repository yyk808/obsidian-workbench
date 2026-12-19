import { MarkdownView, Notice, TFile, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import type NotesWorkbench from '../main';
import type { PrivateDocument } from './crypto';
import { PRIVATE_PLACEHOLDER } from './policy';

export const PRIVATE_FILE_VIEW_TYPE = 'notes-workbench-private-file';

/** Native Markdown editor with encrypted-only saves and a marker-only vault file. */
export class PrivateFileView extends MarkdownView {
  private doc: PrivateDocument | null = null;
  private loading = false;
  private ready = false;
  private locked = false;
  private lastSavedBody = '';
  private failure: Error | null = null;
  private saveQueue: Promise<void> = Promise.resolve();
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private lockCover: HTMLElement | null = null;

  constructor(leaf: WorkspaceLeaf, private plugin: NotesWorkbench) { super(leaf); }
  getViewType(): string { return PRIVATE_FILE_VIEW_TYPE; }
  getIcon(): string { return 'file-lock-2'; }
  // This view is entered explicitly for a verified private marker. If it
  // accepts every .md file, Obsidian reuses it when a normal note is opened.
  canAcceptExtension(_extension: string): boolean { return false; }
  get hasOpenDocument(): boolean { return this.ready && !this.locked && this.doc !== null; }

  protected async onOpen(): Promise<void> {
    await super.onOpen();
    this.contentEl.addClass('nw-private-native-view');
    this.addAction('lock-keyhole', '锁定私密文档', () => void this.lock());
    for (const event of ['keydown', 'pointerdown', 'input'] as const) {
      this.registerDomEvent(this.contentEl, event, () => { if (this.hasOpenDocument) this.resetIdle(); });
    }
  }

  async onLoadFile(file: TFile): Promise<void> {
    this.ready = false;
    this.loading = true;
    this.locked = false;
    this.lockCover?.remove(); this.lockCover = null;
    try {
      const doc = await this.plugin.privateStore.requireEntry(file);
      this.doc = doc;
      await super.onLoadFile(file);
      super.setViewData(doc.body, true);
      this.lastSavedBody = doc.body;
      this.failure = null;
      this.ready = true;
      this.plugin.privateFileViews.add(this);
      this.resetIdle();
    } catch (error) {
      this.doc = null;
      super.setViewData('', true);
      this.showCover(String(error), false);
    } finally { this.loading = false; }
  }

  setViewData(data: string, clear: boolean): void {
    if (this.loading || (this.doc && data === PRIVATE_PLACEHOLDER)) return;
    super.setViewData(data, clear);
  }

  async setState(state: any, result: ViewStateResult): Promise<void> {
    if (this.ready) await this.save();
    this.ready = false;
    try {
      await super.setState(state, result);
      if (this.doc && !this.locked) super.setViewData(this.doc.body, false);
    } finally { this.ready = this.doc !== null && !this.locked; }
  }

  async save(_clear?: boolean): Promise<void> {
    if (!this.ready || !this.doc || !this.file) return;
    const body = super.getViewData();
    if (body === this.lastSavedBody && !this.failure && !this.plugin.privateStore.isDirty) return;
    const doc = this.doc;
    const file = this.file;
    doc.body = body;
    doc.updatedAt = new Date().toISOString();
    this.plugin.privateStore.markDirty();
    const next = this.saveQueue.catch(() => {}).then(async () => {
      if ((await this.app.vault.read(file)) !== PRIVATE_PLACEHOLDER) throw new Error('私密入口已被外部修改；密文未覆盖。');
      await this.plugin.privateStore.save();
      this.lastSavedBody = body;
      this.failure = null;
    });
    this.saveQueue = next;
    try { await next; }
    catch (error) {
      this.failure = error instanceof Error ? error : new Error(String(error));
      new Notice(`私密文档保存失败：${this.failure.message}`, 12000);
      throw this.failure;
    }
  }

  private resetIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => void this.lock(), 10 * 60_000);
  }

  private showCover(message: string, unlock: boolean): void {
    this.lockCover?.remove();
    this.lockCover = this.contentEl.createDiv({ cls: 'nw-private-lock-cover' });
    this.lockCover.createEl('p', { text: message });
    if (unlock) this.lockCover.createEl('button', { text: '解锁私密文档' })
      .addEventListener('click', () => void this.unlock());
  }

  private async lock(): Promise<void> {
    if (!this.hasOpenDocument) return;
    try { await this.save(); }
    catch { return; }
    clearTimeout(this.idleTimer);
    this.ready = false;
    this.locked = true;
    super.setViewData('', true);
    this.doc = null;
    this.showCover('私密文档已锁定', true);
    this.plugin.maybeLockPrivateStore(this);
  }

  private async unlock(): Promise<void> {
    if (!this.file) return;
    try {
      const doc = await this.plugin.privateStore.requireEntry(this.file);
      this.doc = doc;
      this.lastSavedBody = doc.body;
      super.setViewData(doc.body, true);
      this.locked = false;
      this.ready = true;
      this.failure = null;
      this.lockCover?.remove(); this.lockCover = null;
      this.resetIdle();
    } catch (error) { this.showCover(String(error), true); }
  }

  async onUnloadFile(file: TFile): Promise<void> {
    clearTimeout(this.idleTimer);
    try { await this.save(); }
    catch { new Notice('私密文档未能保存，草稿暂留在当前 Obsidian 会话中。', 12000); }
    this.ready = false;
    super.setViewData('', true);
    await super.onUnloadFile(file);
    this.doc = null;
    this.lockCover?.remove(); this.lockCover = null;
    this.plugin.privateFileViews.delete(this);
    this.plugin.maybeLockPrivateStore();
  }
}
