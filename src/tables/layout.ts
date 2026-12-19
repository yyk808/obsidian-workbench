import type { TableModel } from './model';

export function columnWidths(model: TableModel): number[] {
  return Array.from({ length: model.cols }, (_, i) => Math.max(32, model.presentation?.widths?.[i] ?? (model.presentation?.mode === 'scroll' ? 280 : 180)));
}

/** Fit mode redistributes the adjacent pair; scrolling mode grows the canvas. */
export function resizeColumns(widths: number[], column: number, delta: number, fit: boolean): number[] {
  const next = widths.slice();
  if (fit && column >= next.length - 1) return next;
  const minimum = fit ? Math.min(48, (next[column] + next[column + 1]) / 4) : 48;
  const change = Math.max(minimum - next[column], Math.min(delta, fit ? next[column + 1] - minimum : 2400 - next[column]));
  next[column] += change;
  if (fit) next[column + 1] -= change;
  return next.map(n => Math.round(n * 100) / 100);
}

export function applyTableLayout(table: HTMLTableElement, model: TableModel): void {
  const mode = model.presentation?.mode ?? 'fit';
  table.classList.add('nw-layout-table');
  table.dataset.nwTableMode = mode;
  const widths = columnWidths(model), total = widths.reduce((a, b) => a + b, 0);
  let group = table.querySelector<HTMLTableColElement>('colgroup.nw-columns');
  if (!group) { group = table.ownerDocument.createElement('colgroup'); group.className = 'nw-columns'; table.prepend(group); }
  while (group.children.length > model.cols) group.lastElementChild!.remove();
  widths.forEach((width, i) => {
    const col = group!.children[i] as HTMLElement ?? group!.appendChild(table.ownerDocument.createElement('col'));
    col.style.width = mode === 'auto' ? '' : `${width / total * 100}%`;
  });
  table.style.width = mode === 'scroll' ? `${Math.round(total)}px` : mode === 'fit' ? '100%' : 'auto';
  table.style.minWidth = mode === 'scroll' ? '100%' : '';
  Array.from(table.rows).forEach((row, r) => { row.style.height = model.presentation?.heights?.[r] ? `${model.presentation.heights[r]}px` : ''; });
  // Reuse the native scrolling wrapper whenever possible.
  let wrapper = table.parentElement!;
  if (!wrapper.matches('.table-wrapper,.nw-table-scroll')) {
    if (table.closest('.markdown-source-view')) return;
    wrapper = table.ownerDocument.createElement('div'); table.replaceWith(wrapper); wrapper.append(table);
  }
  wrapper.classList.add('nw-table-scroll');
  wrapper.dataset.nwTableMode = mode;
}
