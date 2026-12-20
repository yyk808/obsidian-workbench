import { Notice, Plugin, PluginSettingTab, Setting, TFile, type App, type WorkspaceLeaf } from 'obsidian';
import { DEFAULT_SETTINGS, type WorkbenchSettings } from './settings';
import { safeRelativeFolder } from './domain';
import { registerTypography } from './typography';
import { registerWriting } from './writing';
import { registerTables } from './tables';
import { registerFigures } from './figures';
import { registerLinkCards } from './link-cards';
import { ArchiveService, registerArchives } from './archives';
import { DocumentRenderer } from './render';
import { variableStyle } from './publication-meta';
import { WorkbenchView, VIEW_TYPE } from './view';
import { outputDirectory, revealOutput, writeHtml, writePdf } from './output';
import { SitePublisher } from './publish';
import documentCss from './document.css';
import widgetsCss from './widgets.css';
import { mountWidgets } from './widgets';
import { registerVisualBlock } from './visual-block';
import { registerWidgetSelection } from './widget-selection';
import { workbenchModule } from '../shared/settings';
import { integrationSettings } from './integrations';
import { PrivateStore } from './private/store';
import { PrivateView, PRIVATE_VIEW_TYPE } from './private/view';
import { PrivateFileView, PRIVATE_FILE_VIEW_TYPE } from './private/file-view';
import { refreshPrivateAlias, scanPrivateAliases } from './private/aliases';
import { isPrivatePath, registerPrivateAlias, unregisterPrivateAlias } from './private/policy';
import { installPrivateWriteGuard } from './private/guard';
import { PropertyEnhancements } from './properties';
import { imageHostingApi } from './hosted-resources';

class WorkbenchBase extends Plugin {}
const PRIVATE_TABS_KEY = 'notes-workbench-private-tabs-v1';

export default class NotesWorkbench extends workbenchModule(WorkbenchBase) {
  declare settings: WorkbenchSettings;
  renderer!: DocumentRenderer;
  lastFile: TFile | null = null;
  private documentStyle!: HTMLStyleElement;
  private busy = false;
  private publicationTicket?: { id: string; site: string };
  private privateRoutingTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly privateRoutingLeaves = new WeakSet<WorkspaceLeaf>();
  privateStore!: PrivateStore;
  propertyEnhancements!: PropertyEnhancements;
  archives!: ArchiveService;
  readonly privateFileViews = new Set<PrivateFileView>();
  readonly suiteApi = {
    version: 1,
    isPrivatePath,
    prepareSync: async () => this.prepareSync(),
    previewSources: () => this.publisher.previewSources(),
    exportSources: async (progress: (message: string) => void) => {
      if (this.busy) throw new Error('正在处理另一项输出或发布任务。');
      this.busy = true;
      try { return await this.publisher.exportSources(progress); }
      finally { this.busy = false; }
    },
    generateLocal: (progress: (text: string) => void) => this.generateLocal(progress),
    preparePublication: async (progress?: (text: string) => void) => this.preparePublication(progress),
    completePublication: async (ticket: string) => this.completePublication(ticket),
    cancelPublication: (ticket: string) => this.cancelPublication(ticket),
  };

  async prepareSync(): Promise<void> {
    if (!this.privateStore) throw new Error('私密文档模块尚未完成初始化。');
    for (const view of this.privateFileViews) if (view.hasOpenDocument) await view.save();
    await this.privateStore.flush();
  }

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    this.documentStyle = document.head.createEl('style', { attr: { id: 'notes-workbench-document' } });
    document.body.classList.add('notes-workbench');
    this.applyStyles();
    this.register(() => {
      this.documentStyle.remove();
      document.body.classList.remove('notes-workbench', 'nw-center-images');
    });
    registerTypography(this);
    registerVisualBlock(this);
    registerWidgetSelection(this);
    this.registerMarkdownPostProcessor(el => {
      if (!el.closest('.nw-render-host')) mountWidgets(el);
    });
    const mountLiveWidgets = (scope: ParentNode = document): void => {
      scope.querySelectorAll<HTMLElement>('.nw-widget[data-nw-widget]').forEach(widget => {
        if (widget.closest('.markdown-source-view.is-live-preview')) mountWidgets(widget);
      });
      if (scope.nodeType === 1) {
        const widget = scope as HTMLElement;
        if (widget.matches('.nw-widget[data-nw-widget]') && widget.closest('.markdown-source-view.is-live-preview')) mountWidgets(widget);
      }
    };
    const liveWidgetObserver = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as HTMLElement;
        if (element.matches('.nw-widget[data-nw-widget]') || element.querySelector('.nw-widget[data-nw-widget]')) mountLiveWidgets(element);
      }
    });
    liveWidgetObserver.observe(document.body, { childList: true, subtree: true });
    this.register(() => liveWidgetObserver.disconnect());
    mountLiveWidgets();
    this.app.workspace.onLayoutReady(() => mountLiveWidgets());
    registerWriting(this);
    this.archives = new ArchiveService(this.app);
    try { await this.archives.init(); registerArchives(this, this.archives); }
    catch (error) { new Notice(`网页存档初始化失败：${String(error)}`, 10000); }
    registerLinkCards(this);
    registerTables(this);
    registerFigures(this);
    this.propertyEnhancements = new PropertyEnhancements(this);
    this.app.workspace.onLayoutReady(() => this.propertyEnhancements.setEnabled(this.settings.enhanceProperties));
    this.privateStore = new PrivateStore(this.app);
    this.registerView(PRIVATE_VIEW_TYPE, leaf => new PrivateView(leaf, this));
    this.registerView(PRIVATE_FILE_VIEW_TYPE, leaf => new PrivateFileView(leaf, this));
    this.registerExtensions(['nsec'], PRIVATE_VIEW_TYPE);
    await scanPrivateAliases(this.app);
    if (this.app.vault.getAbstractFileByPath('20 Private/private.nsec')) {
      try {
        await this.privateStore.open();
        for (const doc of this.privateStore.documents) if (doc.path) registerPrivateAlias(doc.path);
      } catch { /* The marker still identifies entries when the local key is unavailable. */ }
      finally { this.privateStore.lock(); }
    }
    this.register(installPrivateWriteGuard(this.app));
    this.registerEvent(this.app.vault.on('create', file => { if (file instanceof TFile) void refreshPrivateAlias(this.app, file); }));
    this.registerEvent(this.app.vault.on('modify', file => { if (file instanceof TFile) void refreshPrivateAlias(this.app, file); }));
    this.registerEvent(this.app.vault.on('rename', (file, previous) => {
      const wasPrivate = isPrivatePath(previous);
      if (wasPrivate && file instanceof TFile && file.extension === 'md') registerPrivateAlias(file.path);
      unregisterPrivateAlias(previous);
      if (file instanceof TFile) {
        void refreshPrivateAlias(this.app, file);
        if (wasPrivate && file.extension === 'md') void this.relinkPrivateEntry(previous, file.path);
      }
    }));
    // A deleted marker's encrypted document still owns its path. Keep the alias protected.
    // Obsidian can emit file-open before the leaf's view state has its new path,
    // especially while restoring tabs after a plugin reload. Route once the
    // layout settles, and repeat when a tab is activated or the layout changes.
    this.registerEvent(this.app.workspace.on('file-open', () => this.schedulePrivateRouting()));
    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.schedulePrivateRouting()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.schedulePrivateRouting()));
    this.app.workspace.onLayoutReady(() => this.schedulePrivateRouting());
    this.schedulePrivateRouting();
    this.register(() => { if (this.privateRoutingTimer) clearTimeout(this.privateRoutingTimer); });
    this.addCommand({ id: 'open-private', name: '打开私密文档', callback: () => void this.openPrivate() });
    this.addCommand({ id: 'encrypt-current', name: '将当前文稿转为私密文档', callback: () => void this.encryptCurrent() });
    this.lastFile = this.app.workspace.getActiveFile();
    this.registerView(VIEW_TYPE, leaf => new WorkbenchView(leaf, this));
    this.addRibbonIcon('book-open-check', '打开文稿预览', () => void this.openPreview());
    this.addCommand({ id: 'preview', name: '打开文稿预览（随写作更新）', callback: () => void this.openPreview() });
    this.addCommand({ id: 'export-pdf', name: '导出当前文稿为 PDF', callback: () => void this.exportCurrent('pdf') });
    this.addCommand({ id: 'export-html', name: '导出当前文稿为 HTML', callback: () => void this.exportCurrent('html') });
    this.addCommand({ id: 'rebuild-site', name: '强制重新渲染全部博客文章（仅本地）', callback: () => void this.buildSite(true) });
    this.addCommand({ id: 'build-site', name: '生成博客（仅已标记文章）', callback: () => void this.buildSite() });
    this.addSettingTab(new WorkbenchSettingTab(this.app, this));
    this.app.workspace.onLayoutReady(() => void this.restorePrivateTabs());
  }

  private async restorePrivateTabs(): Promise<void> {
    let saved: { at: number; paths: string[]; active?: string } | null = null;
    try {
      const raw = sessionStorage.getItem(PRIVATE_TABS_KEY);
      sessionStorage.removeItem(PRIVATE_TABS_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch { return; }
    if (!saved || Date.now() - saved.at > 30_000 || !Array.isArray(saved.paths)) return;
    for (const path of saved.paths) {
      if (typeof path !== 'string' || !isPrivatePath(path)) continue;
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) continue;
      const existing = this.app.workspace.getLeavesOfType(PRIVATE_FILE_VIEW_TYPE)
        .find(leaf => leaf.getViewState().state?.file === path);
      const leaf = existing ?? this.app.workspace.getLeavesOfType('empty')[0] ?? this.app.workspace.getLeaf('tab');
      try {
        if (!existing) await leaf.setViewState({ type: PRIVATE_FILE_VIEW_TYPE, state: { file: path }, active: path === saved.active });
        if (path === saved.active) await this.app.workspace.revealLeaf(leaf);
      } catch (error) { console.error('私密文稿标签恢复失败：', error); }
    }
  }

  applyStyles(): void {
    this.documentStyle.textContent = documentCss + '\n' + widgetsCss + `\nbody.notes-workbench{${variableStyle(this.settings)}}`;
    document.body.classList.toggle('nw-center-images', this.settings.centerImages);
    this.renderer = new DocumentRenderer(this.app, this.settings);
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings); this.applyStyles();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) (leaf.view as WorkbenchView).queueRefresh();
  }

  async openPreview(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (file?.extension === 'md') this.lastFile = file;
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf('split', 'vertical');
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    (leaf.view as WorkbenchView).queueRefresh();
  }

  /** Scriptable entry point also used by end-to-end acceptance checks. */
  async renderFile(path: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error('找不到文稿。');
    return this.renderer.render(file);
  }

  async openPrivate(): Promise<PrivateView> {
    let leaf = this.app.workspace.getLeavesOfType(PRIVATE_VIEW_TYPE)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf('tab');
      await leaf.setViewState({ type: PRIVATE_VIEW_TYPE, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    return leaf.view as PrivateView;
  }

  async openPrivateDocument(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || !isPrivatePath(path)) { new Notice('找不到私密文档入口。'); return; }
    const existing = [...this.privateFileViews].find(view => view.file?.path === path);
    if (existing) { await this.app.workspace.revealLeaf(existing.leaf); return; }
    const leaf = this.app.workspace.getLeaf('tab');
    await leaf.setViewState({ type: PRIVATE_FILE_VIEW_TYPE, state: { file: path }, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  async createPrivateDocument(): Promise<void> {
    const folder = '10 Source';
    let path = `${folder}/未命名私密文档.md`;
    for (let number = 2; this.app.vault.getAbstractFileByPath(path); number++) path = `${folder}/未命名私密文档 ${number}.md`;
    try {
      await this.privateStore.createEntry(path);
      await this.openPrivateDocument(path);
    } catch (error) { new Notice(String(error), 12000); }
  }

  private async relinkPrivateEntry(previous: string, current: string): Promise<void> {
    try {
      await this.privateStore.relinkEntry(previous, current);
      this.maybeLockPrivateStore();
    } catch (error) { new Notice(`私密文档移动后需修复入口：${String(error)}`, 12000); }
  }

  private schedulePrivateRouting(): void {
    if (this.privateRoutingTimer) return;
    this.privateRoutingTimer = setTimeout(() => {
      this.privateRoutingTimer = null;
      for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
        void this.routePrivateLeaf(leaf).catch(error => console.error('私密文稿打开失败：', error));
      }
      for (const leaf of this.app.workspace.getLeavesOfType(PRIVATE_FILE_VIEW_TYPE)) {
        void this.routeOrdinaryLeaf(leaf).catch(error => console.error('普通文稿视图恢复失败：', error));
      }
    }, 50);
  }

  private async routeOrdinaryLeaf(leaf: WorkspaceLeaf): Promise<void> {
    if (this.privateRoutingLeaves.has(leaf)) return;
    this.privateRoutingLeaves.add(leaf);
    try {
      const state = leaf.getViewState();
      const path = state.state?.file;
      if (state.type !== PRIVATE_FILE_VIEW_TYPE || typeof path !== 'string' || isPrivatePath(path)) return;
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile) || await refreshPrivateAlias(this.app, file)) return;
      if (leaf.getViewState().type !== PRIVATE_FILE_VIEW_TYPE || leaf.getViewState().state?.file !== path) return;
      await leaf.setViewState({ type: 'markdown', state: { file: path }, active: leaf === this.app.workspace.activeLeaf });
    } finally { this.privateRoutingLeaves.delete(leaf); }
  }

  private async routePrivateLeaf(leaf: WorkspaceLeaf): Promise<void> {
    if (this.privateRoutingLeaves.has(leaf)) return;
    this.privateRoutingLeaves.add(leaf);
    try {
      const state = leaf.getViewState();
      const path = state.state?.file;
      if (state.type !== 'markdown' || typeof path !== 'string') return;
      if (!isPrivatePath(path)) {
        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile) || !(await refreshPrivateAlias(this.app, file))) return;
      }
      // The leaf may have changed while the marker was being read.
      if (leaf.getViewState().type !== 'markdown' || leaf.getViewState().state?.file !== path) return;
      const existing = [...this.privateFileViews].find(view => view.file?.path === path && view.leaf !== leaf);
      if (existing) { await this.app.workspace.revealLeaf(existing.leaf); leaf.detach(); return; }
      await leaf.setViewState({ type: PRIVATE_FILE_VIEW_TYPE, state: { file: path }, active: leaf === this.app.workspace.activeLeaf });
    } finally { this.privateRoutingLeaves.delete(leaf); }
  }

  maybeLockPrivateStore(except?: PrivateFileView, ignoreIndex = false): void {
    if (this.privateStore.isDirty) return;
    if ([...this.privateFileViews].some(view => view !== except && view.hasOpenDocument)) return;
    if (!ignoreIndex && this.app.workspace.getLeavesOfType(PRIVATE_VIEW_TYPE).some(leaf => leaf.view instanceof PrivateView && leaf.view.isUnlocked)) return;
    this.privateStore.lock();
  }

  async encryptCurrent(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') { new Notice('请先打开要转为私密文档的 Markdown 文件。'); return; }
    if (isPrivatePath(file.path)) { new Notice('这篇文稿已经是私密文档。'); return; }
    const originalLeaf = this.app.workspace.activeLeaf;
    try {
      const view = await this.openPrivate();
      await view.importFile(file);
      if (originalLeaf) {
        await originalLeaf.setViewState({ type: PRIVATE_FILE_VIEW_TYPE, state: { file: file.path }, active: true });
        await this.app.workspace.revealLeaf(originalLeaf);
      }
      if (this.lastFile?.path === file.path) {
        this.lastFile = null;
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) (leaf.view as WorkbenchView).queueRefresh();
      }
      new Notice('已写入并校验密文，原位置已保留私密入口。');
    } catch (error) { new Notice(String(error), 12000); }
  }

  async exportFile(path: string, format: 'html' | 'pdf'): Promise<string> {
    const snapshot = await this.renderFile(path);
    return (format === 'pdf' ? writePdf : writeHtml)(this.app, this.settings, snapshot);
  }

  get publisher(): SitePublisher { return new SitePublisher(this.app, this.settings); }

  async exportCurrent(format: 'html' | 'pdf'): Promise<void> {
    if (this.busy) { new Notice('正在处理另一项输出任务。'); return; }
    const file = this.app.workspace.getActiveFile() ?? this.lastFile;
    if (!file || file.extension !== 'md') { new Notice('请先打开 Markdown 文稿。'); return; }
    this.busy = true;
    const notice = new Notice('正在渲染完整文稿…', 0);
    try {
      const snapshot = await this.renderer.render(file);
      const output = await (format === 'pdf' ? writePdf : writeHtml)(this.app, this.settings, snapshot);
      new Notice(snapshot.warnings.length ? `HTML 已保存，但有 ${snapshot.warnings.length} 个资源问题，请查看预览。` : '导出完成');
      revealOutput(output);
    } catch (error) { new Notice(String(error), 12000); }
    finally { this.busy = false; notice.hide(); }
  }

  private async generateLocal(progress: (text: string) => void, force = false): Promise<string> {
    if (this.busy) throw new Error('正在处理另一项输出或发布任务。');
    this.busy = true;
    try {
      const publisher = this.publisher;
      const result = await publisher.build(progress, false, force);
      await publisher.stageExistingBlog(result.directory);
      return `公开 ${result.count} 篇，彩蛋 ${result.hiddenCount} 篇。渲染 ${result.rendered} 篇，复用 ${result.reused} 篇。`
        + (result.pendingImages ? `还有 ${result.pendingImages} 张图片待部署时上传。` : '');
    } finally { this.busy = false; }
  }

  async buildSite(force = false): Promise<void> {
    const notice = new Notice('正在生成博客…', 0);
    try {
      const summary = await this.generateLocal(text => notice.setMessage(text), force);
      new Notice(summary + '已生成本地文章。需要完整站点时请运行“本地构建博客”。', 10000);
      revealOutput((await outputDirectory(this.app, this.settings.siteFolder)) + '/index.html');
    } catch (error) { new Notice(String(error), 12000); }
    finally { notice.hide(); }
  }

  async preparePublication(progress: (text: string) => void = () => {}): Promise<string> {
    if (this.busy) throw new Error('正在处理另一项输出或发布任务。');
    this.busy = true;
    try {
      const publisher = this.publisher;
      const result = await publisher.build(progress, true);
      await publisher.stageExistingBlog(result.directory);
      const site = this.settings.siteFolder;
      const id = await imageHostingApi(this.app).prepare(site, result.usages);
      this.publicationTicket = { id, site };
      return id;
    } catch (error) { this.busy = false; throw error; }
  }

  async completePublication(ticket: string): Promise<void> {
    if (!this.publicationTicket || this.publicationTicket.id !== ticket) throw new Error('发布任务记录不匹配。');
    try { await imageHostingApi(this.app).complete(this.publicationTicket.site, ticket); }
    finally { this.cancelPublication(ticket); }
  }

  cancelPublication(ticket: string): void {
    if (this.publicationTicket?.id === ticket) { this.publicationTicket = undefined; this.busy = false; }
  }

  onunload(): void {
    // Obsidian can unload a view's document before calling the plugin's
    // onunload hook, so capture its view state even when the buffer is closed.
    const leaves = this.app.workspace.getLeavesOfType(PRIVATE_FILE_VIEW_TYPE);
    const paths = leaves.map(leaf => leaf.getViewState().state?.file).filter((path): path is string => typeof path === 'string');
    try {
      if (paths.length) sessionStorage.setItem(PRIVATE_TABS_KEY, JSON.stringify({
        at: Date.now(), paths, active: this.app.workspace.activeLeaf?.getViewState().state?.file
      }));
      else sessionStorage.removeItem(PRIVATE_TABS_KEY);
    } catch { /* Session storage is optional; the encrypted file remains safe. */ }
    this.app.workspace.detachLeavesOfType(VIEW_TYPE);
    this.app.workspace.detachLeavesOfType(PRIVATE_VIEW_TYPE);
    this.app.workspace.detachLeavesOfType(PRIVATE_FILE_VIEW_TYPE);
  }
}

class WorkbenchSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: NotesWorkbench) { super(app, plugin); }
  display(): void {
    const el = this.containerEl; el.empty();
    el.createEl('h3', { text: '版式' });
    el.createEl('p', { cls: 'nw-settings-note', text: '编辑器、阅读视图、文稿预览和输出共用排版。工坊输入与图片模块的常用开关可以在下方统一调整。' });
    for (const [key, title, min, max, step] of [
      ['fontSize', '正文字号', 14, 24, 1],
      ['lineHeight', '正文行距', 1.3, 2.2, .05],
      ['documentWidth', '文稿宽度', 560, 960, 20]
    ] as const) {
      const setting = new Setting(el).setName(title);
      if (key === 'documentWidth') setting.setDesc('统一编辑、阅读和网页的正文宽度（像素）。窄窗口自动收缩；编辑器需开启「缩减栏宽」。');
      setting.addSlider(slider => slider.setLimits(min, max, step).setValue(this.plugin.settings[key]).setDynamicTooltip().onChange(async value => {
        this.plugin.settings[key] = value; await this.plugin.saveSettings();
      }));
    }
    new Setting(el).setName('默认居中显示图片').setDesc('只改变显示方式，保留原图与显式的左右对齐。').addToggle(toggle => toggle.setValue(this.plugin.settings.centerImages).onChange(async value => {
      this.plugin.settings.centerImages = value; await this.plugin.saveSettings();
    }));
    integrationSettings(this.app, el);
    el.createEl('h3', { text: '文稿属性' });
    new Setting(el).setName('增强原生属性编辑').setDesc('在正文和文件属性侧栏中提供布尔下拉框、栏目选项和已有标签选择。').addToggle(toggle => toggle.setValue(this.plugin.settings.enhanceProperties).onChange(async enabled => {
      this.plugin.settings.enhanceProperties = enabled;
      this.plugin.propertyEnhancements.setEnabled(enabled);
      await this.plugin.saveSettings();
    }));
    el.createEl('h3', { text: '导出与博客' });
    for (const [key, title] of [['exportFolder', '导出目录'], ['siteFolder', '博客输出目录']] as const) {
      new Setting(el).setName(title).setDesc('位于 30 Release/ 下。博客输出目录应为空或由工坊生成。').addText(text => text.setValue(this.plugin.settings[key]).onChange(async value => {
        try { this.plugin.settings[key] = safeRelativeFolder(value); await this.plugin.saveSettings(); }
        catch { /* Incomplete text is allowed while editing; the previous valid setting stays active. */ }
      }));
    }
    new Setting(el).setName('博客名称').addText(text => text.setValue(this.plugin.settings.siteTitle).onChange(async value => {
      this.plugin.settings.siteTitle = value; await this.plugin.saveSettings();
    }));
    el.createEl('p', { cls: 'nw-settings-note', text: '博客仅收录 10 Source 下 publish: true 且非草稿的文章。按 ⌘⌥G 选择“本地构建博客”检查站点，或直接选择“构建并部署博客”。两者共用正文缓存。' });
    el.createEl('h3', { text: '私密文档' });
    new Setting(el).setName('打开私密文档').setDesc('正文只保存在 20 Private 的加密容器；原文件夹的同名 Markdown 入口不含正文。解锁密钥由 Obsidian 钥匙串管理，换设备前需自行转移。').addButton(button => button.setButtonText('打开').onClick(() => void this.plugin.openPrivate()));
    el.createEl('p', { cls: 'nw-settings-note', text: '请在 Obsidian 设置 → 钥匙串中保管 notes-workbench-private。普通 Markdown、Git 历史、系统快照和已经同步的旧明文不会因迁移自动清除。' });
  }
}
