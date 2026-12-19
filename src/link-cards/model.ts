export interface LinkCard { url: string; title?: string; description?: string; image?: string; icon?: string }
export interface LinkTarget { from: number; to: number; line: number; endLine: number; card: LinkCard; original?: string; isCard: boolean }

export function webUrl(value: unknown, base?: string): string | undefined {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020]/.test(value.trim())) return;
  try {
    const url = base ? new URL(value.trim(), base) : new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
    return url.href;
  } catch { return; }
}

const cleanText = (value: unknown, max: number): string | undefined => typeof value === 'string'
  ? value.replace(/\s+/g, ' ').trim().slice(0, max) || undefined : undefined;

export function cardData(value: unknown): LinkCard {
  const data = typeof value === 'string' ? { url: value } : value as Partial<LinkCard> | null;
  const url = webUrl(data?.url);
  if (!url) throw new Error('请填写完整的 http 或 https 网页地址。');
  return { url, title: cleanText(data?.title, 300), description: cleanText(data?.description, 1000), image: webUrl(data?.image, url), icon: webUrl(data?.icon, url) };
}

export function readCard(source: string): LinkCard {
  return cardData(webUrl(source.trim()) ? source.trim() : JSON.parse(source));
}

export function cardSource(card: LinkCard): string {
  // Escaping backticks prevents page metadata from closing our Markdown fence.
  return '```link-card\n' + JSON.stringify(cardData(card), null, 2).replace(/`/g, '\\u0060') + '\n```';
}

/** Only convert actual top-level links; leave code, properties, tables and embeds alone. */
export function linkTargets(source: string, allContexts = false): LinkTarget[] {
  const lines = source.split('\n'), result: LinkTarget[] = [];
  let offset = 0, fence = '', cardStart = -1, cardOffset = 0, yaml = lines[0]?.trim() === '---', comment = false;
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line], start = offset;
    offset += text.length + 1;
    if (yaml) { if (line && /^(?:---|\.\.\.)\s*$/.test(text)) yaml = false; continue; }
    if (comment) { if (text.includes('-->')) comment = false; continue; }
    if (!fence && text.trimStart().startsWith('<!--')) { comment = !text.includes('-->'); continue; }
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        if (cardStart >= 0) {
          try { result.push({ from: cardOffset, to: start + text.length, line: cardStart, endLine: line, card: readCard(lines.slice(cardStart + 1, line).join('\n')), isCard: true }); } catch { /* Invalid blocks remain editable as source. */ }
        }
        fence = ''; cardStart = -1;
      }
      continue;
    }
    if (marker) { fence = marker[1]; if (marker[2].trim() === 'link-card') { cardStart = line; cardOffset = start; } continue; }
    if (!allContexts && (/^(?: {4}|\t|\s*>|\s*(?:[-+*]|\d+[.)])\s|\s*\|| {0,3}\[[^\]]+\]:)/.test(text) || /(^|[^\\])\|/.test(text))) continue;
    // Mask inline code, HTML comments and images without changing offsets.
    const masked = text.replace(/(`+)[\s\S]*?\1|<!--[\s\S]*?-->|<\/?[a-z][^>]*>|!\[[^\]]*\]\([^\n]*?\)/gi, match => /^<https?:\/\//i.test(match) ? match : ' '.repeat(match.length));
    const pattern = /\[([^\]\n]*)\]\(\s*(?:<(https?:\/\/[^>\n]+)>|(https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*))(?:\s+["'][^\n]*?["'])?\s*\)|<(https?:\/\/[^>\n]+)>|https?:\/\/[^\s<>`"\[\]]+/gi;
    for (const match of masked.matchAll(pattern)) {
      if (match.index && /[\\!\w]/.test(masked[match.index - 1])) continue;
      let raw = match[2] || match[3] || match[4] || match[0];
      let length = match[0].length;
      if (!match[2] && !match[3] && !match[4]) {
        raw = raw.replace(/[.,;:!?。，；：！？]+$/, '');
        while (raw.endsWith(')') && (raw.match(/\)/g)?.length ?? 0) > (raw.match(/\(/g)?.length ?? 0)) raw = raw.slice(0, -1);
        length = raw.length;
      }
      const url = webUrl(raw.replace(/&amp;/g, '&'));
      if (!url) continue;
      result.push({ from: start + match.index, to: start + match.index + length, line, endLine: line,
        card: { url, title: match[1] || undefined }, original: text.slice(match.index, match.index + length), isCard: false });
    }
  }
  return result;
}

export function blockReplacement(source: string, target: LinkTarget, card: LinkCard): string {
  const before = source.slice(0, target.from), after = source.slice(target.to);
  const leading = before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : '';
  const trailing = after && !after.startsWith('\n\n') ? after.startsWith('\n') ? '\n' : '\n\n' : '';
  return leading + cardSource(card) + trailing;
}

/** Parse inert HTML. Never mount remote markup or trust scripts from a web page. */
export function pageCard(doc: Document, url: string): LinkCard {
  const metadata = new Map<string, string>();
  doc.querySelectorAll('meta[content]').forEach(meta => {
    const key = (meta.getAttribute('property') || meta.getAttribute('name') || '').toLowerCase();
    const content = meta.getAttribute('content')?.trim();
    if (content && !metadata.has(key)) metadata.set(key, content);
  });
  const base = webUrl(doc.querySelector('base[href]')?.getAttribute('href'), url) || url;
  const icons = [...doc.querySelectorAll<HTMLLinkElement>('link[rel][href]')].flatMap(link => {
    const rel = (link.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    const icon = webUrl(link.getAttribute('href'), base);
    if (!icon || (!rel.includes('icon') && !rel.includes('apple-touch-icon') && !rel.includes('apple-touch-icon-precomposed'))) return [];
    const sizes = link.getAttribute('sizes') || '';
    const score = (rel.includes('icon') ? 100 : 0) + (/any|(?:32|48|64)x/i.test(sizes) ? 10 : 0);
    return [{ icon, score }];
  }).sort((a, b) => b.score - a.score);
  return cardData({ url, title: metadata.get('og:title') || metadata.get('twitter:title') || doc.title,
    description: metadata.get('og:description') || metadata.get('twitter:description') || metadata.get('description'),
    icon: icons[0]?.icon || new URL('/favicon.ico', url).href,
    image: webUrl(metadata.get('og:image:secure_url') || metadata.get('og:image') || metadata.get('twitter:image') || metadata.get('twitter:image:src'), base) });
}

/** The fixed-size badge stays in place when a site has no readable favicon. */
export function setCardIcon(link: HTMLAnchorElement, icon?: string): void {
  const badge = link.querySelector<HTMLElement>('.nw-link-card-icon');
  if (!badge) return;
  const previous = badge.querySelector('img');
  if (previous) { previous.onload = null; previous.onerror = null; previous.remove(); }
  badge.classList.remove('has-icon');
  const candidates = [...new Set([webUrl(icon, link.href), new URL('/favicon.ico', link.href).href].filter((url): url is string => Boolean(url)))];
  const image = link.ownerDocument.createElement('img'); image.className = 'nw-link-card-favicon';
  image.alt = ''; image.width = 18; image.height = 18; image.referrerPolicy = 'no-referrer';
  let at = 0;
  image.onload = () => badge.classList.add('has-icon');
  image.onerror = () => {
    badge.classList.remove('has-icon');
    if (++at < candidates.length) image.src = candidates[at];
    else image.remove();
  };
  badge.append(image); image.src = candidates[at];
}

export function renderCard(root: HTMLElement, value: LinkCard): HTMLAnchorElement {
  const card = cardData(value), doc = root.ownerDocument, url = new URL(card.url);
  const link = doc.createElement('a');
  link.className = 'nw-link-card external-link'; link.href = card.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
  const body = link.appendChild(doc.createElement('span')); body.className = 'nw-link-card-body';
  const site = body.appendChild(doc.createElement('span')); site.className = 'nw-link-card-site';
  const badge = site.appendChild(doc.createElement('span')); badge.className = 'nw-link-card-icon'; badge.setAttribute('aria-hidden', 'true');
  const fallback = badge.appendChild(doc.createElement('span')); fallback.className = 'nw-link-card-icon-fallback'; fallback.textContent = url.hostname.replace(/^www\./, '').charAt(0).toUpperCase();
  const domain = site.appendChild(doc.createElement('span')); domain.className = 'nw-link-card-domain'; domain.textContent = url.hostname.replace(/^www\./, '');
  setCardIcon(link, card.icon);
  const title = body.appendChild(doc.createElement('span')); title.className = 'nw-link-card-title'; title.textContent = card.title || domain.textContent;
  if (card.description) { const description = body.appendChild(doc.createElement('span')); description.className = 'nw-link-card-description'; description.textContent = card.description; }
  const address = body.appendChild(doc.createElement('span')); address.className = 'nw-link-card-url'; address.textContent = card.url;
  if (card.image) {
    const image = link.appendChild(doc.createElement('img')); image.className = 'nw-link-card-image'; image.alt = ''; image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), { once: true }); image.src = card.image;
  }
  const arrow = link.appendChild(doc.createElement('span')); arrow.className = 'nw-link-card-arrow'; arrow.textContent = '↗'; arrow.setAttribute('aria-hidden', 'true');
  root.replaceChildren(link);
  return link;
}
