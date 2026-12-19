/** A non-secret marker lets Obsidian discover a private note without storing its body. */
export const PRIVATE_PLACEHOLDER = '<!-- notes-workbench:private-v1 -->\n';
const privateAliases = new Set<string>();

export function isPrivatePlaceholder(source: string): boolean { return source === PRIVATE_PLACEHOLDER; }
export function registerPrivateAlias(path: string): void { privateAliases.add(path); }
export function unregisterPrivateAlias(path: string): void { privateAliases.delete(path); }
export function isPrivateAlias(path: string): boolean { return privateAliases.has(path); }

/** Keep encrypted containers and their references out of every output path. */
export function isPrivatePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return normalized === '20 private' || normalized.startsWith('20 private/') || normalized.endsWith('.nsec') || privateAliases.has(path);
}

export function hasPrivateReference(source: string): boolean {
  let value = source;
  try { value = decodeURIComponent(source); } catch { /* Invalid escapes stay literal. */ }
  return /(?:^|[\s(["'!])(?:\/?20[\s_-]+private\/|[^\s)\]"']+\.nsec\b)/i.test(value)
    || /20[\s_-]+private\//i.test(value)
    || /\.nsec(?:\b|$)/i.test(value);
}

export function assertPublicDocument(path: string, source?: string): void {
  if (isPrivatePath(path) || (source !== undefined && (isPrivatePlaceholder(source) || hasPrivateReference(source)))) {
    throw new Error('文稿引用了私密文件，已停止导出或发布。');
  }
}
