// This registry also defines the allowed frontmatter values and the property picker.
export const protections = {
  font_shuffle: {
    label: '字体映射混淆',
    notice: '字体混淆可能影响复制、查找和读屏。',
    apply: async (view: HTMLElement, slug: string) => (await import('./font-shuffle')).shuffleFont(view, slug)
  }
};
export type Protection = keyof typeof protections;

export function protectionTags(value: unknown): Protection[] {
  if (value == null || value === '') return [];
  const tags = new Set<Protection>();
  for (const tag of Array.isArray(value) ? value : [value]) {
    if (typeof tag !== 'string' || !Object.hasOwn(protections, tag)) {
      throw new Error('无效的 protect 标签，可用值为 ' + Object.keys(protections).join('、'));
    }
    tags.add(tag as Protection);
  }
  return [...tags];
}

// Return trusted build-generated styles outside .nw-document so reading time
// never counts embedded resources. No vault fields are interpolated into CSS.
export async function protectArticle(view: HTMLElement, slug: string, tags: Protection[]): Promise<string> {
  const applied = [];
  let css = '';
  for (const tag of tags) {
    const result = await protections[tag].apply(view, slug);
    if (!result) continue;
    applied.push(protections[tag]);
    css += result.css;
  }
  if (!applied.length) return '';
  const metadata = view.querySelector('.nw-article-header .article-metadata');
  if (!metadata) throw new Error('文稿缺少保护提示的位置。');
  const indicator = view.ownerDocument.createElement('button');
  indicator.type = 'button';
  indicator.className = 'nw-protection';
  indicator.setAttribute('aria-label', '本文保护措施，' + applied.map(item => item.label).join('、'));
  indicator.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 8.5 8 11 4.6-2.5 8-6 8-11V5Z"/><path d="m8.5 12 2.3 2.3 4.8-5"/></svg>';
  const bubble = view.ownerDocument.createElement('span');
  bubble.id = 'nw-protection-notice';
  bubble.setAttribute('popover', 'auto');
  bubble.textContent = applied.map(item => item.notice).join(' ');
  indicator.setAttribute('popovertarget', bubble.id);
  metadata.append(indicator, bubble);
  return css ? '<style>' + css + '</style>' : '';
}
