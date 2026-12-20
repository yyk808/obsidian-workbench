import { protectionTags } from './protections';
import { publicationMeta, publicLayout } from './publication-meta';
import { imagePresentationApi, publicCaptions } from './image-presentation';
import type { WorkbenchSettings } from './settings';
import { FileSystemAdapter, getFrontMatterInfo, parseYaml, type App, type TFile } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { noteBanner } from './note-banner';
import { bannerLink } from './banner';
import { documentTitle, isPublished, slugFor, uniqueSlugs, writingChannel } from './domain';
import { assertPublicDocument, isPrivatePath } from './private/policy';
import { HostedResources, imageHostingApi } from './hosted-resources';
import { checkNotes, marker } from './remote-notes';
import { sameTree } from './publication-files';

// Only the private blog directory receives these Markdown copies. Never stage
// the vault, a rendered page, an image, or arbitrary frontmatter.
export async function exportRemoteSources(app: App, files: TFile[], settings: WorkbenchSettings, progress: (message: string) => void, upload = true) {
  if (!(app.vault.adapter instanceof FileSystemAdapter)) throw new Error('远程构建需要桌面文件系统。');
  const root = await fs.realpath(app.vault.adapter.getBasePath());
  const repo = path.join(root, '.blog');
  if (await fs.realpath(repo) !== repo) throw new Error('远程构建目录不能使用符号链接。');
  await fs.access(path.join(root, '.git'));
  const { output, hosted } = await planSources(app, files, settings, false);
  const destination = path.join(repo, 'notes');
  await fs.mkdir(destination, { recursive: true });
  await checkNotes(destination, true);
  const resolution = hosted.inputs.length ? await imageHostingApi(app).resolve(hosted.inputs, upload, progress) : undefined;
  if (resolution?.pending) throw new Error('仍有图片待上传。');
  const stage = await fs.mkdtemp(path.join(repo, '.notes-sync-'));
  const backup = stage + '-old';
  try {
    await fs.writeFile(path.join(stage, '.managed'), marker);
    for (const [name, value] of output) {
      const source = value.replace(/https:\/\/nw-images\.invalid\/([a-f0-9]{64})/g, (match, id) => resolution?.urls[id] ?? match);
      if (source.includes('nw-images.invalid')) throw new Error('图片链接不完整，已停止同步。');
      await fs.writeFile(path.join(stage, name), source);
    }
    if (!await sameTree(stage, destination)) {
      await checkNotes(destination, true);
      await fs.rename(destination, backup);
      try { await fs.rename(stage, destination); }
      catch (error) { await fs.rename(backup, destination); throw error; }
      await fs.rm(backup, { recursive: true });
    }
  } finally { await fs.rm(stage, { recursive: true, force: true }); }
  return `已整理 ${output.size} 篇授权原稿，上传 ${resolution?.uploaded ?? 0} 张图片，复用 ${resolution?.reused ?? 0} 张。`;
}

// Reuse the export projection without staging files, mutating image records or uploading.
export async function previewSources(app: App, files: TFile[], settings: WorkbenchSettings) {
  const { output, hosted, remoteImages } = await planSources(app, files, settings, true);
  const pending = new Set<string>();
  if (hosted.inputs.length) {
    const api = imageHostingApi(app);
    for (const [name, value] of output) {
      output.set(name, value.replace(/https:\/\/nw-images\.invalid\/([a-f0-9]{64})/g, (url, id) => {
        const existing = api.lookup?.(id);
        if (existing) return existing;
        pending.add(id);
        return url;
      }));
    }
  }
  return { output, pending: pending.size, remoteImages };
}

async function planSources(app: App, files: TFile[], settings: WorkbenchSettings, preview: boolean) {
  let remoteImages = 0;
  const articles = [];
  const layout = publicLayout(settings);
  const captions = publicCaptions(imagePresentationApi(app)?.getCaptionSettings());
  for (const file of files) {
    const raw = await app.vault.read(file);
    assertPublicDocument(file.path, raw);
    const info = getFrontMatterInfo(raw);
    const meta = parseYaml(info.frontmatter);
    if (!file.path.startsWith('10 Source/') || !isPublished(meta)) throw new Error('发布属性已变更，请在索引更新后重试。');
    const slug = slugFor(file.path, meta.slug);
    const channel = writingChannel(meta.channel);
    const protect = protectionTags(meta.protect);
    const { date, category, description } = publicationMeta(meta, file.stat.mtime);
    articles.push({ path: file.path, slug, channel, raw, offset: info.contentStart, file, banner: noteBanner(app, file.path, meta),
      header: { title: documentTitle(meta, file.basename), date,
        publish: true, draft: false, slug, ...(channel === 'other' ? {} : { channel }),
        category, description, layout, captions, ...(protect.length ? { protect } : {}) } });
  }
  uniqueSlugs(articles);
  const visible = new Map(articles.filter(a => a.channel !== 'hidden').map(a => [a.path, a.slug]));
  const hosted = new HostedResources(app);
  const output = new Map<string, string>();
  for (const { file, slug, header, banner, raw, offset } of articles) {
    const meta = app.metadataCache.getFileCache(file);
    if (!meta) throw new Error('文稿索引尚未就绪。');
    const resolve = (url: string, owner: string) => app.metadataCache.getFirstLinkpathDest(url.split('#')[0], owner);
    const image = async (url: string) => {
      // Don't fetch remote images merely to display the confirmation dialog.
      if (preview && /^(?:https?:|blob:)/i.test(url)) {
        remoteImages++;
        return url;
      }
      const root = document.createElement('div');
      const img = document.createElement('img');
      img.setAttribute('src', url);
      root.append(img);
      await hosted.collect(root, file.path, resolve);
      return img.getAttribute('src')!;
    };
    const edits = [];
    for (const link of [...(meta.embeds ?? []), ...(meta.links ?? [])]) {
      const { start, end } = link.position;
      if (start.offset < offset) continue;
      if (raw.slice(start.offset, end.offset) !== link.original) throw new Error('索引与原稿不一致，请在保存完成后重试。');
      const target = resolve(link.link, file.path);
      if (target && isPrivatePath(target.path)) throw new Error('不能发布私密文件引用。');
      let value: string;
      if (link.original.startsWith('!')) {
        if (target?.extension === 'md') throw new Error('远程构建暂不支持嵌入整篇笔记，请使用本地构建并部署。');
        const url = await image(link.link);
        const alt = link.original.startsWith('![[') ? link.original.slice(3, -2).split('|').slice(1).join('|') : link.displayText ?? '';
        value = `![${alt.replace(/[\[\]]/g, '\\$&')}](<${url}>)`;
      } else {
        const caption = link.displayText ?? target?.basename ?? link.link;
        const dest = target && visible.get(target.path);
        if (target && target.extension !== 'md') value = `[${caption}](<${await image(link.link)}>)`;
        else if (link.link.startsWith('#')) value = link.original;
        else value = dest ? `[${caption}](<${dest}.html${link.link.includes('#') ? link.link.slice(link.link.indexOf('#')) : ''}>)` : caption;
      }
      edits.push({ start: start.offset, end: end.offset, value });
    }
    let body = raw;
    for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.value + body.slice(edit.end);
    body = body.slice(offset);
    if (/!\[\[|data:(?:image|audio|video)\/|(?:file|app):\/\/|\/Users\/|%%/.test(body)) {
      throw new Error('原稿含未解析嵌入、内嵌媒体、本机路径或私有注释，已停止同步。');
    }
    const fields = { ...header, ...(banner ? { banner: await image(bannerLink(banner.source)), banner_x: banner.x, banner_y: banner.y, banner_zoom: banner.zoom, banner_icon: banner.icon } : {}) };
    const yaml = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => k + ': ' + JSON.stringify(v)).join('\n');
    output.set(slug + '.md', `---\n${yaml}\n---\n${body}`);
  }
  return { output, hosted, remoteImages };
}
