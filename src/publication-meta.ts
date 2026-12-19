import type { WorkbenchSettings } from './settings';

type Layout = Pick<WorkbenchSettings, 'documentWidth' | 'fontSize' | 'lineHeight' | 'centerImages'>;
const publicText = (value: unknown, length: number) =>
  typeof value === 'string' ? value.trim().slice(0, length) || undefined : undefined;

export function publicationMeta(meta: Record<string, unknown>, mtime: number) {
  const date = meta.date ? new Date(String(meta.date)) : new Date(mtime);
  return {
    date: (Number.isNaN(date.getTime()) ? new Date(mtime) : date).toISOString().slice(0, 10),
    category: publicText(meta.category, 32),
    description: publicText(meta.description ?? meta.summary, 180)
  };
}

// Only scalar publication settings cross the repository boundary. Never export vault paths.
export function publicLayout(settings?: Partial<Layout>) {
  const numeric = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && value >= min && value <= max ? value : fallback;
  return {
    documentWidth: numeric(settings?.documentWidth, 560, 960, 740),
    fontSize: numeric(settings?.fontSize, 14, 24, 17),
    lineHeight: numeric(settings?.lineHeight, 1.3, 2.2, 1.75),
    centerImages: settings?.centerImages !== false
  };
}

export function variableStyle(settings: Layout): string {
  return `--nw-width:${settings.documentWidth}px;--nw-font-size:${settings.fontSize}px;--nw-line-height:${settings.lineHeight};`;
}
