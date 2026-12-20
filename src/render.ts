import { protectArticle, type Protection } from './protections';
import { variableStyle } from './publication-meta';
/**
 * Full-document rendering and stylesheet collection adapted from
 * Better Export PDF 2.0.3 (src/render.ts), Copyright (c) 2023 l1xnan, MIT.
 * Uses the public renderer and a managed Component instead of private postProcess hooks.
 */
import { App, Component, MarkdownRenderer, requestUrl, TFile } from 'obsidian';
import documentCss from './document.css';
import widgetsCss from './widgets.css';
import { documentBootScript, pageShellPolicy } from './pages';
import { documentTitle, escapeHtml, headingId, sanitizeDocument, stripFrontmatter } from './domain';
import { renderSiteCallouts } from './callouts';
import { tagTypography } from './typography';
import { prepareTableExport } from './tables/display';
import { prepareFigureExport } from './figures/display';
import type { WorkbenchSettings } from './settings';
import { assertPublicDocument, isPrivatePath, hasPrivateReference } from './private/policy';
import { applyImagePresentation, imagePresentationApi, imagePresentationStyle } from './image-presentation';
import { noteBanner } from './note-banner';
import { bannerLink, insertBanner, removeLiveBanners, type BannerData } from './banner';
import { inlineCardImages } from './link-cards/network';
import type { HostedResources } from './hosted-resources';
import { ArchivePublication } from './archives/publish';
import { ARCHIVE_CSS } from './archives/viewer';

export interface Snapshot {
  title: string;
  html: string;
  articleHtml: string;
  articleStyle: string;
  imageCaptions: boolean;
  warnings: string[];
  sourcePath: string;
}
export interface RenderOptions {
  body?: { source: string; html?: string; capture?: (view: HTMLElement) => void };
  archives?: ArchivePublication;
  hostedResources?: HostedResources;
  published?: Map<string, string>;
  publication?: { date: string; category?: string; slug: string; protect: Protection[] };
  navigation?: string;
  siteStylesheet?: string;
  articleStylesheet?: string;
  siteFooter?: string;
  siteChannel?: 'essay' | 'tech' | 'other';
}

const mimeTypes: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', pdf: 'application/pdf',
  mp3: 'audio/mpeg', mp4: 'video/mp4', wav: 'audio/wav', webm: 'video/webm',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf'
};
const dataUrl = (bytes: ArrayBuffer, mime: string) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;

export function getAllStyles(warnings: string[]): string {
  const css: string[] = [];
  const portableRule = (rule: CSSRule): string => {
    // Vault-specific file tree decorations can contain private note paths.
    // They do not participate in document rendering and must not be published.
    if ('selectorText' in rule && /\.nav-(?:file|folder)|\[data-path[\s=]|\.claudian-/i.test((rule as CSSStyleRule).selectorText)) return '';
    if ('cssRules' in rule && !('selectorText' in rule) && !rule.cssText.startsWith('@keyframes')) {
      const inner = Array.from((rule as CSSGroupingRule).cssRules, portableRule).filter(Boolean).join('\n');
      return inner ? rule.cssText.slice(0, rule.cssText.indexOf('{') + 1) + inner + '}' : '';
    }
    return rule.cssText;
  };
  for (const sheet of Array.from(document.styleSheets)) {
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner?.id?.startsWith('svelte-')) continue;
    try { css.push(Array.from(sheet.cssRules, portableRule).filter(Boolean).join('\n')); }
    catch { warnings.push('有一个跨域样式表无法打包，请核对预览。'); }
  }
  return css.join('\n');
}

async function settle(root: HTMLElement, timeout = 10000): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let quiet: ReturnType<typeof setTimeout>;
    const finish = (error?: Error) => {
      clearTimeout(quiet); clearTimeout(deadline); observer.disconnect();
      error ? reject(error) : resolve();
    };
    const observer = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(() => finish(), 350); });
    const deadline = setTimeout(() => finish(new Error('文稿中的动态内容未能稳定渲染，请关闭动态内容后重试。')), timeout);
    observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    quiet = setTimeout(() => finish(), 350);
  });
  await document.fonts.ready;
}

export class DocumentRenderer {
  constructor(private app: App, private settings: WorkbenchSettings) {}

  private resolveFile(url: string, sourcePath: string): TFile | null {
    let decoded: string;
    try { decoded = decodeURIComponent(url.split('?')[0]); } catch { decoded = url; }
    if (/^(?:app|file):/i.test(decoded)) {
      return this.app.vault.getFiles().find(f => decoded.endsWith('/' + f.path)) ?? null;
    }
    return this.app.metadataCache.getFirstLinkpathDest(decoded.split('#')[0], sourcePath);
  }

  private async bannerImage(banner: BannerData, sourcePath: string): Promise<string> {
    const source = bannerLink(banner.source);
    if (/^https?:\/\//i.test(source)) {
      const url = new URL(source);
      url.hash = '';
      let timeout: ReturnType<typeof setTimeout>;
      const response = await Promise.race([
        requestUrl(url.href),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('下载横幅图片超时。')), 10000); })
      ]).finally(() => clearTimeout(timeout));
      const mime = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1].split(';')[0].trim().toLowerCase()
        || mimeTypes[url.pathname.split('.').pop()?.toLowerCase() ?? ''];
      if (!mime?.startsWith('image/') || response.arrayBuffer.byteLength > 20 * 1024 * 1024) {
        throw new Error('横幅必须是 20 MB 以内的图片。');
      }
      return dataUrl(response.arrayBuffer, mime);
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(source)) throw new Error('横幅只支持图片附件或 HTTP 图片地址。');
    const file = this.resolveFile(source.replace(/^\/+/, ''), sourcePath)
      ?? this.app.vault.getFiles().find(candidate => candidate.path === source.replace(/^\/+/, ''));
    if (!file) throw new Error(`找不到横幅图片：${source}`);
    if (isPrivatePath(file.path)) throw new Error('横幅引用了私密文件，已停止导出或发布。');
    const mime = mimeTypes[file.extension.toLowerCase()];
    if (!mime?.startsWith('image/')) throw new Error(`横幅不是图片：${source}`);
    return dataUrl(await this.app.vault.readBinary(file), mime);
  }

  private async inlineResources(root: HTMLElement, sourcePath: string, warnings: string[]): Promise<void> {
    await inlineCardImages(root);
    for (const canvas of root.querySelectorAll('canvas')) {
      const img = document.createElement('img');
      img.src = canvas.toDataURL(); img.width = canvas.width; img.height = canvas.height;
      canvas.replaceWith(img);
    }
    for (const el of root.querySelectorAll<HTMLElement>('img, audio, video, source, image')) {
      const attribute = el.hasAttribute('src') ? 'src' : el.hasAttribute('href') ? 'href' : 'xlink:href';
      const url = el.getAttribute(attribute);
      if (!url || url.startsWith('data:')) continue;
      if (/^https?:/i.test(url)) {
        warnings.push(`外部资源尚未内嵌：${url}。请先保存到附件目录，才能离线导出或发布。`);
        continue;
      }
      const file = this.resolveFile(url, sourcePath);
      if (!file) throw new Error(`找不到附件：${url}`);
      if (isPrivatePath(file.path)) throw new Error('文稿引用了私密文件，已停止导出或发布。');
      const binary = await this.app.vault.readBinary(file);
      el.setAttribute(attribute, dataUrl(binary, mimeTypes[file.extension.toLowerCase()] ?? 'application/octet-stream'));
      if ([file.path, file.name].includes(el.getAttribute('alt') ?? '')) el.setAttribute('alt', file.basename);
      const wrapper = el.closest('.image-embed');
      if (wrapper && [file.path, file.name].includes(wrapper.getAttribute('alt') ?? '')) wrapper.setAttribute('alt', file.basename);
      el.removeAttribute('srcset');
      el.removeAttribute('loading');
    }
    await Promise.all(Array.from(root.querySelectorAll('img'), async img => {
      if (img.src.startsWith('http')) return;
      await Promise.race([
        img.decode().catch(() => { throw new Error(`图片解码失败：${img.alt || '未命名图片'}`); }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('等待图片加载超时。')), 10000))
      ]);
    }));
  }

  private async inlineCss(css: string, warnings: string[]): Promise<string> {
    const urls = [...new Set(Array.from(css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g), m => m[1]))];
    for (const url of urls) {
      if (url.startsWith('data:') || url.startsWith('#')) continue;
      if (hasPrivateReference(url)) throw new Error('样式引用了私密文件，已停止导出或发布。');
      // Package application fonts locally. Do not fetch third-party URLs during export.
      if (/^https?:/i.test(url)) {
        css = css.split(url).join('data:,');
        continue;
      }
      try {
        const resolved = new URL(url, 'app://obsidian.md/').href;
        const response = await fetch(resolved, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error(String(response.status));
        const ext = url.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
        css = css.split(url).join(dataUrl(await response.arrayBuffer(), mimeTypes[ext] ?? 'application/octet-stream'));
      } catch {
        css = css.split(url).join('data:,');
        warnings.push(`样式资源无法打包：${url}`);
      }
    }
    // No network imports in a portable snapshot.
    return css.replace(/@import\s+[^;]+;/g, '');
  }

  private rewriteLinks(root: HTMLElement, file: TFile, options: RenderOptions): void {
    const ids = new Set<string>();
    const headings = new Map<string, string>();
    for (const heading of root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
      const text = heading.textContent?.trim() ?? '';
      const id = headingId(text, ids);
      heading.id = id;
      if (!headings.has(text)) headings.set(text, id);
    }
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a')) {
      const href = a.getAttribute('data-href') ?? a.getAttribute('href') ?? '';
      if (a.classList.contains('internal-link') || href.startsWith('#')) {
        const index = href.indexOf('#');
        const target = index < 0 ? href : href.slice(0, index);
        const rawFragment = index < 0 ? '' : href.slice(index + 1);
        let fragment: string;
        try { fragment = decodeURIComponent(rawFragment); } catch { fragment = rawFragment; }
        const dest = target ? this.app.metadataCache.getFirstLinkpathDest(target, file.path) : file;
        if (dest?.path === file.path) {
          const anchor = headings.get(fragment) ?? fragment;
          a.setAttribute('href', fragment ? '#' + encodeURIComponent(anchor) : '#');
        } else if (dest && options.published?.has(dest.path)) {
          a.setAttribute('href', `${encodeURIComponent(options.published.get(dest.path)!)}.html${fragment ? '#' + encodeURIComponent(headingId(fragment, new Set())) : ''}`);
        } else {
          const span = document.createElement('span');
          span.className = 'nw-private-link'; span.textContent = a.textContent;
          a.replaceWith(span);
        }
      } else if (href && !/^(https?:|mailto:|tel:|data:)/i.test(href)) {
        a.removeAttribute('href');
      } else if (/^https?:/i.test(href)) {
        a.setAttribute('rel', 'noopener noreferrer');
      }
    }
    root.querySelectorAll('[data-href], [data-path], [src]').forEach(el => {
      el.removeAttribute('data-href'); el.removeAttribute('data-path');
      if (el.classList.contains('internal-embed')) el.removeAttribute('src');
    });
  }

  async render(file: TFile, options: RenderOptions = {}): Promise<Snapshot> {
    if (file.extension !== 'md') throw new Error('只能导出 Markdown 文稿。');
    assertPublicDocument(file.path);
    const warnings: string[] = [];
    const component = new Component();
    component.load();
    const host = document.createElement('div');
    host.className = 'nw-render-host theme-light';
    host.style.cssText = `position:fixed;left:-100000px;top:0;width:${this.settings.documentWidth}px;${variableStyle(this.settings)}`;
    document.body.append(host);
    try {
      const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
      const banner = noteBanner(this.app, file.path, frontmatter);
      const title = documentTitle(frontmatter, file.basename);
      const view = document.createElement('div');
      view.className = 'markdown-preview-view markdown-rendered nw-document';
      // Restored markup stays detached until sanitized and exported.
      if (options.body?.html === undefined) host.append(view);
      if (options.siteStylesheet) view.id = 'main';
      const classes = frontmatter.cssclasses ?? frontmatter.cssclass ?? [];
      for (const cls of (Array.isArray(classes) ? classes : String(classes).split(/\s+/))) {
        if (typeof cls === 'string' && /^[\w-]+$/.test(cls)) view.classList.add(cls);
      }
      const content = stripFrontmatter(options.body?.source ?? await this.app.vault.read(file));
      assertPublicDocument(file.path, content);
      if (options.body?.html !== undefined) {
        const template = document.createElement('template');
        template.innerHTML = options.body.html;
        view.append(template.content);
      } else {
        if (options.publication) {
          const header = view.createEl('header', { cls: 'nw-article-header' });
          header.createEl('h1', { text: title, cls: 'nw-article-title' });
          const metadata = header.createDiv({ cls: 'article-metadata' });
          metadata.createEl('time', { text: options.publication.date.replaceAll('-', '.'), attr: { datetime: options.publication.date } });
          if (options.publication.category) metadata.createEl('span', { text: options.publication.category });
          metadata.createEl('span', { attr: { 'data-reading-time': '' } });
        } else if (!/^\s*#\s+/m.test(content)) view.createEl('h1', { text: title, cls: 'nw-title' });
        const tables = prepareTableExport(content);
        // Each preparation supplies exact markers for its own blocks.
        const figures = prepareFigureExport(tables.source);
        await MarkdownRenderer.render(this.app, figures.source, view, file.path, component);
        await settle(view);
        // A renderer postprocessor may have initialized a widget before this
        // portable snapshot is captured. Reinitialize in the destination page.
        for (const widget of view.querySelectorAll<HTMLElement>('.nw-widget[data-nw-widget]')) {
          delete widget.dataset.nwMounted;
          widget.querySelectorAll<HTMLElement>('[data-nw-panel]').forEach(panel => { panel.hidden = false; });
        }
        // The live Obsidian banner plugin can add its own banner during Markdown
        // rendering. The portable snapshot builds one from frontmatter below.
        removeLiveBanners(view);
        tables.finish(view);
        figures.finish(view);
        const tableError = view.querySelector<HTMLElement>('[data-nw-table-error]');
        if (tableError) throw new Error(tableError.dataset.nwTableError);
        view.querySelectorAll('.nw-managed-table .nw-covered-cell').forEach(cell => cell.remove());
        if (options.siteStylesheet) {
          renderSiteCallouts(view);
        } else {
          // Standalone and print snapshots must include folded content.
          for (const el of view.querySelectorAll<HTMLElement>('.callout')) {
            el.classList.remove('is-collapsed');
            el.querySelector<HTMLElement>('.callout-content')?.style.removeProperty('display');
          }
        }
        for (const child of Array.from(view.children)) {
          const wrapper = document.createElement('div');
          child.replaceWith(wrapper); wrapper.append(child); tagTypography(wrapper);
        }
        if (view.querySelector('.internal-embed:not(.image-embed):not(.media-embed):empty')) {
          throw new Error('存在尚未渲染的嵌入内容，请在阅读模式中确认后重试。');
        }
        options.body?.capture?.(view);
      }
      const captions = applyImagePresentation(view, file.path, imagePresentationApi(this.app));
      if (banner) insertBanner(view, banner, options.hostedResources ? bannerLink(banner.source) : await this.bannerImage(banner, file.path));
      if (options.hostedResources) await options.hostedResources.collect(view, file.path, (url, source) => this.resolveFile(url, source));
      else await this.inlineResources(view, file.path, warnings);
      if (view.querySelector('iframe, object, embed')) warnings.push('嵌入网页或外部应用不能离线导出，请转换为静态内容。');
      this.rewriteLinks(view, file, options);
      await (options.archives ?? new ArchivePublication((this.app as any).plugins?.plugins?.['notes-workbench']?.archives?.store)).collect(view);
      sanitizeDocument(view);
      const protectionStyle = options.publication
        ? await protectArticle(view, options.publication.slug, options.publication.protect) : '';
      // Published articles use one shared, cacheable stylesheet. Standalone
      // HTML and PDF exports still capture the active Obsidian appearance.
      let inlineStyle = '';
      if (!options.articleStylesheet) {
        const css = await this.inlineCss(getAllStyles(warnings) + '\n' + documentCss + '\n' + widgetsCss, warnings);
        inlineStyle = `<style>${(css + ARCHIVE_CSS).replace(/<\/style/gi, '<\\/style')}</style>`;
      }
      // Site pages use a fixed shell. Focus changes and editor UI preferences
      // must not invalidate an otherwise identical publication.
      const classesOut = options.siteStylesheet ? [] : Array.from(document.body.classList).filter(c => c !== 'theme-dark' && c !== 'image-captions-enabled' && !/^is-(?:mobile|tablet)/.test(c));
      for (const cls of ['theme-light', 'notes-workbench', 'nw-export']) if (!classesOut.includes(cls)) classesOut.push(cls);
      if (options.siteStylesheet) classesOut.push('nw-site-article', 'page-inner');
      if (this.settings.centerImages && !classesOut.includes('nw-center-images')) classesOut.push('nw-center-images');
      if (captions?.enabled) classesOut.push('image-captions-enabled');
      const interactive = Boolean(view.querySelector('.nw-widget[data-nw-widget], .nw-archive-link'));
      const widgetScript = interactive ? documentBootScript() : '';
      const csp = pageShellPolicy;
      const siteStyle = [options.siteStylesheet, options.articleStylesheet]
        .filter((value): value is string => Boolean(value))
        .map(value => `<link rel="stylesheet" href="${escapeHtml(value)}">`).join('');
      const siteHead = options.siteStylesheet ? '<meta name="theme-color" content="#faf9f6"><link rel="icon" href="/img/seal.svg" type="image/svg+xml">' : '';
      const articleStyle = variableStyle(this.settings) + imagePresentationStyle(captions);
      const runtimeTag = interactive ? options.siteStylesheet ? '<script src="/writing/widgets.js" defer></script>' : `<script>${widgetScript.replace(/<\/script/gi, '<\\/script')}</script>` : '';
      const channelAttributes = options.siteChannel ? ` data-channel="${options.siteChannel}" data-art="${options.siteChannel === 'essay' ? 'essay' : 'geometry'}"` : '';
      const html = `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>${escapeHtml(title)}</title>${siteHead}${inlineStyle}${siteStyle}${runtimeTag}</head><body class="${escapeHtml(classesOut.join(' '))}" style="${escapeHtml(articleStyle)}"${channelAttributes}>${options.navigation ?? ''}${protectionStyle}${view.outerHTML}${options.siteFooter ?? ''}</body></html>`;
      const articleView = view.cloneNode(true) as HTMLElement;
      articleView.removeAttribute('id');
      return { title, html, articleHtml: protectionStyle + articleView.outerHTML, articleStyle, imageCaptions: Boolean(captions?.enabled), warnings: [...new Set(warnings)], sourcePath: file.path };
    } finally {
      component.unload(); host.remove();
    }
  }
}
