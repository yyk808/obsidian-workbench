import { protectionTags } from './protections';
import { publicationMeta } from './publication-meta';
import { apiVersion, App, FileSystemAdapter, TFile } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { isPublished, slugFor, uniqueSlugs, writingChannel } from './domain';
import { exportRemoteSources, previewSources } from './remote-source';
import { PublicationCache } from './publication-cache';
import { sameTree } from './publication-files';
import { DocumentRenderer, type RenderOptions } from './render';
import documentCss from './document.css';
import articleCss from './site-article.css';
import widgetsCss from './widgets.css';
import { documentBootScript, pageShellPolicy } from './pages';
import { outputDirectory } from './output';
import type { WorkbenchSettings } from './settings';
import { isPrivatePath } from './private/policy';
import { ARTICLE_STYLESHEET, SITE_STYLESHEET, siteFooter, siteNavigation, writingIndex, type WritingEntry } from './writing-site';
import { HostedResources, imageHostingApi, replaceHostedUrls } from './hosted-resources';
import type { Resolution, Usage } from '../shared/image-hosting/model';
import { ArchivePublication, pruneArchivePayload } from './archives/publish';
import { ARCHIVE_CSS } from './archives/viewer';

declare const __NW_RENDER_REVISION__: string;

export interface SiteBuildResult { rendered: number; reused: number; directory: string; count: number; hiddenCount: number; pendingImages: number; uploadedImages: number; usages: Usage[] }

const MARKER = '.notes-workbench.json';
export class SitePublisher {
  constructor(private app: App, private settings: WorkbenchSettings, private hiddenFolder = '30 Release/36 Hidden Articles',
    private blogFolder = '30 Release/32 Hugo', private previousSitesFolder = '30 Release/35 Previous Sites') {}

  private publishedFiles(): TFile[] {
    return this.app.vault.getMarkdownFiles().filter(file =>
      file.path.startsWith('10 Source/') && !isPrivatePath(file.path) && isPublished(this.app.metadataCache.getFileCache(file)?.frontmatter)
    ).sort((a, b) => a.path.localeCompare(b.path));
  }

  previewSources() {
    return previewSources(this.app, this.publishedFiles(), this.settings);
  }

  exportSources(progress: (message: string) => void, upload = true): Promise<string> {
    return exportRemoteSources(this.app, this.publishedFiles(), this.settings, progress, upload);
  }

  candidates(): TFile[] {
    return this.publishedFiles().filter(file => writingChannel(this.app.metadataCache.getFileCache(file)?.frontmatter?.channel) !== 'hidden');
  }

  async build(onProgress: (text: string) => void = () => {}, uploadImages = false, force = false): Promise<SiteBuildResult> {
    const all = this.publishedFiles();
    const articles = all.map(file => {
      const meta = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
      const { description, ...publication } = publicationMeta(meta, file.stat.mtime);
      return {
        file, path: file.path, slug: slugFor(file.path, meta.slug), channel: writingChannel(meta.channel),
        publication, description, protect: protectionTags(meta.protect)
      };
    });
    uniqueSlugs(articles);
    const publicSlugs = new Map(articles.filter(a => a.channel !== 'hidden').map(a => [a.path, a.slug]));
    const publicIncluded = new Set(publicSlugs.keys()), hiddenIncluded = new Set(articles.map(a => a.path));
    const target = await outputDirectory(this.app, this.settings.siteFolder);
    const existing = await fs.readdir(target);
    if (existing.length && !existing.includes(MARKER)) throw new Error('目标目录已有其他内容，请在设置中选择空目录。');
    const root = await fs.realpath((this.app.vault.adapter as FileSystemAdapter).getBasePath());
    const cache = await PublicationCache.open(this.app, root, this.settings, apiVersion + __NW_RENDER_REVISION__, force);
    // Validate the entire allowlist before rendering or uploading anything.
    const planned = [];
    for (const article of articles) {
      const included = article.channel === 'hidden' ? hiddenIncluded : publicIncluded;
      planned.push({ ...article, body: await cache.article(article.file, included, article.publication) });
    }
    const stage = await fs.mkdtemp(path.join(path.dirname(target), '.notes-build-'));
    const old = target + '.previous-' + Date.now();
    let moved = false;
    try {
      const renderer = new DocumentRenderer(this.app, this.settings);
      const hostedResources = new HostedResources(this.app);
      const archives = new ArchivePublication((this.app as any).plugins?.plugins?.['notes-workbench']?.archives?.store, true);
      const entries: WritingEntry[] = [];
      const hiddenEntries: Array<{ slug: string; title: string; date: string; description?: string; html: string; style: string; centerImages: boolean; imageCaptions: boolean }> = [];
      const rendered = [];
      let includesMath = false;
      for (const [i, article] of planned.entries()) {
        const { file, channel, body, publication } = article;
        onProgress(`${i + 1}/${planned.length} · ${body.html === undefined ? '渲染' : '复用'} · ${file.basename}`);
        const options: RenderOptions = {
          body, publication: { ...publication, slug: article.slug, protect: article.protect }, hostedResources, published: publicSlugs,
          siteStylesheet: SITE_STYLESHEET, articleStylesheet: ARTICLE_STYLESHEET
        };
        if (channel !== 'hidden') {
          const back = channel === 'essay' ? '/writing/essay/' : channel === 'tech' ? '/writing/tech/' : '/writing/';
          const label = channel === 'essay' ? '随笔' : channel === 'tech' ? '技术' : '文稿';
          options.archives = archives;
          options.siteChannel = channel;
          options.navigation = `<a class="skip-link" href="#main">跳到正文</a>${siteNavigation(this.settings.siteTitle, channel)}<main id="main"><div class="reader-toolbar"><a data-back-list href="${back}">← 返回${label}</a></div><div class="reader-layout"><article class="article-main">`;
          options.siteFooter = `<footer class="article-footer"><a data-back-list href="${back}">← 返回${label}</a></footer></article><aside class="reader-toc" aria-label="文章目录" hidden></aside></div></main>${siteFooter(this.settings.siteTitle, false)}`;
        }
        const snapshot = await renderer.render(file, options);
        if (snapshot.warnings.length) throw new Error(`${file.basename} 的资源未完整打包：\n${snapshot.warnings.join('\n')}`);
        includesMath ||= snapshot.html.includes('<mjx-container');
        rendered.push({ article, snapshot });
      }
      const resolution: Resolution = hostedResources.inputs.length
        ? await imageHostingApi(this.app).resolve(hostedResources.inputs, uploadImages, onProgress)
        : { urls: {}, pending: 0, uploaded: 0, reused: 0, usages: [] };
      const resolve = (html: string) => html.includes('https://nw-images.invalid/') ? replaceHostedUrls(html, resolution.urls) : html;
      for (const { article, snapshot } of rendered) {
        const { slug, channel, publication: { date, category }, description } = article;
        const entry = { slug, title: snapshot.title, date, description };
        const payload = {
          html: resolve(snapshot.articleHtml), style: snapshot.articleStyle,
          centerImages: this.settings.centerImages, imageCaptions: snapshot.imageCaptions
        };
        if (channel === 'hidden') {
          hiddenEntries.push({ ...entry, ...payload });
        } else {
          const page = { ...entry, category, channel };
          entries.push(page);
          await fs.writeFile(path.join(stage, slug + '.html'), resolve(snapshot.html));
          await fs.writeFile(path.join(stage, slug + '.json'), JSON.stringify({ ...page, ...payload }));
        }
      }
      entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title, 'zh-CN'));
      hiddenEntries.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, 'zh-CN'));
      await fs.writeFile(path.join(stage, 'index.html'), writingIndex(this.settings.siteTitle, entries));
      let sharedCss = documentCss + '\n' + articleCss + '\n' + widgetsCss + '\n' + ARCHIVE_CSS;
      if (includesMath) {
        // MathJax adds glyph rules through CSSOM after initial stylesheet
        // insertion; textContent alone omits them and makes glyphs invisible.
        const mathStyle = document.getElementById('MJX-CHTML-styles') as HTMLStyleElement | null;
        const mathCss = cache.mathCss(mathStyle?.sheet ? Array.from(mathStyle.sheet.cssRules, rule => rule.cssText) : []);
        if (!mathCss) throw new Error('公式样式尚未生成，已停止发布。');
        let portableMathCss = mathCss;
        const fontUrls = [...new Set(Array.from(mathCss.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g), match => match[1]))];
        await Promise.all(fontUrls.map(async url => {
          const name = url.split('/').pop() ?? '';
          const local = new URL(url, 'app://obsidian.md/').href;
          if (!/^app:\/\/obsidian\.md\/lib\/mathjax\/(?:[\w-]+\/)*(?:MathJax_|mjx-)[\w-]+\.woff2?$/.test(local)) {
            throw new Error(`公式样式包含未知字体资源：${url}`);
          }
          const response = await fetch(local, { signal: AbortSignal.timeout(10000) });
          if (!response.ok) throw new Error(`公式字体无法打包：${name}`);
          await fs.writeFile(path.join(stage, name), Buffer.from(await response.arrayBuffer()));
          portableMathCss = portableMathCss.split(url).join(`/writing/${name}`);
        }));
        sharedCss += '\n' + portableMathCss;
      }
      await fs.writeFile(path.join(stage, 'article.css'), sharedCss);
      await fs.writeFile(path.join(stage, 'widgets.js'), documentBootScript());
      await archives.write(stage);
      await fs.writeFile(path.join(stage, 'runtime-policy.json'), JSON.stringify({ contentSecurityPolicy: pageShellPolicy }, null, 2) + '\n');
      // The public manifest deliberately contains no private source paths or metadata.
      const manifest = { generator: 'notes-workbench', version: 1, pages: entries,
        images: { pending: resolution.pending, total: Object.keys(resolution.urls).length } };
      const previous = existing.includes(MARKER) ? JSON.parse(await fs.readFile(path.join(target, MARKER), 'utf8')) : {};
      delete previous.generated;
      if (JSON.stringify(previous) !== JSON.stringify(manifest) || !await sameTree(stage, target, undefined, [MARKER])) {
        await fs.writeFile(path.join(stage, MARKER), JSON.stringify({ ...manifest, generated: new Date().toISOString() }, null, 2));
        await fs.rename(target, old); moved = true;
        await fs.rename(stage, target);
      }
      const hiddenOutput = await outputDirectory(this.app, this.hiddenFolder);
      const catalog = path.join(hiddenOutput, 'catalog.json');
      const data = JSON.stringify({ version: 1, pages: hiddenEntries });
      const current = await fs.readFile(catalog, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (data !== current) {
        const hiddenStage = path.join(hiddenOutput, `catalog-${Date.now()}.tmp`);
        try {
          await fs.writeFile(hiddenStage, data);
          await fs.rename(hiddenStage, catalog);
        } finally { await fs.rm(hiddenStage, { force: true }); }
      }
      if (moved) await pruneArchivePayload(old).catch(error => onProgress(`旧快照副本清理失败：${String(error)}`));
      await cache.save().catch(error => onProgress(`未保存增量缓存：${String(error)}`));
      return { directory: target, count: entries.length, hiddenCount: hiddenEntries.length, rendered: articles.length - cache.reused,
        reused: cache.reused, pendingImages: resolution.pending, uploadedImages: resolution.uploaded, usages: resolution.usages };
    } catch (error) {
      if (moved) {
        await fs.rm(target, { recursive: true, force: true });
        await fs.rename(old, target);
      }
      throw error;
    } finally {
      await fs.rm(stage, { recursive: true, force: true });
    }
  }

  async stageExistingBlog(source: string): Promise<string> {
    const blog = await outputDirectory(this.app, this.blogFolder);
    // restore:blog creates a Hugo workspace without a nested Git repository.
    for (const input of ['hugo.toml', 'themes/geometry-notes/layouts/writing/single.html']) {
      const file = await fs.lstat(path.join(blog, input)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!file?.isFile()) throw new Error(`博客缺少 ${input}，请先在工坊运行 npm run restore:blog。`);
    }
    const manifest = JSON.parse(await fs.readFile(path.join(source, MARKER), 'utf8'));
    if (manifest.generator !== 'notes-workbench') throw new Error('只能同步由写作工坊生成的博客。');
    // Hugo owns every public HTML page; only article data and shared assets are staged.
    const names = (await fs.readdir(source)).filter(name => name.endsWith('.json') || /\.woff2?$/.test(name) || name === 'article.css' || name === 'widgets.js' || name === 'archives');
    const destination = await outputDirectory(this.app, this.blogFolder + '/static/writing');
    const existing = await fs.readdir(destination);
    if (existing.length && !existing.includes(MARKER)) throw new Error(`现有目录包含其他内容，未覆盖：${destination}`);
    const content = await outputDirectory(this.app, this.blogFolder + '/content/writing');
    const contentMarker = '.notes-workbench-content.json';
    const existingContent = await fs.readdir(content);
    if (existingContent.some(name => !['_index.md', contentMarker].includes(name)) && !existingContent.includes(contentMarker)) {
      throw new Error('文稿内容目录已有非写作工坊管理的文件，未覆盖。');
    }
    const sectionIndex = await fs.readFile(path.join(content, '_index.md'), 'utf8').catch(() => '---\ntitle: 文稿\n---\n');
    const contentStage = await fs.mkdtemp(path.join(path.dirname(content), '.notes-content-'));
    const completed: { destination: string; old: string }[] = [];
    const replace = async (stage: string, destination: string, old: string) => {
      await fs.rename(destination, old);
      try { await fs.rename(stage, destination); }
      catch (error) { await fs.rename(old, destination); throw error; }
      completed.push({ destination, old });
    };
    try {
      await fs.writeFile(path.join(contentStage, '_index.md'), sectionIndex);
      await fs.writeFile(path.join(contentStage, contentMarker), JSON.stringify({ generator: 'notes-workbench', version: 1 }));
      for (const [channel, title, description] of [
        ['essay', '随笔', '关于个人感受、观察与思考的文字。'],
        ['tech', '技术', '技术实践、原理与细节。']
      ]) {
        const channelDirectory = path.join(contentStage, channel);
        await fs.mkdir(channelDirectory);
        await fs.writeFile(path.join(channelDirectory, '_index.md'), `---\ntitle: ${title}\ndescription: ${description}\nchannel: ${channel}\n---\n`);
      }
      for (const entry of manifest.pages as WritingEntry[]) {
        if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(entry.slug) || entry.slug.includes('..')) throw new Error('文稿地址无效，已停止同步。');
        const article = JSON.parse(await fs.readFile(path.join(source, entry.slug + '.json'), 'utf8'));
        const stub = [
          '---',
          `title: ${JSON.stringify(entry.title)}`,
          `date: ${JSON.stringify(entry.date || '')}`,
          `description: ${JSON.stringify(entry.description || '')}`,
          `channel: ${JSON.stringify(entry.channel)}`,
          `url: ${JSON.stringify(`/writing/${entry.slug}.html`)}`,
          `nwArticle: true`,
          `nwSlug: ${JSON.stringify(entry.slug)}`,
          `nwStyle: ${JSON.stringify(article.style || '')}`,
          `nwCenterImages: ${Boolean(article.centerImages)}`,
          `nwImageCaptions: ${Boolean(article.imageCaptions)}`,
          '---', ''
        ].join('\n');
        await fs.writeFile(path.join(contentStage, entry.slug + '.md'), stub);
      }
      const assetsChanged = !await sameTree(source, destination, names);
      const contentChanged = !await sameTree(contentStage, content);
      if (!assetsChanged && !contentChanged) return destination;
      const backupRoot = await outputDirectory(this.app, this.previousSitesFolder);
      const backup = await fs.mkdtemp(path.join(backupRoot, 'hugo-'));
      if (assetsChanged) {
        const stage = await fs.mkdtemp(path.join(path.dirname(destination), '.notes-stage-'));
        try {
          for (const name of names) await fs.cp(path.join(source, name), path.join(stage, name), { recursive: true });
          await replace(stage, destination, path.join(backup, '0'));
        } finally { await fs.rm(stage, { recursive: true, force: true }); }
      }
      if (contentChanged) await replace(contentStage, content, path.join(backup, 'content'));
    } catch (error) {
      for (const { destination, old } of completed.reverse()) {
        await fs.rm(destination, { recursive: true, force: true });
        await fs.rename(old, destination);
      }
      throw error;
    } finally { await fs.rm(contentStage, { recursive: true, force: true }); }
    for (const { old } of completed) await pruneArchivePayload(old);
    return destination;
  }
}
