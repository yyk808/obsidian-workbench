import { visualBlocks, visualLabel, type VisualBlock } from './source';

export function applyVisualCaption(element: HTMLElement, block: VisualBlock): void {
  const label = visualLabel(block);
  element.dataset.nwVisualLine = String(block.line);
  if (block.meta.id && !block.duplicate) element.id = block.meta.id;
  else if (/^(fig|tbl)-/.test(element.id)) element.removeAttribute('id');
  let caption: HTMLElement;
  let tableCaption: HTMLTableCaptionElement | undefined;
  if (block.kind === 'table') {
    const table = element as HTMLTableElement;
    tableCaption = table.caption ?? table.createCaption();
    tableCaption.className = 'nw-visual-caption nw-table-caption-source';
    // Keep the semantic caption for print, and display its counterpart outside
    // the horizontal scrollport. Native cell editing stays inside its widget.
    const scrollport = table.parentElement!;
    let frame = scrollport.parentElement!;
    if (!frame.matches('.cm-table-widget,.nw-table-frame')) {
      frame = table.ownerDocument.createElement('div');
      scrollport.replaceWith(frame); frame.append(scrollport);
    }
    frame.classList.add('nw-table-frame');
    const next = scrollport.nextElementSibling;
    caption = next?.matches('.nw-table-caption') ? next as HTMLElement : table.ownerDocument.createElement('div');
    if (!caption.parentElement) scrollport.after(caption);
    caption.className = 'nw-visual-caption nw-table-caption';
    if (!caption.id) caption.id = 'nw-caption-' + crypto.randomUUID();
    table.setAttribute('aria-labelledby', caption.id);
  } else {
    const container = element.closest<HTMLElement>('.image-embed') ?? element.parentElement!;
    container.classList.add('nw-numbered-image');
    caption = container.querySelector<HTMLElement>(':scope > .nw-visual-caption') ?? container.appendChild(element.ownerDocument.createElement('span'));
  }
  if (!tableCaption) caption.className = 'nw-visual-caption';
  const text = label + (block.meta.caption ? `　${block.meta.caption}` : '') + (block.duplicate ? '（引用标识重复）' : '');
  if (caption.textContent !== text) caption.textContent = text;
  if (tableCaption && tableCaption.textContent !== text) tableCaption.textContent = text;
  caption.dataset.nwVisualLine = String(block.line);
}

export function applyVisualReferences(root: HTMLElement, blocks: VisualBlock[]): void {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href],a[data-href]')) {
    const href = link.getAttribute('data-href') ?? link.getAttribute('href') ?? '';
    if (!/^#(?:fig|tbl)-[\w-]+$/.test(href)) continue;
    const matches = blocks.filter(b => b.meta.id === href.slice(1));
    const block = matches.length === 1 ? matches[0] : undefined;
    link.classList.add('nw-visual-reference');
    link.classList.toggle('nw-reference-missing', !block);
    link.title = block ? (block.meta.caption || `跳转到${visualLabel(block)}`) : matches.length ? '图表引用标识重复，请重新选择图表' : '找不到引用的图表';
    if (block) {
      if (link.textContent !== visualLabel(block)) link.textContent = visualLabel(block);
      link.dataset.nwVisualLine = String(block.line);
    } else delete link.dataset.nwVisualLine;
  }
}

/** Locate each standalone image without relying on image URL uniqueness. */
export function prepareFigureExport(source: string): { source: string; finish(root: HTMLElement): void } {
  const blocks = visualBlocks(source), figures = blocks.filter(b => b.kind === 'figure');
  const lines = source.split('\n'), prefix = 'nw-figure-' + crypto.randomUUID();
  for (let i = figures.length - 1; i >= 0; i--) lines.splice(figures[i].line, 0, `<div data-nw-figure-marker="${prefix}-${i}"></div>`, '');
  return {
    source: lines.join('\n'),
    finish(root) {
      figures.forEach((block, i) => {
        const marker = root.querySelector(`[data-nw-figure-marker="${prefix}-${i}"]`);
        let next = marker?.nextElementSibling;
        // Obsidian may keep a marker inside the preceding list item even when
        // the following standalone image renders outside that list.
        for (let parent = marker?.parentElement; !next && parent && parent !== root; parent = parent.parentElement) {
          next = parent.nextElementSibling;
        }
        const img = next?.matches('img') ? next as HTMLImageElement : next?.querySelector<HTMLImageElement>('img');
        if (!marker || !img) throw new Error(`无法定位${visualLabel(block)}（${lines[block.line]?.trim() ?? '图片'}），请检查图片语法。`);
        applyVisualCaption(img, block); marker.remove();
      });
      applyVisualReferences(root, blocks);
    }
  };
}
