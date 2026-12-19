import { requestUrl } from 'obsidian';
import { pageCard, webUrl, type LinkCard } from './model';

async function request(url: string) {
  if (!webUrl(url)) throw new Error('网页地址无效。');
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    requestUrl({ url, throw: false }),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('读取网页超时。')), 6000); })
  ]).finally(() => clearTimeout(timer));
}

export async function fetchCard(url: string): Promise<LinkCard> {
  const response = await request(url);
  if (response.status < 200 || response.status >= 300) throw new Error('暂时无法读取这个网页。');
  const type = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1] || '';
  if (type && !/text\/html|application\/xhtml\+xml/i.test(type)) throw new Error('这个地址没有可读取的网页预览。');
  if (response.arrayBuffer.byteLength > 5 * 1024 * 1024) throw new Error('网页内容过大，请手动填写卡片信息。');
  return pageCard(new DOMParser().parseFromString(response.text, 'text/html'), url);
}

const iconCache = new Map<string, { expires: number; value: Promise<string> }>();

export function resolveCardIcon(url: string): Promise<string> {
  const page = new URL(url); page.hash = '';
  const key = page.href, cached = iconCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  const fallback = new URL('/favicon.ico', page).href;
  const entry = { expires: Date.now() + 60 * 60 * 1000, value: Promise.resolve(fallback) };
  entry.value = fetchCard(key).then(card => card.icon || fallback).catch(() => {
    entry.expires = Date.now() + 5 * 60 * 1000;
    return fallback;
  });
  if (iconCache.size >= 128) iconCache.delete(iconCache.keys().next().value!);
  iconCache.set(key, entry);
  return entry.value;
}

async function decode(image: HTMLImageElement): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    image.decode(),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('图标解码超时。')), 3000); })
  ]).finally(() => clearTimeout(timer));
}

/** Rasterize favicons (including SVG and ICO) so exports contain only inert pixels. */
async function iconPng(data: string, doc: Document): Promise<string> {
  const image = doc.createElement('img'); image.src = data;
  await decode(image);
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('无效的网站图标。');
  const canvas = doc.createElement('canvas'); canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法处理网站图标。');
  const scale = 64 / Math.max(image.naturalWidth, image.naturalHeight);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  ctx.drawImage(image, (64 - width) / 2, (64 - height) / 2, width, height);
  return canvas.toDataURL('image/png');
}

/** Optional covers and icons must never block an otherwise portable document. */
export async function inlineCardImages(root: HTMLElement): Promise<void> {
  const pending = new Map<string, Promise<string | undefined>>();
  await Promise.all(Array.from(root.querySelectorAll<HTMLImageElement>('.nw-link-card img[src]'), async image => {
    const url = image.getAttribute('src')!;
    if (!webUrl(url)) { image.remove(); return; }
    const isIcon = image.classList.contains('nw-link-card-favicon');
    // Keep browser load/error handlers from initiating another remote request
    // while the portable snapshot is being captured.
    if (isIcon) { image.onload = null; image.onerror = null; }
    const key = (isIcon ? 'icon:' : 'cover:') + url;
    const fallback = isIcon ? new URL('/favicon.ico', image.closest<HTMLAnchorElement>('a')!.href).href : url;
    if (!pending.has(key)) pending.set(key, (async () => {
      for (const candidate of new Set([url, fallback])) {
        try {
          const response = await request(candidate);
          let mime = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1].split(';')[0].trim().toLowerCase();
          if (response.status !== 200 || response.arrayBuffer.byteLength > (isIcon ? 512 * 1024 : 4 * 1024 * 1024)) continue;
          const bytes = new Uint8Array(response.arrayBuffer);
          if (isIcon && bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0) mime = 'image/x-icon';
          const accepted = isIcon ? /^image\/(?:png|jpeg|webp|gif|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/ : /^image\/(?:png|jpeg|webp|gif|avif)$/;
          if (!mime || !accepted.test(mime)) continue;
          const data = `data:${mime};base64,${Buffer.from(response.arrayBuffer).toString('base64')}`;
          return isIcon ? await iconPng(data, root.ownerDocument) : data;
        } catch { /* Try the conventional favicon before falling back to the badge. */ }
      }
    })());
    const data = await pending.get(key);
    if (data) {
      image.src = data;
      try { await decode(image); if (isIcon) image.parentElement?.classList.add('has-icon'); }
      catch { if (isIcon) image.parentElement?.classList.remove('has-icon'); image.remove(); }
    } else { if (isIcon) image.parentElement?.classList.remove('has-icon'); image.remove(); }
  }));
}
