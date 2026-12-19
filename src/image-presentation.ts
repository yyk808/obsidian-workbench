import type { App } from 'obsidian';

export interface ImageLayout {
  position: 'left' | 'center' | 'right' | 'none';
  width?: string;
  height?: string;
  wrap: boolean;
}

export interface CaptionSettings {
  enabled: boolean;
  skipExtensions: string;
  fontSize: string;
  color: string;
  background: string;
  opacity: string;
  marginTop: string;
  padding: string;
  borderRadius: string;
  fontStyle: string;
  fontWeight: string;
  textTransform: string;
  letterSpacing: string;
  border: string;
  textAlign: string;
}

export interface ImagePresentationApi {
  version: 1;
  getImageLayout(notePath: string, imageSrc: string): ImageLayout | null;
  getCaptionSettings(): CaptionSettings | null;
}

export function imagePresentationApi(app: App): ImagePresentationApi | null {
  const plugin = (app as App & { plugins?: { plugins?: Record<string, { suiteApi?: ImagePresentationApi }> } })
    .plugins?.plugins?.['notes-images'];
  return plugin?.suiteApi?.version === 1 ? plugin.suiteApi : null;
}

const safeLength = (value: string | undefined): string | null => {
  if (!value) return null;
  const text = value.trim();
  return /^(?:\d+(?:\.\d+)?(?:px|%|em|rem|vw|vh)?|auto)$/i.test(text) ? text : null;
};

const safeCssValue = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length < 120 && /^[#\w\s().,%+\-]+$/.test(text) && !/url\s*\(|expression\s*\(/i.test(text)
    ? text : null;
};

const captionVars: Record<Exclude<keyof CaptionSettings, 'enabled' | 'skipExtensions'>, string> = {
  fontSize: '--image-converter-caption-font-size', color: '--image-converter-caption-color',
  background: '--image-converter-caption-bg', opacity: '--image-converter-caption-opacity',
  marginTop: '--image-converter-caption-margin-top', padding: '--image-converter-caption-padding',
  borderRadius: '--image-converter-caption-border-radius', fontStyle: '--image-converter-caption-font-style',
  fontWeight: '--image-converter-caption-font-weight', textTransform: '--image-converter-caption-text-transform',
  letterSpacing: '--image-converter-caption-letter-spacing', border: '--image-converter-caption-border',
  textAlign: '--image-converter-caption-text-align',
};

export function publicCaptions(value?: Partial<CaptionSettings> | null): CaptionSettings | null {
  if (value?.enabled !== true) return null;
  const skipExtensions = typeof value.skipExtensions === 'string'
    ? value.skipExtensions.split(',').map(ext => ext.trim()).filter(ext => /^[a-z0-9]{1,12}$/i.test(ext)).join(',')
    : '';
  const style = Object.fromEntries(Object.keys(captionVars).map(key =>
    [key, safeCssValue(value[key as keyof CaptionSettings]) ?? '']));
  return { enabled: true, skipExtensions, ...style } as CaptionSettings;
}

export function imagePresentationStyle(settings: CaptionSettings | null): string {
  if (!settings?.enabled) return '';
  const variables = Object.entries(captionVars).flatMap(([key, name]) => {
    const value = safeCssValue(settings[key as keyof typeof captionVars]);
    return value ? [`${name}:${value};`] : [];
  });
  const align = settings.textAlign === 'left' ? 'flex-start' : settings.textAlign === 'right' ? 'flex-end' : 'center';
  return `--image-converter-caption-align-items:${align};${variables.join('')}`;
}

export function applyImagePresentation(root: HTMLElement, notePath: string, api: ImagePresentationApi | null): CaptionSettings | null {
  const captions = api?.getCaptionSettings() ?? null;
  if (!api) return null;
  for (const img of root.querySelectorAll<HTMLImageElement>('img[src]')) {
    if (img.closest('.nw-link-card')) continue;
    const src = img.getAttribute('src') ?? '';
    const embed = img.closest<HTMLElement>('.image-embed');
    const layout = api.getImageLayout(notePath, src);
    if (layout && ['left', 'center', 'right', 'none'].includes(layout.position)) {
      img.classList.add(`nw-image-position-${layout.position}`);
      embed?.classList.add(`nw-image-position-${layout.position}`);
      if (layout.position !== 'none') {
        img.classList.add(layout.wrap ? 'nw-image-wrap' : 'nw-image-no-wrap');
        embed?.classList.add(layout.wrap ? 'nw-image-wrap' : 'nw-image-no-wrap');
        const width = safeLength(layout.width);
        const height = safeLength(layout.height);
        if (width) img.style.width = width;
        if (height) img.style.height = height;
      }
    }
    if (!captions?.enabled || !embed) continue;
    const originalSrc = embed.getAttribute('src') ?? src;
    let alt = img.getAttribute('alt') ?? '';
    if (embed.closest('table, .table-cell-wrapper, .cm-table-widget') && alt.endsWith('\\')) {
      alt = alt.slice(0, -1);
      img.setAttribute('alt', alt);
    }
    const extension = originalSrc.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
    const skipped = captions.skipExtensions.split(',').map(value => value.trim().toLowerCase());
    if (!alt.trim() || skipped.includes(extension) || alt.trim().toLowerCase() === originalSrc.trim().toLowerCase()) {
      embed.removeAttribute('alt');
    } else {
      embed.setAttribute('alt', alt);
      const width = safeLength(img.style.width) ?? safeLength(img.getAttribute('width') ?? undefined);
      if (width) embed.style.setProperty('--img-width', /^\d+(?:\.\d+)?$/.test(width) ? `${width}px` : width);
    }
  }
  return captions;
}
