import { Notice, resolveSubpath, editorLivePreviewField, type Editor, type Plugin } from 'obsidian';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { StateField, type EditorState } from '@codemirror/state';
import { TableSizeModal } from './modal';
import { tableBlocks, readTable, writeTable, type TableBlock } from './source';
import { applyTableSpans } from './display';
import type { TableModel } from './model';
import { registerTableInteraction } from './interaction';
import { tableCellOffset } from './source';

/** Insert directly into the document once dimensions are chosen. */
function insertTable(plugin: Plugin, editor: Editor): void {
  const original = editor.getValue();
  const cursor = editor.getCursor('from'), to = editor.getCursor('to');
  const file = plugin.app.workspace.getActiveFile();
  const save = (model: TableModel): void => {
    if (editor.getValue() !== original || plugin.app.workspace.getActiveFile()?.path !== file?.path) {
      new Notice('文稿已变化，请重新选择插入位置。'); return;
    }
    const text = '\n\n' + writeTable(model) + '\n\n';
    editor.replaceRange(text, cursor, to, 'notes-workbench.table');
    editor.setCursor(editor.offsetToPos(editor.posToOffset(cursor) + 2 + tableCellOffset(text.slice(2), 0, 0)));
    editor.focus();
  };
  new TableSizeModal(plugin.app, save).open();
}

export function registerTables(plugin: Plugin): void {
  const interactions = registerTableInteraction(plugin);
  plugin.addCommand({ id: 'insert-table', name: '插入表格（选择行列）', editorCallback: editor => insertTable(plugin, editor) });
  plugin.addCommand({ id: 'edit-table', name: '表格操作（单元格右键）', editorCallback: editor => {
    if (!interactions.get(editor)?.()) new Notice('在实时预览中右键点击单元格即可操作；Shift 点击可选择多个格子。');
  } });
  plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, editor) => {
    menu.addItem(item => item.setTitle('插入表格').setIcon('table-2').onClick(() => insertTable(plugin, editor)));
  }));
  plugin.registerMarkdownPostProcessor(async (el, ctx) => {
    // Embedded notes use a renderer with no section metadata. Its outer preview
    // still identifies the source file and optional heading/block fragment.
    const tables = Array.from(el.querySelectorAll<HTMLTableElement>('table')).filter(t => !t.parentElement?.closest('table') && t.closest('.markdown-preview-view') === el.closest('.markdown-preview-view'));
    if (!tables.length) return;
    const info = ctx.getSectionInfo(el);
    let blocks: TableBlock[];
    if (info) blocks = tableBlocks(info.text).filter(b => b.tableStart >= info.lineStart && b.tableStart <= info.lineEnd);
    else {
      const embed = el.closest('.internal-embed');
      if (!embed) return;
      const file = plugin.app.vault.getFileByPath(ctx.sourcePath);
      if (!file) return;
      blocks = tableBlocks(await plugin.app.vault.cachedRead(file));
      const link = embed.getAttribute('src') ?? '';
      const hash = link.indexOf('#');
      if (hash >= 0) {
        const cache = plugin.app.metadataCache.getFileCache(file);
        const part = cache && resolveSubpath(cache, link.slice(hash));
        if (!part) { el.dataset.nwTableError = '嵌入表格的章节尚未索引，请稍后重试。'; return; }
        blocks = blocks.filter(b => b.tableStart >= part.start.line && (!part.end || b.tableStart <= part.end.line));
      }
    }
    if (blocks.length !== tables.length) { el.dataset.nwTableError = '无法确定嵌入表格的来源，已停止导出。'; return; }
    blocks.forEach((block, i) => {
      try { applyTableSpans(tables[i], readTable(block)); }
      catch (error) { el.dataset.nwTableError = String(error); console.warn('Notes Workbench table:', error); }
    });
  }, 100);

  const markerDecorations = (state: EditorState): DecorationSet => {
    if (!state.field(editorLivePreviewField, false)) return Decoration.none;
    const ranges = tableBlocks(state.doc.toString()).filter(b => b.managed).flatMap(b => {
      const line = state.doc.line(b.start + 1);
      // The source remains accessible when the caret moves onto this line.
      if (state.selection.main.from >= line.from && state.selection.main.from <= line.to) return [];
      return [Decoration.line({ class: 'nw-table-marker-line' }).range(line.from)];
    });
    return Decoration.set(ranges);
  };
  plugin.registerEditorExtension(StateField.define<DecorationSet>({
    create: markerDecorations,
    update: (_value, tr) => markerDecorations(tr.state),
    provide: field => EditorView.decorations.from(field)
  }));

}
