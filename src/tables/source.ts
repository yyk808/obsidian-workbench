import { cloneModel, type TableModel } from './model';
import { isSeparatorLine, looksLikeTableLine, parseTable, splitRow } from './parser';
import { serializeExtended } from './serializer';
import { readVisualMeta, visualMetaLine, visualId, type VisualMeta } from '../visual-meta';

export const TABLE_MARKER = '<!-- notes-workbench:table -->';
export interface TableBlock { start: number; tableStart: number; end: number; text: string; managed: boolean; presentation?: VisualMeta }

/** Only top-level pipe tables; never reinterpret fenced examples, YAML or indented code. */
export function tableBlocks(source: string): TableBlock[] {
  const lines = source.split('\n');
  const result: TableBlock[] = [];
  let fence = ''; let yaml = lines[0]?.trim() === '---'; let comment = false;
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    if (yaml) { if (i > 0 && /^(---|\.\.\.)\s*$/.test(line)) yaml = false; continue; }
    if (comment) { if (line.includes('-->')) comment = false; continue; }
    if (!fence && line.trimStart().startsWith('<!--')) { comment = !line.includes('-->'); continue; }
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = ''; continue; }
    if (fence || /^(?: {4}|\t|>)/.test(line) || !looksLikeTableLine(line)) continue;
    if (!looksLikeTableLine(lines[i + 1]) || !isSeparatorLine(lines[i + 1]) || isSeparatorLine(line)) continue;
    if (splitRow(line).length !== splitRow(lines[i + 1]).length) continue;
    let end = i + 1;
    while (end + 1 < lines.length && looksLikeTableLine(lines[end + 1]) && !/^(?: {4}|\t|>)/.test(lines[end + 1]) && !isSeparatorLine(lines[end + 1])) end++;
    let marker = i - 1;
    while (marker >= 0 && !lines[marker].trim()) marker--;
    const presentation = readVisualMeta(lines[marker] ?? '');
    const metaStart = marker;
    if (presentation) { marker--; while (marker >= 0 && !lines[marker].trim()) marker--; }
    const managed = lines[marker]?.trim() === TABLE_MARKER;
    result.push({ start: managed ? marker : presentation ? metaStart : i, tableStart: i, end, text: lines.slice(i, end + 1).join('\n'), managed, presentation });
    i = end;
  }
  return result;
}

export function readTable(block: TableBlock): TableModel {
  const { model, warnings } = parseTable(block.text, block.managed);
  model.presentation = block.presentation;
  if (warnings.length) throw new Error('表格行列数不一致，请先在源码模式中检查。');
  validateTable(model);
  return model;
}

/** Reject nonrectangular spans rather than hide unrelated cell contents. */
export function validateTable(m: TableModel): void {
  if (m.headerRows !== 1 || m.rows.length > 200 || m.cols > 30) throw new Error('表格操作支持一个表头行，最多 200 行、30 列。');
  const covered = new Set<string>();
  for (let r = 0; r < m.rows.length; r++) for (let c = 0; c < m.cols; c++) {
    const cell = m.rows[r][c];
    if (!cell.isAnchor) continue;
    if (r + cell.rowspan > m.rows.length || c + cell.colspan > m.cols || (r === 0 && cell.rowspan > 1)) throw new Error('表头和正文不能跨区合并。');
    for (let rr = r; rr < r + cell.rowspan; rr++) for (let cc = c; cc < c + cell.colspan; cc++) {
      const k = `${rr}:${cc}`;
      if (covered.has(k) || (rr !== r || cc !== c) && m.rows[rr][cc].isAnchor) throw new Error('合并单元格必须构成完整的矩形。');
      covered.add(k);
    }
  }
  if (covered.size !== m.rows.length * m.cols) throw new Error('存在没有归属的合并单元格。');
}

/** Preserve Markdown in cells, escape structural pipes and keep each row on one line. */
export function writeTable(model: TableModel): string {
  validateTable(model);
  const m = cloneModel(model);
  for (const row of m.rows) for (const cell of row) if (cell.isAnchor) {
    let text = cell.raw.replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
    // Encode all literal pipes including wiki-link aliases, retaining existing escapes.
    text = text.replace(/(\\*)\|/g, (_, slashes: string) => slashes + (slashes.length % 2 ? '' : '\\') + '|');
    if (text.trim() === '<') text = '&lt;';
    if (text.trim() === '^^') text = '&#94;&#94;';
    cell.raw = text;
  }
  const presentation = { ...m.presentation, id: m.presentation?.id ?? visualId('table') };
  // Captions belong to portable metadata, not the upstream caption-line extension.
  if (m.caption && !presentation.caption) presentation.caption = m.caption.text;
  m.caption = undefined;
  return TABLE_MARKER + '\n' + visualMetaLine(presentation) + '\n\n' + serializeExtended(m);
}

/** Change presentation without replacing the native table or entering a cell. */
export function tablePresentationChange(source: string, block: TableBlock, presentation: VisualMeta): { from: number; to: number; insert: string } {
  const lines = source.split('\n');
  let at = block.start;
  while (at < block.tableStart && !readVisualMeta(lines[at])) at++;
  const existing = at < block.tableStart;
  if (!existing) at = block.start + (block.managed ? 1 : 0);
  const from = lines.slice(0, at).reduce((n, line) => n + line.length + 1, 0);
  const meta = { ...presentation, id: presentation.id ?? block.presentation?.id ?? visualId('table') };
  return { from, to: existing ? from + lines[at].length : from, insert: visualMetaLine(meta) + (existing ? '' : '\n\n') };
}

/** Locate a cell in our emitted Markdown, counting only unescaped column pipes. */
export function tableCellOffset(text: string, row: number, col: number): number {
  const block = tableBlocks(text)[0];
  if (!block) throw new Error('找不到表格。');
  const lines = text.split('\n'), lineNumber = block.tableStart + row + (row > 0 ? 1 : 0);
  const line = lines[lineNumber];
  if (line === undefined) throw new Error('找不到单元格。');
  let column = -1, slashes = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '|' && slashes % 2 === 0 && ++column === col) {
      let ch = i + 1;
      while (line[ch] === ' ' && ch < line.length - 1) ch++;
      if (line[ch] === '|') ch = i + 1;
      return lines.slice(0, lineNumber).reduce((n, l) => n + l.length + 1, 0) + ch;
    }
    slashes = line[i] === '\\' ? slashes + 1 : 0;
  }
  throw new Error('找不到单元格。');
}
