/** Portable, non-executable presentation data stored beside the Markdown block. */
export interface VisualMeta {
  id?: string;
  caption?: string;
  mode?: 'fit' | 'scroll' | 'auto';
  widths?: number[];
  heights?: number[];
}

export const VISUAL_MARKER = /^\s*<!-- notes-workbench:visual (\{.*\}) -->\s*$/;
export function readVisualMeta(line: string): VisualMeta | undefined {
  const match = VISUAL_MARKER.exec(line);
  if (!match) return;
  try {
    const data = JSON.parse(match[1]);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const result: VisualMeta = {};
    if (typeof data.id === 'string' && /^(fig|tbl)-[\w-]{1,80}$/.test(data.id)) result.id = data.id;
    if (typeof data.caption === 'string') result.caption = data.caption.slice(0, 2000);
    if (['fit', 'scroll', 'auto'].includes(data.mode)) result.mode = data.mode;
    for (const key of ['widths', 'heights'] as const) {
      if (Array.isArray(data[key]) && data[key].length <= (key === 'widths' ? 30 : 200) && data[key].every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000)) result[key] = [...data[key]];
    }
    return result;
  } catch { return; }
}

export function visualMetaLine(meta: VisualMeta): string {
  const ordered = { id: meta.id, caption: meta.caption, mode: meta.mode, widths: meta.widths, heights: meta.heights };
  return '<!-- notes-workbench:visual ' + JSON.stringify(ordered).replace(/</g, '\\u003c').replace(/>/g, '\\u003e') + ' -->';
}
export function visualId(kind: 'figure' | 'table'): string {
  return `${kind === 'figure' ? 'fig' : 'tbl'}-${crypto.randomUUID().slice(0, 12)}`;
}
