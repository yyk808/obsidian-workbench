import { MarkdownRenderChild, MarkdownView, Menu, Modal, Notice, Setting, TFile, editorInfoField, type App, type Editor, type Plugin } from 'obsidian';
import { ViewPlugin, type EditorView } from '@codemirror/view';
import { blockReplacement, cardData, cardSource, linkTargets, readCard, renderCard, setCardIcon, webUrl, type LinkCard, type LinkTarget } from './model';
import { fetchCard, resolveCardIcon } from './network';
import { addArchiveMenu } from '../archives';

interface Context { source: string; path: string; target: LinkTarget; editor?: Editor; currentPath?: () => string | undefined }

class CardModal extends Modal {
  constructor(app: App, private card: LinkCard, private save: (card: LinkCard) => Promise<void>) { super(app); }
  onOpen(): void {
    this.setTitle('编辑链接卡片'); this.modalEl.addClass('nw-link-card-modal');
    const controls = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
    const field = (key: keyof LinkCard, name: string, multiline = false) => {
      const setting = new Setting(this.contentEl).setName(name);
      if (multiline) setting.addTextArea(input => { input.setValue(this.card[key] || '').onChange(value => { this.card[key] = value; }); input.inputEl.rows = 3; controls.set(key, input.inputEl); });
      else setting.addText(input => { input.setValue(this.card[key] || '').onChange(value => { this.card[key] = value; }); controls.set(key, input.inputEl); });
    };
    field('url', '网页地址'); field('title', '标题'); field('description', '摘要', true); field('image', '封面图片地址'); field('icon', '网站图标地址');
    const status = this.contentEl.createDiv({ cls: 'nw-link-card-status', attr: { role: 'status' } });
    new Setting(this.contentEl).addButton(button => button.setButtonText('重新读取网页信息').onClick(async () => {
      const url = webUrl(this.card.url);
      if (!url) { status.setText('请填写完整的 http 或 https 网页地址。'); return; }
      const snapshot = JSON.stringify(this.card);
      button.setDisabled(true); status.setText('正在读取网页信息…');
      try {
        const next = await fetchCard(url);
        if (JSON.stringify(this.card) !== snapshot) { status.setText('内容已修改，保留你的编辑。'); return; }
        this.card = next;
        for (const [key, input] of controls) input.value = next[key as keyof LinkCard] || '';
        status.setText('网页信息已更新，可以继续修改。');
      } catch { status.setText('暂时无法读取网页，可以手动填写标题和摘要。'); }
      finally { button.setDisabled(false); }
    })).addButton(button => button.setButtonText('保存').setCta().onClick(async () => {
      try { button.setDisabled(true); await this.save(cardData(this.card)); this.close(); }
      catch (error) { status.setText(error instanceof Error ? error.message : String(error)); }
      finally { button.setDisabled(false); }
    }));
  }
  onClose(): void { this.contentEl.empty(); }
}

export function registerLinkCards(plugin: Plugin): void {
  let context: Context | undefined, capturedAt = 0;
  const menus = new WeakSet<Menu>();
  const converting = new Set<string>();
  const capture = (value?: Context) => { context = value; capturedAt = Date.now(); };

  const replace = async (value: Context, text: string) => {
    const { source, path, target, editor } = value;
    // Never write through an editor after its tab has switched files.
    if (editor) {
      if (value.currentPath?.() !== path || editor.getValue() !== source) throw new Error('文稿已变化，请重新右键操作。');
      editor.replaceRange(text, editor.offsetToPos(target.from), editor.offsetToPos(target.to), 'notes-workbench.link-card');
      return;
    }
    const openView = plugin.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
      .find((view): view is MarkdownView => view instanceof MarkdownView && view.file?.path === path);
    if (openView?.getMode() === 'source') {
      if (openView.editor.getValue() !== source) throw new Error('文稿已变化，请重新右键操作。');
      openView.editor.replaceRange(text, openView.editor.offsetToPos(target.from), openView.editor.offsetToPos(target.to), 'notes-workbench.link-card');
      return;
    }
    const file = plugin.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) throw new Error('找不到原文稿。');
    await plugin.app.vault.process(file, current => {
      if (current !== source) throw new Error('文稿已变化，请重新右键操作。');
      return current.slice(0, target.from) + text + current.slice(target.to);
    });
  };

  const addItems = (menu: Menu, value: Context) => {
    if (menus.has(menu)) return;
    menus.add(menu); menu.addSeparator();
    addArchiveMenu(menu, value.target.card.url, plugin.app);
    if (value.target.isCard) {
      menu.addItem(item => item.setTitle('编辑链接卡片').setIcon('square-pen').onClick(() => {
        new CardModal(plugin.app, { ...value.target.card }, card => replace(value, cardSource(card))).open();
      }));
      menu.addItem(item => item.setTitle('还原为普通链接').setIcon('link').onClick(async () => {
        try { await replace(value, value.target.card.url); } catch (error) { new Notice(String(error)); }
      }));
    } else {
      menu.addItem(item => item.setTitle('转为链接卡片').setIcon('panel-top').onClick(async () => {
        const key = value.path + ':' + value.target.from;
        if (converting.has(key)) return;
        converting.add(key);
        const notice = new Notice('正在读取链接预览…', 0);
        try {
          let card = value.target.card, unavailable = false;
          try { const fetched = await fetchCard(card.url); card = { ...fetched, title: fetched.title || card.title }; }
          catch { unavailable = true; }
          await replace(value, blockReplacement(value.source, value.target, card));
          if (unavailable) new Notice('已生成链接卡片。暂时无法读取网页，可右键编辑标题和摘要。');
        } catch (error) { new Notice(String(error)); }
        finally { converting.delete(key); notice.hide(); }
      }));
    }
  };

  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    constructor(private view: EditorView) { view.dom.addEventListener('contextmenu', this.contextMenu, true); }
    private contextMenu = (event: MouseEvent) => {
      capture();
      const info = this.view.state.field(editorInfoField, false);
      if (!info?.file || !info.editor || (event.target as HTMLElement).closest('.internal-embed:not(.image-embed)')) return;
      const offset = this.view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (offset === null) return;
      const source = this.view.state.doc.toString();
      const target = linkTargets(source).find(item => item.from <= offset && item.to >= offset);
      if (target) capture({ source, path: info.file.path, target, editor: info.editor, currentPath: () => info.file?.path });
    };
    destroy(): void { this.view.dom.removeEventListener('contextmenu', this.contextMenu, true); }
  }));

  plugin.registerEvent(plugin.app.workspace.on('url-menu', (menu, url) => {
    if (context && Date.now() - capturedAt < 1500 && webUrl(url) === context.target.card.url) addItems(menu, context);
  }));
  plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, editor, info) => {
    if (context && Date.now() - capturedAt < 1500 && context.editor === editor) { addItems(menu, context); return; }
    if (!context && Date.now() - capturedAt < 1500) return;
    if (!info.file) return;
    const source = editor.getValue(), offset = editor.posToOffset(editor.getCursor());
    const target = linkTargets(source).find(item => item.from <= offset && item.to >= offset);
    if (target) addItems(menu, { source, path: info.file.path, target, editor, currentPath: () => info.file?.path });
  }));

  const bindReadingContext = (el: HTMLElement, ctx: Parameters<Parameters<Plugin['registerMarkdownPostProcessor']>[0]>[1]) => {
    if (el.closest('.nw-render-host')) return;
    const child = new MarkdownRenderChild(el); ctx.addChild(child);
    child.registerDomEvent(el, 'contextmenu', event => {
      const link = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
      if (!link || !el.contains(link) || link.closest('.internal-embed:not(.image-embed)')) return;
      const section = ctx.getSectionInfo(el), url = webUrl(link.getAttribute('href'));
      if (!section || !url) return;
      const isCard = link.classList.contains('nw-link-card');
      const candidates = linkTargets(section.text).filter(item => item.card.url === url && item.isCard === isCard && item.line >= section.lineStart && item.endLine <= section.lineEnd);
      const siblings = [...el.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(item => webUrl(item.getAttribute('href')) === url && item.classList.contains('nw-link-card') === isCard);
      if (candidates.length !== siblings.length) return;
      const target = candidates[siblings.indexOf(link)];
      if (!target) return;
      const value = { source: section.text, path: ctx.sourcePath, target };
      capture(value);
      if (isCard) {
        event.preventDefault(); event.stopPropagation();
        const menu = new Menu();
        menu.addItem(item => item.setTitle('打开链接').setIcon('external-link').onClick(() => window.open(url, '_blank', 'noopener,noreferrer')));
        menu.addItem(item => item.setTitle('复制链接').setIcon('copy').onClick(() => navigator.clipboard.writeText(url)));
        addItems(menu, value); menu.showAtMouseEvent(event);
      }
    }, true);
  };

  plugin.registerMarkdownCodeBlockProcessor('link-card', async (source, el, ctx) => {
    try {
      const card = readCard(source), link = renderCard(el, card);
      bindReadingContext(el, ctx);
      // Older cards acquire a site icon without rewriting their saved text.
      if (!card.icon) {
        const icon = await resolveCardIcon(card.url);
        if (icon && link.parentElement === el) setCardIcon(link, icon);
      }
    }
    catch { el.createDiv({ cls: 'nw-link-card-error', text: '链接卡片格式有误，请在源码中填写有效的网页地址。' }); }
  });
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (!el.querySelector('.nw-link-card') && el.querySelector('a.external-link')) bindReadingContext(el, ctx);
  });
}
