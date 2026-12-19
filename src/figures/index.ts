import { MarkdownRenderChild, MarkdownView, Notice, editorInfoField, editorLivePreviewField, type Editor, type Plugin } from 'obsidian';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { StateField, type EditorState } from '@codemirror/state';
import { visualBlocks, visualLabel, visualReferences, withVisualMeta, type VisualBlock } from './source';
import { applyVisualCaption, applyVisualReferences } from './display';
import { CaptionModal, VisualPicker } from './modal';
import { VISUAL_MARKER } from '../visual-meta';

class ReferenceWidget extends WidgetType {
  constructor(private id: string, private label: string, private title: string, private missing: boolean) { super(); }
  eq(other: ReferenceWidget): boolean { return this.id === other.id && this.label === other.label && this.title === other.title && this.missing === other.missing; }
  toDOM(view: EditorView): HTMLElement {
    const link = view.dom.ownerDocument.createElement('a');
    link.href = '#' + this.id; link.textContent = this.label; link.title = this.title;
    link.className = 'nw-visual-reference' + (this.missing ? ' nw-reference-missing' : '');
    return link;
  }
}

export function registerFigures(plugin: Plugin): void {
  // Obsidian reuses unchanged reading sections. A preceding insertion can change
  // their numbering without changing the section's own Markdown.
  let readingTimer: number | undefined;
  const modes = new WeakMap<MarkdownView, string>();
  const refreshReading = () => {
    if (readingTimer !== undefined) window.clearTimeout(readingTimer);
    readingTimer = window.setTimeout(() => {
      readingTimer = undefined;
      for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
        if (leaf.view instanceof MarkdownView && leaf.view.getMode() === 'preview') leaf.view.previewMode.rerender(true);
      }
    }, 150);
  };
  plugin.registerEvent(plugin.app.workspace.on('editor-change', refreshReading));
  plugin.registerEvent(plugin.app.vault.on('modify', file => { if (file.path.endsWith('.md')) refreshReading(); }));
  plugin.registerEvent(plugin.app.workspace.on('layout-change', () => {
    for (const leaf of plugin.app.workspace.getLeavesOfType('markdown')) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      const mode = leaf.view.getMode();
      if (modes.get(leaf.view) !== mode) { modes.set(leaf.view, mode); if (mode === 'preview') refreshReading(); }
    }
  }));
  plugin.register(() => { if (readingTimer !== undefined) window.clearTimeout(readingTimer); });
  const editCaption = (editor: Editor, line?: number): void => {
    const source = editor.getValue(), file = plugin.app.workspace.getActiveFile()?.path;
    const blocks = visualBlocks(source);
    const choose = (block: VisualBlock) => new CaptionModal(plugin.app, block.meta.caption ?? '', caption => {
      if (editor.getValue() !== source || plugin.app.workspace.getActiveFile()?.path !== file) { new Notice('文稿已变化，请重新编辑题注。'); return; }
      const next = withVisualMeta(source, block, { caption });
      if (next.source === source) return;
      // Replacing the whole document maps its selection to the file start.
      // A metadata-only edit lets the editor retain/map its own selection.
      const { from, to, insert } = next.change;
      editor.replaceRange(insert, editor.offsetToPos(from), editor.offsetToPos(to), 'notes-workbench.caption');
    }).open();
    const currentLine = line ?? editor.getCursor().line;
    const block = blocks.find(b => currentLine >= b.start && currentLine <= b.end);
    if (block) choose(block);
    else if (blocks.length) new VisualPicker(plugin.app, blocks, choose, '选择要添加或修改题注的图表').open();
    else new Notice('请先插入表格，或将图片单独放在一行。');
  };
  plugin.addCommand({ id: 'edit-figure-caption', name: '添加或修改图表题注', editorCallback: editor => editCaption(editor) });
  plugin.addCommand({ id: 'insert-figure-reference', name: '插入图表引用', editorCallback: editor => {
    const source = editor.getValue(), file = plugin.app.workspace.getActiveFile()?.path;
    const blocks = visualBlocks(source);
    if (!blocks.length) { new Notice('当前文稿中还没有图表。'); return; }
    const from = editor.getCursor('from'), to = editor.getCursor('to');
    new VisualPicker(plugin.app, blocks, block => {
      if (editor.getValue() !== source || plugin.app.workspace.getActiveFile()?.path !== file) { new Notice('文稿已变化，请重新插入引用。'); return; }
      if (from.line <= block.end && to.line >= block.start) { new Notice('请将光标移到图表之外的正文，再插入引用。'); return; }
      const next = withVisualMeta(source, block);
      const offset = (p: typeof from) => source.split('\n').slice(0, p.line).reduce((sum, l) => sum + l.length + 1, 0) + p.ch + (p.line > block.end ? next.source.length - source.length : 0);
      const reference = `[${block.kind === 'figure' ? '图' : '表'}](#${next.id})`;
      const at = offset(from), text = next.source.slice(0, at) + reference + next.source.slice(offset(to));
      editor.replaceRange(text, { line: 0, ch: 0 }, { line: editor.lastLine(), ch: editor.getLine(editor.lastLine()).length }, 'notes-workbench.reference');
      editor.setCursor(editor.offsetToPos(at + reference.length)); editor.focus();
    }, '选择要引用的图表').open();
  } });

  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (el.closest('.nw-render-host')) return;
    const info = ctx.getSectionInfo(el);
    if (!info) return;
    const hasFigure = visualBlocks(info.text).some(b => b.kind === 'figure' && b.line >= info.lineStart && b.line <= info.lineEnd);
    const refresh = () => {
      const current = ctx.getSectionInfo(el) ?? info;
      const blocks = visualBlocks(current.text);
      const local = blocks.filter(b => b.line >= current.lineStart && b.line <= current.lineEnd);
      for (const kind of ['table', 'figure'] as const) {
        const items = local.filter(b => b.kind === kind);
        const elements = Array.from(el.querySelectorAll<HTMLElement>(kind === 'table' ? 'table' : 'img')).filter(e => !e.closest('.internal-embed:not(.image-embed),.nw-banner,.nw-link-card') && (kind === 'table' || !e.closest('table')));
        if (items.length === elements.length) items.forEach((block, i) => applyVisualCaption(elements[i], block));
      }
      applyVisualReferences(el, blocks);
    };
    refresh();
    if (hasFigure) {
      // Native image embeds can finish loading after Markdown postprocessing.
      ctx.addChild(new class extends MarkdownRenderChild {
        onload(): void {
          const observer = new MutationObserver(refresh);
          observer.observe(el, { childList: true, subtree: true });
          this.register(() => observer.disconnect()); refresh();
        }
      }(el));
    }
  }, 150);

  // Reading mode uses a source-line fallback when the destination is virtualized.
  plugin.registerDomEvent(document, 'click', event => {
    const link = (event.target as HTMLElement)?.closest<HTMLAnchorElement>('a.nw-visual-reference');
    if (!link || link.closest('.nw-render-host,.nw-document')) return;
    const preview = link.closest('.markdown-preview-view');
    if (!preview) return;
    event.preventDefault(); event.stopImmediatePropagation();
    const view = plugin.app.workspace.getLeavesOfType('markdown').map(l => l.view).find(v => v instanceof MarkdownView && v.containerEl.contains(link)) as MarkdownView | undefined;
    if (!view) return;
    const id = (link.getAttribute('data-href') ?? link.getAttribute('href') ?? '').slice(1);
    const blocks = visualBlocks(view.editor.getValue()).filter(b => b.meta.id === id);
    if (blocks.length !== 1) { new Notice('图表引用失效或标识重复。'); return; }
    const line = blocks[0].line;
    void view.setEphemeralState({ line });
    view.editor.scrollIntoView({ from: { line, ch: 0 }, to: { line, ch: 0 } }, true);
  }, true);

  const metadata = (state: EditorState): DecorationSet => {
    if (!state.field(editorLivePreviewField, false)) return Decoration.none;
    const ranges = [];
    const source = state.doc.toString(), blocks = visualBlocks(source);
    for (const b of blocks) for (let i = b.start; i < b.line; i++) {
      const line = state.doc.line(i + 1);
      // Metadata needs a Markdown separator, but that separator must not push
      // the table down when presentation data is added for the first time.
      if ((VISUAL_MARKER.test(line.text) || b.kind === 'table' && !line.text.trim()) && !state.selection.ranges.some(r => r.from <= line.to && r.to >= line.from)) ranges.push(Decoration.line({ class: 'nw-table-marker-line' }).range(line.from));
    }
    for (const ref of visualReferences(source)) {
      if (state.selection.ranges.some(r => r.from <= ref.to && r.to >= ref.from)) continue;
      const matches = blocks.filter(b => b.meta.id === ref.id), block = matches.length === 1 ? matches[0] : undefined;
      const label = block ? visualLabel(block) : '图表引用失效';
      ranges.push(Decoration.replace({ widget: new ReferenceWidget(ref.id, label, block?.meta.caption || label, !block) }).range(ref.from, ref.to));
    }
    return Decoration.set(ranges, true);
  };
  plugin.registerEditorExtension(StateField.define<DecorationSet>({ create: metadata, update: (_v, tr) => metadata(tr.state), provide: f => EditorView.decorations.from(f) }));
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    private blocks: VisualBlock[] = [];
    private timer: number | undefined;
    constructor(private view: EditorView) {
      view.dom.addEventListener('click', this.click, true);
      view.dom.addEventListener('dblclick', this.doubleClick, true);
      this.schedule();
    }
    update(update: ViewUpdate): void { if (update.docChanged || update.viewportChanged || update.geometryChanged) this.schedule(); }
    private click = (event: MouseEvent) => {
      const link = (event.target as HTMLElement)?.closest<HTMLAnchorElement>('a');
      const href = link?.getAttribute('data-href') ?? link?.getAttribute('href') ?? '';
      if (!/^#(?:fig|tbl)-[\w-]+$/.test(href)) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const matches = visualBlocks(this.view.state.doc.toString()).filter(b => b.meta.id === href.slice(1));
      if (matches.length !== 1) { new Notice('图表引用失效或标识重复。'); return; }
      const from = this.view.state.doc.line(matches[0].line + 1).from;
      this.view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: 'center' }) }); this.view.focus();
    };
    private doubleClick = (event: MouseEvent) => {
      const caption = (event.target as HTMLElement)?.closest<HTMLElement>('.nw-visual-caption');
      const editor = this.view.state.field(editorInfoField, false)?.editor;
      if (!caption || !editor) return;
      event.preventDefault(); event.stopImmediatePropagation(); editCaption(editor, Number(caption.dataset.nwVisualLine));
    };
    private schedule(): void {
      if (this.timer !== undefined) return;
      this.timer = this.view.dom.ownerDocument.defaultView!.setTimeout(() => {
        this.timer = undefined;
        if (!this.view.state.field(editorLivePreviewField, false)) return;
        this.blocks = visualBlocks(this.view.state.doc.toString());
        for (const el of this.view.dom.querySelectorAll<HTMLElement>('table.table-editor,img[src]:not(.cm-widgetBuffer)')) {
          if (el.matches('img') && el.closest('table,.internal-embed:not(.image-embed),.nw-banner')) continue;
          try {
            const line = this.view.state.doc.lineAt(this.view.posAtDOM(el)).number - 1;
            const kind = el.matches('table') ? 'table' : 'figure';
            const block = this.blocks.find(b => b.kind === kind && line >= b.start && line <= b.end);
            if (block) applyVisualCaption(el, block);
          } catch { /* Ignore transient native widgets while they are rebuilt. */ }
        }
        // References in Markdown text use decorations; mutate only rendered cell widgets.
        for (const table of this.view.dom.querySelectorAll<HTMLElement>('table.table-editor')) applyVisualReferences(table, this.blocks);
      }, 90);
    }
    destroy(): void {
      if (this.timer !== undefined) this.view.dom.ownerDocument.defaultView!.clearTimeout(this.timer);
      this.view.dom.removeEventListener('click', this.click, true); this.view.dom.removeEventListener('dblclick', this.doubleClick, true);
      this.view.dom.querySelectorAll('.nw-visual-caption').forEach(e => e.remove());
    }
  }));
}
