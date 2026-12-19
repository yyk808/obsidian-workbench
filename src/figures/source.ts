import { tableBlocks, TABLE_MARKER } from '../tables/source';
import { readVisualMeta, visualMetaLine, visualId, type VisualMeta } from '../visual-meta';

export interface VisualBlock {
  kind: 'figure' | 'table';
  start: number;
  line: number;
  end: number;
  number: number;
  meta: VisualMeta;
  duplicate?: boolean;
}

function standaloneMarkdownImage(line: string): boolean {
  const start = /^ {0,3}!\[(?:\\.|[^\]\\])*\]\(/.exec(line);
  if (!start) return false;
  let depth = 1, quote = '', angle = false;
  for (let i = start[0].length; i < line.length; i++) {
    const c = line[i];
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (angle) { if (c === '>') angle = false; continue; }
    if ((c === '"' || c === "'") && /\s/.test(line[i - 1])) { quote = c; continue; }
    if (c === '<') { angle = true; continue; }
    if (c === '(') depth++;
    if (c === ')' && --depth === 0) return !line.slice(i + 1).trim();
  }
  return false;
}

/** Source order, independent of the viewport; ignore examples and inline icons. */
export function visualBlocks(source: string): VisualBlock[] {
  const tables = tableBlocks(source);
  const blocks: VisualBlock[] = tables.map((b, i) => ({ kind: 'table', start: b.start, line: b.tableStart, end: b.end, number: i + 1, meta: b.presentation ?? {} }));
  const lines = source.split('\n');
  let fence = '', yaml = lines[0]?.trim() === '---', comment = false, number = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (yaml) { if (i > 0 && /^(---|\.\.\.)\s*$/.test(line)) yaml = false; continue; }
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = ''; continue; }
    if (fence) continue;
    if (comment) { if (line.includes('-->')) comment = false; continue; }
    if (line.trimStart().startsWith('<!--')) { comment = !line.includes('-->'); continue; }
    if (tables.some(t => i >= t.tableStart && i <= t.end)) continue;
    const wiki = /^ {0,3}!\[\[([^\]]+)\]\]\s*$/.exec(line);
    const markdown = standaloneMarkdownImage(line);
    if (!markdown && !(wiki && /\.(?:png|jpe?g|gif|svg|webp|avif|bmp|heic|tiff?)(?:[|#?]|$)/i.test(wiki[1]))) continue;
    let before = i - 1;
    while (before >= 0 && !lines[before].trim()) before--;
    const meta = readVisualMeta(lines[before] ?? '');
    blocks.push({ kind: 'figure', start: meta ? before : i, line: i, end: i, number: ++number, meta: meta ?? {} });
  }
  const counts = new Map<string, number>();
  blocks.forEach(b => { if (b.meta.id) counts.set(b.meta.id, (counts.get(b.meta.id) ?? 0) + 1); });
  blocks.forEach(b => { b.duplicate = !!b.meta.id && counts.get(b.meta.id)! > 1; });
  return blocks.sort((a, b) => a.line - b.line);
}

export function visualLabel(block: VisualBlock): string { return `${block.kind === 'figure' ? '图' : '表'} ${block.number}`; }

export function visualReferences(source: string): { from: number; to: number; id: string }[] {
  const result: { from: number; to: number; id: string }[] = [];
  let fence = '', yaml = source.startsWith('---\n'), offset = 0, comment = false;
  for (const [i, line] of source.split('\n').entries()) {
    const from = offset; offset += line.length + 1;
    if (yaml) { if (i > 0 && /^(---|\.\.\.)\s*$/.test(line)) yaml = false; continue; }
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) { if (!fence) fence = f[1]; else if (f[1][0] === fence[0] && f[1].length >= fence.length) fence = ''; continue; }
    if (fence || /^(?: {4}|\t)/.test(line)) continue;
    if (comment) { if (line.includes('-->')) comment = false; continue; }
    if (line.trimStart().startsWith('<!--')) { comment = !line.includes('-->'); continue; }
    // Mask inline code without shifting positions.
    const masked = line.replace(/(`+).*?\1/g, m => ' '.repeat(m.length));
    for (const m of masked.matchAll(/(?<!!|\\)\[[^\]\n]*\]\(#((?:fig|tbl)-[\w-]+)\)/g)) result.push({ from: from + m.index!, to: from + m.index! + m[0].length, id: m[1] });
  }
  return result;
}

/** Only metadata is edited: preserve the user's cell formatting and image syntax. */
export function withVisualMeta(source: string, block: VisualBlock, patch: VisualMeta = {}): { source: string; id: string; addedLines: number; change: { from: number; to: number; insert: string } } {
  const lines = source.split('\n');
  const meta = { ...block.meta, ...patch, id: block.duplicate ? visualId(block.kind) : block.meta.id ?? visualId(block.kind) };
  const before = lines.slice(block.start, block.line);
  const index = before.findIndex(l => !!readVisualMeta(l));
  const at = index >= 0 ? block.start + index : lines[block.start]?.trim() === TABLE_MARKER ? block.start + 1 : block.start;
  const from = lines.slice(0, at).reduce((n, line) => n + line.length + 1, 0);
  const change = { from, to: index >= 0 ? from + lines[at].length : from, insert: visualMetaLine(meta) + (index < 0 ? '\n\n' : '') };
  return { source: source.slice(0, change.from) + change.insert + source.slice(change.to), id: meta.id, addedLines: index < 0 ? 2 : 0, change };
}
