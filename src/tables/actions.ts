import { anchorOf, cloneModel, type TableModel } from './model';
import * as ops from './ops';
import { validateTable } from './source';

export interface CellPosition { r: number; c: number }
export interface CellRange { top: number; bottom: number; left: number; right: number }
export interface TableAction {
  id: string;
  title: string;
  icon: string;
  group: 'insert' | 'merge' | 'align' | 'delete';
  disabled: boolean;
  checked?: boolean;
  run(model: TableModel): TableModel;
}

/** Include whole merged cells so the highlight and the action affect the same rectangle. */
export function cellRange(model: TableModel, a: CellPosition, b = a): CellRange {
  const range = { top: Math.min(a.r, b.r), bottom: Math.max(a.r, b.r), left: Math.min(a.c, b.c), right: Math.max(a.c, b.c) };
  if (range.top < 0 || range.left < 0 || range.bottom >= model.rows.length || range.right >= model.cols) throw new Error('单元格已变化，请重新选择。');
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (let r = range.top; r <= range.bottom; r++) for (let c = range.left; c <= range.right; c++) {
      const p = anchorOf(model, r, c), cell = model.rows[p.r][p.c];
      const next = { top: Math.min(range.top, p.r), left: Math.min(range.left, p.c), bottom: Math.max(range.bottom, p.r + cell.rowspan - 1), right: Math.max(range.right, p.c + cell.colspan - 1) };
      if (Object.keys(next).some(k => next[k as keyof CellRange] !== range[k as keyof CellRange])) { Object.assign(range, next); expanded = true; }
    }
  }
  return range;
}

export function tableActions(model: TableModel, range: CellRange): TableAction[] {
  const { top, bottom, left, right } = range;
  let anchors = 0, merged = false;
  for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) {
    const cell = model.rows[r][c];
    if (cell.isAnchor) { anchors++; merged ||= cell.rowspan > 1 || cell.colspan > 1; }
  }
  const single = anchors === 1;
  const merge = (m: TableModel, b = bottom, rr = right) => ops.mergeRange(m, top, left, b, rr);
  const actions: TableAction[] = [
    { id: 'row-above', title: '上方插入行', icon: 'arrow-up', group: 'insert', disabled: top === 0 || model.rows.length >= 200, run: m => ops.insertRow(m, top, 'above') },
    { id: 'row-below', title: '下方插入行', icon: 'arrow-down', group: 'insert', disabled: model.rows.length >= 200, run: m => ops.insertRow(m, bottom, 'below') },
    { id: 'col-left', title: '左侧插入列', icon: 'arrow-left', group: 'insert', disabled: model.cols >= 30, run: m => ops.insertCol(m, left, 'left') },
    { id: 'col-right', title: '右侧插入列', icon: 'arrow-right', group: 'insert', disabled: model.cols >= 30, run: m => ops.insertCol(m, right, 'right') },
    { id: 'merge', title: '合并选中单元格', icon: 'combine', group: 'merge', disabled: single || top === 0 && bottom > 0, run: m => merge(m) },
    { id: 'merge-right', title: '向右合并', icon: 'arrow-right-to-line', group: 'merge', disabled: !single || right === model.cols - 1, run: m => merge(m, bottom, right + 1) },
    { id: 'merge-down', title: '向下合并', icon: 'arrow-down-to-line', group: 'merge', disabled: !single || top === 0 || bottom === model.rows.length - 1, run: m => merge(m, bottom + 1) },
    { id: 'split', title: '拆分单元格', icon: 'split', group: 'merge', disabled: !merged, run: m => {
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) m = ops.splitCell(m, r, c);
      return m;
    } }
  ];
  for (const [title, align, icon] of [['列左对齐', 'left', 'align-left'], ['列居中', 'center', 'align-center'], ['列右对齐', 'right', 'align-right']] as const) {
    actions.push({ id: `align-${align}`, title, icon, group: 'align', disabled: false, checked: model.aligns.slice(left, right + 1).every(a => a === align), run: m => {
      for (let c = left; c <= right; c++) m = ops.setColAlign(m, c, align);
      return m;
    } });
  }
  actions.push(
    { id: 'delete-rows', title: top === bottom ? '删除行' : '删除选中行', icon: 'rows-3', group: 'delete', disabled: top === 0, run: m => {
      for (let r = bottom; r >= top; r--) m = ops.deleteRow(m, r);
      return m;
    } },
    { id: 'delete-cols', title: left === right ? '删除列' : '删除选中列', icon: 'columns-3', group: 'delete', disabled: right - left + 1 === model.cols, run: m => {
      for (let c = right; c >= left; c--) m = ops.deleteCol(m, c);
      return m;
    } }
  );
  return actions;
}

export function copyCells(model: TableModel, range: CellRange): string {
  return model.rows.slice(range.top, range.bottom + 1).map(row => row.slice(range.left, range.right + 1).map(cell => cell.isAnchor ? cell.raw.replace(/<br\s*\/?>/gi, ' ') : '').join('\t')).join('\n');
}

/** Paste is atomic: reject overlap with a merge before touching any cell. */
export function pasteCells(model: TableModel, position: CellPosition, text: string): TableModel {
  const matrix = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(row => row.split('\t'));
  const height = matrix.length, width = Math.max(...matrix.map(row => row.length));
  if (position.r + height > model.rows.length || position.c + width > model.cols) throw new Error('粘贴区域超过表格范围，请先增加行列。');
  const m = cloneModel(model);
  matrix.forEach((row, dr) => row.forEach((text, dc) => {
    const cell = m.rows[position.r + dr][position.c + dc];
    if (!cell.isAnchor || cell.rowspan > 1 || cell.colspan > 1) throw new Error('请先拆分粘贴区域中的合并单元格。');
    cell.raw = text;
  }));
  validateTable(m);
  return m;
}
