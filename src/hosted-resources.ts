import { hdrMime } from '../shared/image-hosting/hdr';
import { requestUrl, TFile, type App } from 'obsidian';
import { assetId, imageMime, placeholder, type AssetInput, type HostingApi, type PublicationImage } from '../shared/image-hosting/model';
import { isPrivatePath, hasPrivateReference } from './private/policy';
import { inlineCardImages } from './link-cards/network';

function hosting(app: App): HostingApi | undefined {
  const plugin = (app as App & { plugins?: { plugins?: Record<string, { hostingApi?: HostingApi }> } }).plugins?.plugins?.['notes-images'];
  return plugin?.hostingApi;
}

export function imageHostingApi(app: App): HostingApi {
  const api = hosting(app);
  if (api?.version !== 1) throw new Error('请启用并更新“写作工坊 · 图片”，以准备发布所需的图床图片。');
  return api;
}

async function png(bytes: Uint8Array, mime: string, doc: Document): Promise<Uint8Array> {
  if (mime === 'image/svg+xml') {
    const svg = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml');
    if (svg.querySelector('parsererror, script, foreignObject') || /(?:href\s*=\s*["'](?!#)|url\(\s*["']?(?!#))/i.test(new TextDecoder().decode(bytes))) {
      throw new Error('SVG 包含外部依赖或脚本，请先转换为独立图片。');
    }
  }
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes).buffer], { type: mime }));
  const img = doc.createElement('img'); img.src = url;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([img.decode(), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('发布图片转换超时。')), 10_000); })]);
    if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 40_000_000) throw new Error('图片尺寸过大或无法解码，请先转换图片。');
    const canvas = doc.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法生成发布图片。');
    context.drawImage(img, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('无法转换图片。')), 'image/png'));
    return new Uint8Array(await blob.arrayBuffer());
  } finally { clearTimeout(timer); URL.revokeObjectURL(url); }
}

/** Collect first, upload only once every authorized article has rendered successfully. */
export class HostedResources {
  readonly inputs: AssetInput[] = [];
  private variants = new Map<string, Promise<PublicationImage>>();
  private pending = new Map<string, Promise<string>>();
  constructor(private app: App) {}

  async collect(root: HTMLElement, owner: string, resolve: (url: string, source: string) => TFile | null): Promise<void> {
    await inlineCardImages(root);
    const resource = async (url: string, source: string): Promise<string> => {
      if (!url || url.startsWith('#') || url.startsWith('https://nw-images.invalid/')) return url;
      const key = JSON.stringify([owner, source, url]);
      if (!this.pending.has(key)) this.pending.set(key, (async () => {
        let bytes: Uint8Array, mime = '', name = '文稿图片', sourcePath: string | undefined;
        if (hasPrivateReference(url)) throw new Error('图片引用了私密文件，已停止发布。');
        if (url.startsWith('data:')) {
          const match = /^data:(image\/[\w.+-]+)(;base64)?,([\s\S]*)$/i.exec(url);
          if (!match) throw new Error('当前图床仅支持图片附件，不能发布内嵌音视频或其他文件。');
          mime = match[1]; bytes = match[2] ? Uint8Array.from(Buffer.from(match[3], 'base64')) : new TextEncoder().encode(decodeURIComponent(match[3]));
        } else if (url.startsWith('blob:')) {
          const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
          const blob = await response.blob();
          mime = blob.type; bytes = new Uint8Array(await blob.arrayBuffer());
        } else if (/^https?:\/\//i.test(url)) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const response = await Promise.race([requestUrl({ url, throw: false }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('读取远程图片超时。')), 15_000); })]).finally(() => clearTimeout(timer));
          if (response.status !== 200) throw new Error('远程图片读取失败，请先保存到本地附件目录。');
          mime = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'content-type')?.[1].split(';')[0] ?? '';
          if (!mime.startsWith('image/')) throw new Error('远程地址未返回图片，请检查图片链接。');
          bytes = new Uint8Array(response.arrayBuffer);
          name = '远程图片';
        } else {
          const file = resolve(url, source);
          if (!file) throw new Error(`找不到发布附件：${url}`);
          if (isPrivatePath(file.path)) throw new Error('图片引用了私密文件，已停止发布。');
          sourcePath = file.path; name = file.name;
          bytes = new Uint8Array(await this.app.vault.readBinary(file));
          mime = ({ svg: 'image/svg+xml', avif: 'image/avif', ico: 'image/x-icon' } as Record<string, string>)[file.extension.toLowerCase()] ?? imageMime(bytes) ?? '';
        }
        let variantKey: string | undefined;
        const api = hosting(this.app);
        if (api?.convert) {
          const key = JSON.stringify([assetId(bytes), name, mime]);
          if (!this.variants.has(key)) this.variants.set(key, api.convert({ bytes, name, mime }));
          const result = await this.variants.get(key)!;
          if (result.bytes !== bytes) {
            const output = imageMime(result.bytes);
            if (output) {
              mime = output;
              name = name.replace(/\.[^.]+$/, '') + '.' + (mime === 'image/jpeg' ? 'jpg' : mime.slice(6));
            }
          }
          bytes = result.bytes;
          variantKey = result.variantKey;
        }

        const detected = imageMime(bytes);
        if (!detected && hdrMime(bytes) && imageHostingApi(this.app).preserveHDR) {
          throw new Error(`${name} 的 HDR 原格式无法直接发布，请先导出带增益图的 JPEG。`);
        }
        if (!detected || (detected === 'image/avif' && !imageHostingApi(this.app).preserveHDR)) {
          if (!mime.startsWith('image/')) throw new Error(`${name} 不是图片；当前两个图床不支持此附件，请使用已有远程下载链接。`);
          variantKey = undefined;
          bytes = await png(bytes, mime, root.ownerDocument); name = name.replace(/\.[^.]+$/, '') + '.png';
        }
        if (bytes.byteLength > 64 * 1024 * 1024) throw new Error(`${name} 的发布副本超过 64 MiB，请调整转换预设。`);
        mime = imageMime(bytes)!;
        this.inputs.push({ bytes, name, mime, sourcePath, owner, variantKey });
        return placeholder(assetId(bytes));
      })());
      return this.pending.get(key)!;
    };

    const visit = async (tree: HTMLElement, source: string): Promise<void> => {
      for (const canvas of tree.querySelectorAll('canvas')) {
        const image = tree.ownerDocument.createElement('img');
        image.src = canvas.toDataURL('image/png'); image.width = canvas.width; image.height = canvas.height;
        canvas.replaceWith(image);
      }
      for (const element of tree.querySelectorAll<HTMLElement>('img, image, audio, video, source')) {
        const note = element.closest<HTMLElement>('.markdown-embed[src]')?.getAttribute('src');
        const context = note ? resolve(note, source)?.path ?? source : source;
        for (const attribute of ['src', 'href', 'xlink:href', 'poster']) {
          const value = element.getAttribute(attribute);
          if (!value) continue;
          element.setAttribute(attribute, await resource(value, context));
        }
        if (element.hasAttribute('srcset') && !element.hasAttribute('src')) throw new Error('图片只提供了 srcset，请补充普通图片地址后再发布。');
        element.removeAttribute('srcset');
      }
      for (const anchor of tree.querySelectorAll<HTMLAnchorElement>('a[href], a[data-href]')) {
        const href = anchor.getAttribute('data-href') ?? anchor.getAttribute('href') ?? '';
        if (!href || href.startsWith('#') || /^(https?:|mailto:|tel:)/i.test(href)) continue;
        const file = resolve(href, source);
        if (file && file.extension !== 'md') {
          anchor.setAttribute('href', await resource(href, source));
          anchor.removeAttribute('data-href'); anchor.classList.remove('internal-link');
        }
      }
      const css = async (value: string): Promise<string> => {
        for (const match of [...value.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g)]) {
          if (!match[2] || match[2].startsWith('#')) continue;
          const url = await resource(match[2], source);
          value = value.replace(match[0], `url("${url}")`);
        }
        return value;
      };
      for (const element of tree.querySelectorAll<HTMLElement>('[style]')) element.setAttribute('style', await css(element.getAttribute('style')!));
      for (const style of tree.querySelectorAll('style')) style.textContent = await css(style.textContent ?? '');
      for (const page of tree.querySelectorAll<HTMLElement>('[data-nw-page-source]')) {
        const fragment = tree.ownerDocument.createElement('div'); fragment.innerHTML = page.getAttribute('data-nw-page-source')!;
        await visit(fragment, source);
        if (/data:image\//i.test(fragment.innerHTML)) throw new Error('可视化脚本内还有内嵌图片，请将图片放在 img 标签或样式中。');
        page.setAttribute('data-nw-page-source', fragment.innerHTML);
      }
    };
    await visit(root, owner);
  }
}

/** Replace placeholders through the DOM so nested page HTML and query strings remain escaped. */
export function replaceHostedUrls(html: string, urls: Record<string, string>): string {
  const full = /^<!doctype/i.test(html);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const replace = (value: string) => value.replace(/https:\/\/nw-images\.invalid\/([a-f0-9]{64})/g, (original, id) => urls[id] ?? original);
  for (const element of doc.querySelectorAll('*')) {
    for (const attribute of Array.from(element.attributes)) {
      element.setAttribute(attribute.name, attribute.name === 'data-nw-page-source' ? replaceHostedUrls(attribute.value, urls) : replace(attribute.value));
    }
    if (element.tagName === 'STYLE') element.textContent = replace(element.textContent ?? '');
  }
  return full ? '<!doctype html>\n' + doc.documentElement.outerHTML : doc.body.innerHTML;
}
