// Icons are 24-unit stroke paths. Aliases share the icon and palette but
// keep their own displayed name and data-callout for theme overrides.
const kinds = new Map<string, { color: string; path: string }>();
function icon(types: string, color: string, path: string) {
  for (const type of types.split(' ')) kinds.set(type, { color, path });
}
const circle = 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0Z';
icon('note', 'blue', 'M3 21l1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20Z M14 6l4 4');
icon('abstract summary tldr', 'teal', 'M8 5H5v16h14V5h-3 M9 3h6v4H9Z M9 12h.1M12 12h4M9 16h.1M12 16h4');
icon('info', 'blue', circle + ' M12 11v6M12 7h.01');
icon('todo', 'blue', circle + ' M7 12l3 3 7-7');
icon('tip hint important', 'teal', 'M12 22C4 22 2 14 7 8q0 4 3 4C8 8 14 6 12 2c12 9 9 20 0 20Z');
icon('success check done', 'green', 'M4 12l5 5L20 6');
icon('question help faq', 'orange', circle + ' M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3M12 17h.01');
icon('warning caution attention', 'orange', 'M12 3L1.5 21h21Z M12 10v4M12 17h.01');
icon('failure fail missing', 'red', 'M5 5l14 14M19 5L5 19');
icon('danger error', 'red', 'M14 2L3 14h8l-1 8 11-13h-8Z');
icon('bug', 'red', 'M6 12a6 6 0 0 1 12 0v3a6 6 0 0 1-12 0Z M9 6L7 3M15 6l2-3M6 10L3 7M18 10l3-3M6 14H2M18 14h4M7 18l-4 3M17 18l4 3M12 15v6');
icon('example', 'purple', 'M3 6h.1M3 12h.1M3 18h.1M8 6h13M8 12h13M8 18h13');
icon('quote cite', 'gray', 'M3 5h7v8q0 5-6 6l3-6H3Z M14 5h7v8q0 5-6 6l3-6h-4Z');

/** Publish both Obsidian's rendered blocks and marked markdown-it quotes. */
export function renderSiteCallouts(view: HTMLElement): void {
  const doc = view.ownerDocument;
  for (const source of view.querySelectorAll<HTMLElement>('div.callout[data-callout], blockquote[data-callout]')) {
    const quote = source.matches('blockquote');
    const label = source.querySelector(quote ? ':scope > p:first-child' : ':scope > .callout-title > .callout-title-inner');
    if (!label) continue;
    const type = source.dataset.callout!.toLowerCase();
    const fold = source.dataset.calloutFold;
    const kind = kinds.get(type) ?? kinds.get('note')!;
    const content = doc.createElement('div');
    content.className = 'callout-content';
    if (quote) {
      label.remove();
      content.append(...source.childNodes);
    } else {
      const body = source.querySelector(':scope > .callout-content');
      if (body) content.append(...body.childNodes);
    }
    const hasBody = content.childElementCount > 0 || !!content.textContent.trim();
    const collapsible = hasBody && (fold === '+' || fold === '-');
    const box = doc.createElement(collapsible ? 'details' : 'div');
    box.className = 'callout';
    box.dataset.callout = type;
    box.dataset.calloutColor = kind.color;
    box.dataset.calloutMetadata = source.dataset.calloutMetadata ?? '';
    box.dataset.calloutFold = fold ?? '';
    if (collapsible && fold === '+') box.setAttribute('open', '');
    const title = doc.createElement(collapsible ? 'summary' : 'div');
    title.className = 'callout-title';
    title.innerHTML = '<svg class="callout-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + kind.path + '"/></svg>';
    const inner = doc.createElement('span');
    inner.className = 'callout-title-inner';
    if (label.hasChildNodes()) inner.append(...label.childNodes);
    else inner.textContent = (type.charAt(0).toUpperCase() + type.slice(1)).replaceAll('-', ' ');
    title.append(inner);
    box.append(title);
    if (hasBody) box.append(content);
    source.replaceWith(box);
  }
}
