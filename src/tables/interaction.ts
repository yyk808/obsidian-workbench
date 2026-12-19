import { Menu, Notice, editorInfoField, editorLivePreviewField, type Editor, type MenuItem, type Plugin } from 'obsidian';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { tableBlocks, tableCellOffset, tablePresentationChange, readTable, writeTable, type TableBlock } from './source';
import { applyTableSpans } from './display';
import { cellRange, copyCells, pasteCells, tableActions, type CellPosition, type CellRange, type TableAction } from './actions';
import { anchorOf, cloneModel, type TableModel } from './model';
import { insertRow } from './ops';
import { applyTableLayout, columnWidths, resizeColumns } from './layout';
import { CaptionModal } from '../figures/modal';
import { applyVisualCaption } from '../figures/display';

interface Target { table: HTMLTableElement; cell: HTMLTableCellElement; block: TableBlock; position: CellPosition }
interface Selection { start: number; anchor: CellPosition; range: CellRange }
interface ResizeEdge { axis: 'column' | 'row'; index: number }

export function registerTableInteraction(plugin: Plugin): WeakMap<Editor, () => boolean> {
  const commands = new WeakMap<Editor, () => boolean>();
  plugin.registerEditorExtension(ViewPlugin.fromClass(class {
    private blocks: TableBlock[] = [];
    private scheduled = false;
    private destroyed = false;
    private observer: MutationObserver;
    private scrollPositions = new Map<string, number>();
    private selection: Selection | null = null;
    private composing = false;
    private menu: Menu | null = null;
    private win: Window;
    private editor?: Editor;
    private cancelResize: (() => void) | null = null;
    private resizeGuide: HTMLDivElement | null = null;
    constructor(private view: EditorView) {
      this.win = view.dom.ownerDocument.defaultView!;
      this.editor = view.state.field(editorInfoField, false)?.editor;
      if (this.editor) commands.set(this.editor, this.command);
      view.dom.addEventListener('contextmenu', this.contextMenu, true);
      view.dom.addEventListener('pointerdown', this.pointerDown, true);
      view.dom.addEventListener('pointermove', this.pointerMove, true);
      view.dom.addEventListener('pointerleave', this.pointerLeave);
      view.dom.addEventListener('scroll', this.scrolled, true);
      view.dom.addEventListener('keydown', this.keyDown, true);
      view.dom.addEventListener('compositionstart', this.compositionStart, true);
      view.dom.addEventListener('compositionend', this.compositionEnd, true);
      // Native table widgets are rebuilt after ViewPlugin.update. Decorate the
      // new DOM in the same event loop, before it can paint at default widths.
      this.observer = new MutationObserver(() => this.schedule(false));
      this.observer.observe(view.dom, { childList: true, subtree: true });
      this.schedule(true);
    }
    private compositionStart = () => { this.composing = true; this.clearResizeFeedback(); };
    private compositionEnd = () => { this.composing = false; };
    private source(table: HTMLTableElement): TableBlock | undefined {
      try {
        const line = this.view.state.doc.lineAt(this.view.posAtDOM(table)).number - 1;
        return this.blocks.find(b => line >= b.start && line <= b.end);
      } catch { return; }
    }
    private target(node: EventTarget | null): Target | undefined {
      if (!this.view.state.field(editorLivePreviewField, false)) return;
      const el = node as HTMLElement | null;
      const cell = el?.closest?.<HTMLTableCellElement>('td,th');
      const table = cell?.closest<HTMLTableElement>('table.table-editor');
      if (!cell || !table || !this.view.dom.contains(table)) return;
      const block = this.source(table);
      if (!block) return; // Never write an embedded note or a generated query table.
      const r = (cell.parentElement as HTMLTableRowElement).rowIndex, c = cell.cellIndex;
      try {
        const model = readTable(block);
        if (table.rows.length !== model.rows.length || table.rows[r]?.cells.length !== model.cols || !model.rows[r]?.[c]?.isAnchor) return;
      } catch { return; }
      return { table, cell, block, position: { r, c } };
    }
    private clearSelection(): void { this.selection = null; this.paintSelection(); }
    private resizeEdge(event: PointerEvent, target: Target): ResizeEdge | undefined {
      if ((event.target as HTMLElement)?.closest('.table-col-drag-handle,.table-row-drag-handle,.table-col-btn,.table-row-btn')) return;
      const rect = target.cell.getBoundingClientRect(), model = readTable(target.block);
      const cell = model.rows[target.position.r][target.position.c];
      const candidates: (ResizeEdge & { distance: number })[] = [];
      const addColumn = (index: number, x: number) => {
        const distance = Math.abs(event.clientX - x);
        if (index >= 0 && (model.presentation?.mode === 'scroll' || index < model.cols - 1) && distance <= Math.min(10, rect.width / 4)) candidates.push({ axis: 'column', index, distance });
      };
      const addRow = (index: number, y: number) => {
        const distance = Math.abs(event.clientY - y);
        if (index >= 0 && distance <= Math.min(10, rect.height / 4)) candidates.push({ axis: 'row', index, distance });
      };
      // Accept either side of a boundary, including the next cell's left/top
      // padding, without exposing hidden boundaries inside merged cells.
      addColumn(target.position.c + cell.colspan - 1, rect.right);
      addColumn(target.position.c - 1, rect.left);
      addRow(target.position.r + cell.rowspan - 1, rect.bottom);
      addRow(target.position.r - 1, rect.top);
      return candidates.sort((a, b) => a.distance - b.distance)[0];
    }
    private clearResizeFeedback(): void {
      this.view.dom.classList.remove('nw-table-resize-column', 'nw-table-resize-row');
      this.view.dom.style.cursor = '';
      this.resizeGuide?.remove(); this.resizeGuide = null;
    }
    private paintResizeFeedback(table: HTMLTableElement, edge: ResizeEdge): void {
      this.view.dom.classList.toggle('nw-table-resize-column', edge.axis === 'column');
      this.view.dom.classList.toggle('nw-table-resize-row', edge.axis === 'row');
      const rect = table.getBoundingClientRect(), port = table.parentElement!.getBoundingClientRect(), viewport = this.view.scrollDOM.getBoundingClientRect();
      const left = Math.max(rect.left, port.left, viewport.left), right = Math.min(rect.right, port.right, viewport.right);
      const top = Math.max(rect.top, port.top, viewport.top), bottom = Math.min(rect.bottom, port.bottom, viewport.bottom);
      let boundary: number | undefined;
      if (edge.axis === 'row') boundary = table.rows[edge.index]?.getBoundingClientRect().bottom;
      else for (const row of Array.from(table.rows)) {
        const cell = Array.from(row.cells).find(c => !c.classList.contains('nw-covered-cell') && c.cellIndex + c.colSpan - 1 === edge.index);
        if (cell) { boundary = cell.getBoundingClientRect().right; break; }
      }
      if (boundary === undefined) return;
      if (!this.resizeGuide) {
        this.resizeGuide = this.view.dom.ownerDocument.createElement('div');
        this.resizeGuide.className = 'nw-table-resize-guide'; this.resizeGuide.setAttribute('aria-hidden', 'true');
        this.view.dom.ownerDocument.body.append(this.resizeGuide);
      }
      const vertical = edge.axis === 'column';
      this.resizeGuide.style.cssText = `left:${vertical ? boundary - 1 : left}px;top:${vertical ? top : boundary - 1}px;width:${vertical ? 2 : Math.max(0, right - left)}px;height:${vertical ? Math.max(0, bottom - top) : 2}px;`;
    }
    private pointerLeave = () => { if (!this.cancelResize) this.clearResizeFeedback(); };
    private scrolled = (event: Event) => {
      this.pointerLeave();
      const wrapper = event.target as HTMLElement;
      const table = wrapper.matches?.('.nw-table-scroll') && wrapper.querySelector('table.table-editor');
      if (table && table.id) this.scrollPositions.set(table.id, wrapper.scrollLeft);
    };
    private pointerMove = (event: PointerEvent) => {
      if (this.cancelResize) return;
      if (event.buttons || event.shiftKey || this.composing) { this.clearResizeFeedback(); return; }
      const target = this.target(event.target);
      const edge = target && this.resizeEdge(event, target);
      if (target && edge) this.paintResizeFeedback(target.table, edge);
      else this.clearResizeFeedback();
    };
    private beginResize(event: PointerEvent, target: Target, edge: ResizeEdge): void {
      event.preventDefault(); event.stopImmediatePropagation();
      this.commitCell(target.table);
      const block = this.blocks.find(b => b.start === target.block.start);
      if (!block) return;
      const source = this.view.state.doc.toString(), file = this.view.state.field(editorInfoField, false)?.file?.path;
      const model = readTable(block), next = cloneModel(model);
      const table = Array.from(this.view.dom.querySelectorAll<HTMLTableElement>('table.table-editor')).find(t => this.source(t)?.start === block.start) ?? target.table;
      const fit = model.presentation?.mode !== 'scroll';
      const weights = columnWidths(model), total = weights.reduce((a, b) => a + b, 0);
      const measuredWidth = table.getBoundingClientRect().width;
      // All fixed modes use proportional columns, including merged headers.
      const widths = weights.map(w => w / total * measuredWidth);
      if (model.presentation?.mode === 'auto') {
        Array.from(table.rows[0].cells).forEach((cell, c) => {
          const span = model.rows[0][c];
          if (span?.isAnchor) for (let i = c; i < c + span.colspan; i++) widths[i] = cell.getBoundingClientRect().width / span.colspan;
        });
      }
      const heights = Array.from(table.rows, row => row.getBoundingClientRect().height);
      let changed = false;
      const cleanup = () => {
        this.win.removeEventListener('pointermove', move, true); this.win.removeEventListener('pointerup', finish, true);
        this.win.removeEventListener('pointercancel', cancel, true); this.win.removeEventListener('keydown', escape, true);
        this.win.removeEventListener('blur', cancel);
        this.view.dom.classList.remove('nw-resizing-table'); this.clearResizeFeedback(); this.cancelResize = null;
        this.schedule(false);
      };
      const cancel = () => { cleanup(); applyTableLayout(table, model); };
      const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } };
      const move = (e: PointerEvent) => {
        if (e.pointerId !== event.pointerId) return;
        e.preventDefault();
        const delta = edge.axis === 'column' ? e.clientX - event.clientX : e.clientY - event.clientY;
        changed = Math.abs(delta) >= 2;
        if (edge.axis === 'column') next.presentation = { ...model.presentation, mode: fit ? 'fit' : 'scroll', widths: resizeColumns(widths, edge.index, delta, fit) };
        else {
          const sizes = Array.from({ length: model.rows.length }, (_, i) => model.presentation?.heights?.[i] ?? 0);
          sizes[edge.index] = Math.round(Math.max(28, Math.min(1600, heights[edge.index] + delta)));
          next.presentation = { ...model.presentation, heights: sizes };
        }
        applyTableLayout(table, next);
        this.paintResizeFeedback(table, edge);
      };
      const finish = (e: PointerEvent) => {
        if (e.pointerId !== event.pointerId) return;
        cleanup();
        if (!changed) { applyTableLayout(table, model); return; }
        if (!this.view.dom.isConnected || source !== this.view.state.doc.toString() || file !== this.view.state.field(editorInfoField, false)?.file?.path) {
          applyTableLayout(table, model); new Notice('文稿已变化，本次尺寸调整未保存。'); return;
        }
        this.view.dispatch({ changes: tablePresentationChange(source, block, next.presentation!), userEvent: 'notes-workbench.table' });
      };
      this.cancelResize?.(); this.cancelResize = cancel;
      this.view.dom.classList.add('nw-resizing-table'); this.view.dom.style.cursor = edge.axis === 'column' ? 'col-resize' : 'row-resize';
      this.paintResizeFeedback(table, edge);
      this.win.addEventListener('pointermove', move, true); this.win.addEventListener('pointerup', finish, true);
      this.win.addEventListener('pointercancel', cancel, true); this.win.addEventListener('keydown', escape, true);
      this.win.addEventListener('blur', cancel);
    }
    private pointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || this.composing) return;
      const target = this.target(event.target);
      if (!target) { this.clearSelection(); return; }
      const edge = !event.shiftKey && this.resizeEdge(event, target);
      if (edge) { this.beginResize(event, target, edge); return; }
      this.clearResizeFeedback();
      const { block, position } = target;
      if (event.shiftKey && this.selection?.start === block.start) {
        event.preventDefault(); event.stopImmediatePropagation();
        const anchor = this.selection.anchor;
        this.commitCell(target.table);
        const fresh = this.blocks.find(b => b.start === block.start);
        if (!fresh) return;
        try { this.selection = { start: fresh.start, anchor, range: cellRange(readTable(fresh), anchor, position) }; this.paintSelection(); }
        catch (error) { new Notice(String(error)); }
      } else {
        // Leave ordinary clicks, text selection, typing, IME and Tab to Obsidian.
        this.selection = { start: block.start, anchor: position, range: cellRange(readTable(block), position) };
        this.paintSelection(false);
      }
    };
    private commitCell(table: HTMLTableElement): void {
      const active = this.view.dom.ownerDocument.activeElement as HTMLElement | null;
      if (active && table.contains(active)) active.blur();
      this.blocks = tableBlocks(this.view.state.doc.toString());
    }
    private contextMenu = (event: MouseEvent) => {
      const target = this.target(event.target);
      if (!target) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (this.composing) { new Notice('请先完成当前文字输入。'); return; }
      this.open(target, event);
    };
    private keyDown = (event: KeyboardEvent) => {
      if (!this.cancelResize) this.clearResizeFeedback();
      if (event.isComposing || this.composing) return;
      if (event.key === 'Escape') { this.clearSelection(); return; }
      if (event.key === 'Tab' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = this.target(event.target);
        if (target?.block.managed) {
          event.preventDefault(); event.stopImmediatePropagation();
          this.navigate(target, event.shiftKey ? -1 : 1); return;
        }
      }
      if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
        const target = this.target(event.target);
        if (target) { event.preventDefault(); event.stopImmediatePropagation(); this.open(target); }
      }
    };
    /** Native navigation counts the hidden merge placeholders as editable cells. */
    private navigate(target: Target, direction: -1 | 1): void {
      this.commitCell(target.table);
      const block = this.blocks.find(b => b.start === target.block.start);
      if (!block) return;
      try {
        const model = readTable(block);
        const cells = model.rows.flatMap((row, r) => row.flatMap((cell, c) => cell.isAnchor ? [{ r, c }] : []));
        const index = cells.findIndex(p => p.r === target.position.r && p.c === target.position.c);
        const next = cells[index + direction];
        const from = this.view.state.doc.line(block.start + 1).from, to = this.view.state.doc.line(block.end + 1).to;
        this.clearSelection();
        if (next) {
          const text = this.view.state.doc.sliceString(from, to);
          this.view.dispatch({ selection: { anchor: from + tableCellOffset(text, next.r, next.c) }, userEvent: 'select' });
        } else if (direction === 1 && model.rows.length < 200) {
          const text = writeTable(insertRow(model, model.rows.length - 1, 'below'));
          this.view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + tableCellOffset(text, model.rows.length, 0) }, userEvent: 'notes-workbench.table' });
        } else {
          this.view.dispatch({ selection: { anchor: direction === -1 ? Math.max(0, from - 1) : Math.min(this.view.state.doc.length, to + 1) }, userEvent: 'select' });
        }
        this.view.focus();
      } catch (error) { new Notice(String(error)); }
    }
    private command = (): boolean => {
      const active = this.target(this.view.dom.ownerDocument.activeElement);
      if (active) { this.open(active); return true; }
      const selected = this.view.dom.querySelector('.nw-cell-selected');
      const target = this.target(selected);
      if (!target) return false;
      this.open(target); return true;
    };
    private open(target: Target, event?: MouseEvent): void {
      this.menu?.hide();
      this.commitCell(target.table);
      const source = this.view.state.doc.toString();
      const block = this.blocks.find(b => b.start === target.block.start);
      if (!block) return;
      try {
        const model = readTable(block), p = target.position;
        let range = cellRange(model, p);
        const selected = this.selection;
        if (selected?.start === block.start && p.r >= selected.range.top && p.r <= selected.range.bottom && p.c >= selected.range.left && p.c <= selected.range.right) range = selected.range;
        else this.selection = { start: block.start, anchor: p, range };
        this.paintSelection();
        const from = this.view.state.doc.line(block.start + 1).from;
        const to = this.view.state.doc.line(block.end + 1).to;
        const file = this.view.state.field(editorInfoField, false)?.file?.path;
        const current = () => this.view.dom.isConnected && this.view.state.doc.toString() === source && this.view.state.field(editorInfoField, false)?.file?.path === file;
        const change = (fn: (m: TableModel) => TableModel, presentationOnly = false) => {
          if (!current()) { new Notice('表格或文稿已变化，请重新右键打开菜单。'); return; }
          try {
            const next = fn(model);
            if (JSON.stringify(next) === JSON.stringify(model)) return;
            if (presentationOnly) {
              this.clearSelection();
              this.view.dispatch({ changes: tablePresentationChange(source, block, next.presentation ?? {}), userEvent: 'notes-workbench.table' });
              return;
            }
            const text = writeTable(next);
            const caret = anchorOf(next, Math.min(p.r, next.rows.length - 1), Math.min(p.c, next.cols - 1));
            this.clearSelection();
            this.view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + tableCellOffset(text, caret.r, caret.c) }, userEvent: 'notes-workbench.table' });
            this.view.focus();
          } catch (error) { new Notice(String(error)); }
        };
        const menu = new Menu().setUseNativeMenu(false);
        this.menu = menu;
        menu.addItem(item => item.setTitle(range.top === range.bottom && range.left === range.right ? '表格 · Shift 点击可多选' : `已选 ${range.bottom - range.top + 1} 行 × ${range.right - range.left + 1} 列`).setIsLabel(true));
        const addAction = (m: Menu, action: TableAction) => m.addItem(item => {
          item.setTitle(action.title).setIcon(action.icon).setDisabled(action.disabled).onClick(() => { if (!action.disabled) change(action.run); });
          if (action.checked !== undefined) item.setChecked(action.checked);
          if (action.group === 'delete') item.setWarning(true);
        });
        const actions = tableActions(model, range);
        for (const [mode, title] of [['fit', '铺满正文（默认）'], ['scroll', '横向滚动（宽列）'], ['auto', '按内容适配']] as const) {
            menu.addItem(choice => choice.setTitle(title).setIcon('columns-3').setChecked((model.presentation?.mode ?? 'fit') === mode).onClick(() => change(m => {
              if ((m.presentation?.mode ?? 'fit') === mode) return m;
              const n = cloneModel(m);
              if (mode === 'scroll') {
                const widths = columnWidths(m), factor = Math.max(1, m.cols * 280 / widths.reduce((a, b) => a + b, 0));
                n.presentation = { ...n.presentation, widths: widths.map(w => Math.round(w * factor)) };
              }
              n.presentation = { ...n.presentation, mode }; return n;
            }, true)));
        }
        menu.addItem(choice => choice.setTitle('重置列宽与行高').setIcon('rotate-ccw').onClick(() => change(m => {
            const n = cloneModel(m); n.presentation = { ...n.presentation, widths: undefined, heights: undefined }; return n;
        }, true)));
        menu.addItem(item => item.setTitle('添加或修改题注').setIcon('text-cursor-input').onClick(() => {
          new CaptionModal(plugin.app, model.presentation?.caption ?? '', caption => change(m => {
            const n = cloneModel(m); n.presentation = { ...n.presentation, caption }; return n;
          }, true)).open();
        }));
        menu.addSeparator();
        actions.filter(a => a.group === 'insert').forEach(a => addAction(menu, a));
        menu.addSeparator();
        const multiple = model.rows.slice(range.top, range.bottom + 1).flatMap(row => row.slice(range.left, range.right + 1)).filter(cell => cell.isAnchor).length > 1;
        actions.filter(a => a.group === 'merge' && (a.id === 'merge' ? multiple : a.id.startsWith('merge-') ? !multiple : true)).forEach(a => addAction(menu, a));
        // Obsidian supports submenus at runtime; flatten gracefully if that changes.
        const submenu = (title: string, icon: string, group: TableAction['group']) => {
          const children = actions.filter(a => a.group === group);
          menu.addItem(item => {
            const create = (item as MenuItem & { setSubmenu?: () => Menu }).setSubmenu;
            if (create) { item.setTitle(title).setIcon(icon); const sub = create.call(item); children.forEach(a => addAction(sub, a)); }
            else { item.setTitle(title).setIsLabel(true); children.forEach(a => addAction(menu, a)); }
          });
        };
        submenu('列对齐', 'align-center', 'align');
        menu.addSeparator();
        menu.addItem(item => item.setTitle('复制单元格').setIcon('copy').onClick(async () => {
          try { await this.win.navigator.clipboard.writeText(copyCells(model, range)); }
          catch { new Notice('无法访问剪贴板，请使用系统复制快捷键。'); }
        }));
        menu.addItem(item => item.setTitle('粘贴到单元格').setIcon('clipboard-paste').onClick(async () => {
          try { const text = await this.win.navigator.clipboard.readText(); change(m => pasteCells(m, { r: range.top, c: range.left }, text)); }
          catch { new Notice('无法访问剪贴板，请使用系统粘贴快捷键。'); }
        }));
        submenu('删除', 'trash-2', 'delete');
        menu.onHide(() => { if (this.menu === menu) this.menu = null; });
        if (event) menu.showAtMouseEvent(event);
        else { const rect = target.cell.getBoundingClientRect(); menu.showAtPosition({ x: rect.left, y: rect.bottom }, this.view.dom.ownerDocument); }
      } catch (error) { new Notice(String(error)); }
    }
    private paintSelection(showSingle = true): void {
      this.view.dom.querySelectorAll('.nw-cell-selected').forEach(cell => cell.classList.remove('nw-cell-selected'));
      if (!this.selection) return;
      const { start, range } = this.selection;
      if (!showSingle && range.top === range.bottom && range.left === range.right) return;
      for (const table of this.view.dom.querySelectorAll<HTMLTableElement>('table.table-editor')) {
        if (this.source(table)?.start !== start) continue;
        for (let r = range.top; r <= range.bottom; r++) for (let c = range.left; c <= range.right; c++) table.rows[r]?.cells[c]?.classList.add('nw-cell-selected');
      }
    }
    update(update: ViewUpdate): void {
      if (update.docChanged) {
        for (const table of this.view.dom.querySelectorAll<HTMLTableElement>('table.table-editor')) {
          if (table.id) this.scrollPositions.set(table.id, table.parentElement!.scrollLeft);
        }
        // Entering a native cell reformats its Markdown. Keep the selection
        // anchor through that edit, otherwise the next Shift-click loses it.
        const previous = this.selection;
        let retained: Selection | null = null;
        if (previous && !update.transactions.some(t => t.isUserEvent('notes-workbench.table') || t.isUserEvent('undo') || t.isUserEvent('redo'))) {
          try {
            const oldBlock = this.blocks.find(b => b.start === previous.start);
            if (oldBlock) {
              const oldModel = readTable(oldBlock);
              const mapped = update.changes.mapPos(update.startState.doc.line(oldBlock.tableStart + 1).from, -1);
              const line = update.state.doc.lineAt(mapped).number - 1;
              const nextBlock = tableBlocks(update.state.doc.toString()).find(b => b.tableStart === line || b.start === line);
              if (nextBlock) {
                const nextModel = readTable(nextBlock);
                if (oldModel.rows.length === nextModel.rows.length && oldModel.cols === nextModel.cols) {
                  retained = {
                    start: nextBlock.start,
                    anchor: previous.anchor,
                    range: cellRange(nextModel, { r: previous.range.top, c: previous.range.left }, { r: previous.range.bottom, c: previous.range.right })
                  };
                }
              }
            }
          } catch { /* Structural edits invalidate the selection. */ }
        }
        this.clearSelection(); this.selection = retained;
      }
      if (update.docChanged || update.viewportChanged || update.geometryChanged) this.schedule(update.docChanged);
    }
    private schedule(changed: boolean): void {
      if (changed) this.blocks = tableBlocks(this.view.state.doc.toString());
      if (this.scheduled || this.destroyed) return;
      this.scheduled = true;
      this.win.queueMicrotask(() => {
        this.scheduled = false;
        if (this.destroyed) return;
        if (!this.view.state.field(editorLivePreviewField, false) || this.cancelResize) return;
        const ids = this.blocks.map(b => b.presentation?.id);
        for (const id of this.scrollPositions.keys()) if (!ids.includes(id)) this.scrollPositions.delete(id);
        for (const table of this.view.dom.querySelectorAll<HTMLTableElement>('table.table-editor')) {
          const block = this.source(table);
          if (block) {
            try {
              const fresh = !table.classList.contains('nw-layout-table');
              applyTableSpans(table, readTable(block));
              applyVisualCaption(table, {
                kind: 'table', start: block.start, line: block.tableStart, end: block.end,
                number: this.blocks.indexOf(block) + 1, meta: block.presentation ?? {},
                duplicate: !!block.presentation?.id && ids.filter(id => id === block.presentation!.id).length > 1
              });
              if (fresh && table.id && this.scrollPositions.has(table.id)) table.parentElement!.scrollLeft = this.scrollPositions.get(table.id)!;
            }
            catch (error) { console.warn('Notes Workbench table:', error); }
          }
        }
        this.paintSelection(false);
        // These child mutations are our colgroup/caption decorations. They do
        // not require another pass through every visible table.
        this.observer.takeRecords();
      });
    }
    destroy(): void {
      this.destroyed = true; this.observer.disconnect();
      this.cancelResize?.();
      this.clearResizeFeedback();
      this.menu?.hide();
      if (this.editor && commands.get(this.editor) === this.command) commands.delete(this.editor);
      this.view.dom.removeEventListener('contextmenu', this.contextMenu, true);
      this.view.dom.removeEventListener('pointerdown', this.pointerDown, true);
      this.view.dom.removeEventListener('pointermove', this.pointerMove, true);
      this.view.dom.removeEventListener('pointerleave', this.pointerLeave);
      this.view.dom.removeEventListener('scroll', this.scrolled, true);
      this.view.dom.removeEventListener('keydown', this.keyDown, true);
      this.view.dom.removeEventListener('compositionstart', this.compositionStart, true);
      this.view.dom.removeEventListener('compositionend', this.compositionEnd, true);
      this.clearSelection();
      for (const table of this.view.dom.querySelectorAll('.nw-managed-table')) {
        table.classList.remove('nw-managed-table');
        table.querySelectorAll('td,th').forEach(cell => { cell.classList.remove('nw-covered-cell'); cell.removeAttribute('rowspan'); cell.removeAttribute('colspan'); });
      }
    }
  }));
  return commands;
}
