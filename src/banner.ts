/** Shared by the live editor, standalone exports and the blog builder. */
export interface BannerData {
  source: string;
  x: number;
  y: number;
  zoom?: number;
  icon?: string;
}

function position(value: unknown): number {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.trim()) : NaN;
  return Number.isFinite(number) ? Math.min(1, Math.max(0, number)) : 0.5;
}

export function bannerZoom(value: unknown): number {
  const zoom = Number(value);
  return Number.isFinite(zoom) ? Math.max(1, Math.min(4, zoom)) : 1;
}

export function applyBannerCrop(image: HTMLImageElement, crop: { x: number; y: number; zoom?: number }): void {
  const anchor = `${position(crop.x) * 100}% ${position(crop.y) * 100}%`;
  // Matching origins keep the same fraction of the total overflow on each side.
  image.style.objectPosition = anchor;
  image.style.transformOrigin = anchor;
  image.style.transform = bannerZoom(crop.zoom) === 1 ? '' : `scale(${bannerZoom(crop.zoom)})`;
}

export function bannerFromFrontmatter(frontmatter: Record<string, unknown>): BannerData | null {
  if (typeof frontmatter.banner !== 'string' || !frontmatter.banner.trim()) return null;
  const icon = typeof frontmatter.banner_icon === 'string' ? frontmatter.banner_icon.trim() : '';
  return {
    source: frontmatter.banner.trim(),
    x: position(frontmatter.banner_x),
    y: position(frontmatter.banner_y),
    ...(bannerZoom(frontmatter.banner_zoom) > 1 ? { zoom: bannerZoom(frontmatter.banner_zoom) } : {}),
    ...(icon ? { icon } : {})
  };
}

export function bannerLink(source: string): string {
  const embed = source.match(/^!?\[\[([^\]]+)\]\]$/);
  return (embed ? embed[1].split('|')[0] : source).trim();
}

export function removeLiveBanners(view: HTMLElement): void {
  view.querySelectorAll('.obsidian-banner-slot, .obsidian-banner, .obsidian-banner-icon, .obsidian-banner-spacer').forEach(el => el.remove());
  view.classList.remove('obsidian-banner-wrapper', 'has-banner-icon');
}

export function insertBanner(view: HTMLElement, banner: BannerData, imageUrl: string): void {
  const figure = view.ownerDocument.createElement('figure');
  figure.className = 'nw-banner';
  const image = view.ownerDocument.createElement('img');
  image.className = 'nw-banner-image';
  image.src = imageUrl;
  image.alt = '';
  image.decoding = 'async';
  applyBannerCrop(image, banner);
  figure.append(image);
  if (banner.icon) {
    const icon = view.ownerDocument.createElement('span');
    icon.className = 'nw-banner-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = banner.icon;
    figure.append(icon);
  }
  view.prepend(figure);
}
