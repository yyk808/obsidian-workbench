import { ItemView, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import type NotesWorkbench from './main';
import type { Snapshot } from './render';
import { revealOutput, writeHtml, writePdf } from './output';

export const VIEW_TYPE = 'notes-workbench-preview';

export class WorkbenchView extends ItemView {
  private frame!: HTMLIFrameElement;
  private status!: HTMLElement;
  private snapshot: Snapshot | null = null;
  private revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private queued = false;
  private closed = false;
  private exporting = false;

  constructor(leaf: WorkspaceLeaf, private plugin: NotesWorkbench) { super(leaf); }
  getViewType(): string { return VIEW_TYPE; }
  getDisplayText(): string { return '文稿预览'; }
  getIcon(): string { return 'book-open-check'; }

  async onOpen(): Promise<void> {
    this.closed = false;
    this.contentEl.empty();
    this.contentEl.style.cssText = 'display:flex;flex-direction:column;padding:12px;';
    const actions = this.contentEl.createDiv({ cls: 'nw-actions' });
    this.status = actions.createSpan({ cls: 'nw-status', text: '选择一篇文稿' });
    for (const [name, action] of [
      ['刷新', () => this.queueRefresh()],
      ['导出 PDF', () => void this.export('pdf')],
      ['保存 HTML', () => void this.export('html')]
    ] as const) {
      const button = actions.createEl('button', { text: name });
      this.registerDomEvent(button, 'click', action);
    }
    this.frame = this.contentEl.createEl('iframe', { cls: 'nw-preview', attr: { sandbox: 'allow-scripts', title: '文稿预览，与 HTML 和 PDF 共用渲染结果' } });
    this.registerEvent(this.app.workspace.on('file-open', file => {
      if (file?.extension === 'md') { this.plugin.lastFile = file; this.queueRefresh(); }
    }));
    this.registerEvent(this.app.vault.on('modify', file => {
      if (file.path === this.plugin.lastFile?.path) this.queueRefresh();
    }));
    this.queueRefresh();
  }

  queueRefresh(): void {
    this.revision++;
    this.snapshot = null;
    if (!this.plugin.lastFile && this.frame) { this.frame.srcdoc = ''; this.status.setText('选择一篇文稿'); }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.refresh(), 450);
  }

  async refresh(): Promise<void> {
    if (this.closed) return;
    if (this.running) { this.queued = true; return; }
    const file = this.plugin.lastFile;
    if (!(file instanceof TFile) || file.extension !== 'md') return;
    const revision = this.revision;
    this.running = true;
    this.status.setText('正在渲染完整文稿…');
    try {
      const snapshot = await this.plugin.renderer.render(file);
      if (this.closed || revision !== this.revision) return;
      this.snapshot = snapshot;
      this.frame.srcdoc = snapshot.html;
      this.status.setText(snapshot.warnings.length ? `${snapshot.warnings.length} 个资源问题（悬停查看）` : file.basename);
      this.status.title = snapshot.warnings.join('\n') || '连续纸面预览；PDF 按 A4 自动分页。';
    } catch (error) {
      if (!this.closed) {
        this.status.setText('预览失败');
        this.status.title = String(error);
        new Notice(String(error), 10000);
      }
    } finally {
      this.running = false;
      if (this.queued && !this.closed) { this.queued = false; void this.refresh(); }
    }
  }

  private async export(format: 'pdf' | 'html'): Promise<void> {
    if (this.exporting) return;
    if (!this.snapshot || this.running) { new Notice('文稿正在更新，请等待预览完成。'); return; }
    this.exporting = true;
    try {
      const destination = await (format === 'pdf' ? writePdf : writeHtml)(this.app, this.plugin.settings, this.snapshot);
      new Notice(`已保存 ${format.toUpperCase()}`);
      revealOutput(destination);
    } catch (error) { new Notice(String(error), 10000); }
    finally { this.exporting = false; }
  }

  async onClose(): Promise<void> {
    this.closed = true; this.revision++;
    clearTimeout(this.timer); this.frame.srcdoc = ''; this.snapshot = null;
  }
}
