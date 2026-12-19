import type { TableModel } from './model';
import { readTable, tableBlocks } from './source';
import { applyTableLayout } from './layout';
import { applyVisualCaption } from '../figures/display';
import { visualBlocks } from '../figures/source';

/** Keep the native renderer's cell contents, links, images, math and footnotes. */
export function applyTableSpans(table: HTMLTableElement, model: TableModel): void {
  const rows = Array.from(table.rows);
  if (rows.length !== model.rows.length || rows.some(r => r.cells.length !== model.cols)) throw new Error('表格显示结构与源码不一致，请检查表格语法。');
  table.classList.add('nw-managed-table');
  rows.forEach((row, r) => Array.from(row.cells).forEach((cell, c) => {
    const m = model.rows[r][c];
    cell.classList.toggle('nw-covered-cell', !m.isAnchor);
    cell.rowSpan = m.isAnchor ? m.rowspan : 1;
    cell.colSpan = m.isAnchor ? m.colspan : 1;
    cell.style.textAlign = model.aligns[c] === 'none' ? '' : model.aligns[c];
  }));
  applyTableLayout(table, model);
}

/** Invisible anchors disambiguate tables in the full-document renderer (section info is null there). */
export function prepareTableExport(source: string): { source: string; finish(root: HTMLElement): void } {
  const blocks = tableBlocks(source);
  const lines = source.split('\n');
  const id = 'nw-table-' + crypto.randomUUID();
  const models = blocks.map(readTable);
  const visuals = visualBlocks(source).filter(b => b.kind === 'table');
  for (let i = blocks.length - 1; i >= 0; i--) lines.splice(blocks[i].start, 0, `<div data-nw-table-marker="${id}-${i}"></div>`, '');
  return {
    source: lines.join('\n'),
    finish(root) {
      blocks.forEach((block, i) => {
        const marker = root.querySelector(`[data-nw-table-marker="${id}-${i}"]`);
        let next = marker?.nextElementSibling ?? null;
        // Obsidian may wrap each block in an element.
        if (!next && marker?.parentElement !== root) next = marker?.parentElement?.nextElementSibling ?? null;
        const table = next?.matches('table') ? next as HTMLTableElement : next?.querySelector('table');
        if (!marker || !table) throw new Error('无法定位合并表格，已停止导出，避免丢失单元格。');
        applyTableSpans(table, models[i]);
        applyVisualCaption(table, visuals[i]);
        // Remove placeholders in portable output so text extraction and accessibility agree with the visual table.
        table.querySelectorAll('.nw-covered-cell').forEach(cell => cell.remove());
        marker.remove();
      });
    }
  };
}
