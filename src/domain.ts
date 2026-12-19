/** Pure document rules, shared by export, publishing and regression tests. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function stripFrontmatter(markdown: string): string {
  return markdown.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/, '');
}

export function documentTitle(frontmatter: Record<string, unknown>, fileTitle: string): string {
  return typeof frontmatter.title === 'string' && frontmatter.title.trim() ? frontmatter.title.trim() : fileTitle;
}

export function isPublished(frontmatter: Record<string, unknown> = {}): boolean {
  return frontmatter.publish === true && frontmatter.draft !== true && frontmatter.draft !== 'true';
}

export type WritingChannel = 'essay' | 'tech' | 'other' | 'hidden';

export function writingChannel(value: unknown): WritingChannel {
  if (value === undefined || value === null || value === '') return 'other';
  if (value === 'essay' || value === 'tech' || value === 'hidden') return value;
  throw new Error(`无效的 channel：${String(value)}。请使用 essay、tech 或 hidden。`);
}

export function slugFor(path: string, explicit?: unknown): string {
  // Full relative path avoids collisions between notes with the same basename.
  const value = typeof explicit === 'string' && explicit.trim() ? explicit.trim() : path.replace(/\.md$/i, '').replaceAll('/', '-');
  if (typeof explicit === 'string' && (!/^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(value) || value === 'index')) {
    throw new Error(`无效的 slug：${value}。请使用文字、数字、短横线或下划线，且不要使用 index。`);
  }
  const slug = value.normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase();
  if (!slug || slug === 'index') throw new Error(`请为文稿设置唯一的 slug：${path}`);
  return slug;
}

export function safeRelativeFolder(path: string): string {
  const clean = path.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!clean || clean.startsWith('/') || clean.split('/').some(p => !p || p === '.' || p === '..' || p.startsWith('.')) || /^[a-z]:/i.test(clean)) {
    throw new Error('输出目录必须是仓库内的普通子目录。');
  }
  if (!clean.startsWith('30 Release/')) throw new Error('输出目录必须位于 30 Release/ 下，避免覆盖原稿。');
  return clean;
}

export function uniqueSlugs(entries: { path: string; slug: string }[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const entry of entries) {
    const normalized = entry.slug.normalize('NFC').toLowerCase();
    if (used.has(normalized)) throw new Error(`发布路径重复：${entry.slug}，请为文稿设置不同的 slug。`);
    used.add(normalized);
    map.set(entry.path, entry.slug);
  }
  return map;
}

export function headingId(text: string, used: Set<string>): string {
  const base = text.normalize('NFC').trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '') || 'section';
  let id = base;
  let suffix = 1;
  while (used.has(id)) id = `${base}-${suffix++}`;
  used.add(id);
  return id;
}

export function sanitizeDocument(root: HTMLElement): void {
  root.querySelectorAll('script,iframe,object,embed,form,textarea,select,link,meta,base').forEach(e => e.remove());
  root.querySelectorAll<HTMLInputElement>('input:not([type="checkbox"])').forEach(input => {
    if (!(input.type === 'range' && input.closest('.nw-widget[data-nw-widget="range"]'))) input.remove();
  });
  root.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
    if (!(button.matches('[data-nw-tab]') && button.closest('.nw-widget[data-nw-widget="tabs"]')) &&
        !(button.matches('[data-nw-reset]') && button.closest('.nw-widget[data-nw-widget="range"]'))) button.remove();
  });
  root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(input => {
    input.disabled = true;
    input.removeAttribute('form');
    input.removeAttribute('name');
    input.tabIndex = -1;
  });
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name) || ['srcdoc', 'contenteditable', 'formaction', 'ping'].includes(attr.name)) el.removeAttribute(attr.name);
      if (['href', 'src', 'xlink:href'].includes(attr.name) && /^\s*(?:javascript|vbscript|file):/i.test(attr.value)) el.removeAttribute(attr.name);
    }
  }
}
