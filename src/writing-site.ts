import { escapeHtml, type WritingChannel } from './domain';
import { pageShellPolicy } from './pages/policy';

export interface WritingEntry {
  slug: string;
  title: string;
  date?: string;
  category?: string;
  channel: Exclude<WritingChannel, 'hidden'>;
  description?: string;
}
export const SITE_STYLESHEET = '/css/site.css';
export const ARTICLE_STYLESHEET = '/writing/article.css';

export function siteNavigation(title: string, channel: WritingChannel = 'other'): string {
  const name = escapeHtml(title);
  const label = channel === 'essay' ? '随笔' : channel === 'tech' ? '技术' : '文稿';
  return `<div class="site-shell"><aside class="site-sidebar" aria-label="站点侧栏" data-channel="${channel}"><a class="site-brand" href="/" aria-label="${name}，返回首页"><img class="site-seal" src="/img/seal-print.svg" width="42" height="42" alt=""><span class="site-brand-name">${name}</span></a><div class="sidebar-identity"><p class="sidebar-title">${label}</p><figure class="geometry" aria-hidden="true"><canvas class="geometry-canvas" width="260" height="260"></canvas><img class="essay-art" src="/img/essay-art.svg" width="320" height="320" alt=""></figure></div><small class="sidebar-copyright">© ${new Date().getFullYear()} ${name}</small></aside><div class="site-main"><header class="site-header"><nav class="site-nav" aria-label="主导航"><a href="/">首页</a><a href="/writing/" aria-current="page">文稿</a></nav></header>`;
}
export function siteFooter(title: string, _includeIndexScript = true): string {
  return `<footer class="site-footer">© ${new Date().getFullYear()} ${escapeHtml(title)}</footer></div></div><script src="/js/geometry.js" defer></script><script src="/js/reader.js" defer></script><script src="/js/site.js" defer></script>`;
}
export function writingIndex(title: string, entries: WritingEntry[]): string {
  const rows = entries.map(entry => {
    const category = escapeHtml(entry.category || (entry.channel === 'essay' ? '随笔' : entry.channel === 'tech' ? '技术' : '文稿'));
    const channel = entry.channel === 'essay' || entry.channel === 'tech' ? entry.channel : 'other';
    return `<li class="entry" data-channel="${channel}" data-topic="${escapeHtml(entry.category || '')}" data-date="${escapeHtml(entry.date || '')}" data-search="${escapeHtml(`${entry.title} ${entry.category || channel} ${entry.description || ''}`)}"><a class="entry-link" href="${encodeURIComponent(entry.slug)}.html"><time class="entry-date" datetime="${escapeHtml(entry.date || '')}">${escapeHtml((entry.date || '').replaceAll('-', '.'))}</time><div class="entry-body"><h2>${escapeHtml(entry.title)}</h2>${entry.description ? `<p>${escapeHtml(entry.description)}</p>` : ''}</div><span class="entry-category">${category}</span></a></li>`;
  }).join('');
  return `<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${escapeHtml(pageShellPolicy)}"><meta name="theme-color" content="#faf9f6"><meta name="description" content="文章与笔记"><title>文稿 · ${escapeHtml(title)}</title><link rel="icon" href="/img/seal.svg" type="image/svg+xml"><link rel="stylesheet" href="${SITE_STYLESHEET}"></head><body class="page-inner" data-channel="" data-art="geometry"><a class="skip-link" href="#main">跳到正文</a>${siteNavigation(title)}<main id="main"><h1 class="visually-hidden">文稿</h1><div class="archive-tools"><label class="search-box"><span class="visually-hidden">搜索文稿</span><input id="writing-search" type="search" placeholder="搜索标题、摘要或主题" autocomplete="off"></label><label class="sort-control"><span class="visually-hidden">排序</span><select id="writing-sort"><option value="newest">最新发布</option><option value="oldest">最早发布</option></select></label></div><div class="archive-navigation"><nav class="archive-channels" aria-label="文稿栏目"><a href="/writing/" aria-current="page">全部</a><a href="/writing/essay/">随笔</a><a href="/writing/tech/">技术</a></nav></div><section class="archive-section" aria-label="公开文稿"><div class="archive-caption"><span>按发布日期</span><span class="search-status" role="status">${entries.length} 篇</span></div><ol class="entry-list" data-search-list${entries.length ? '' : ' hidden'}>${rows}</ol><p class="archive-empty"${entries.length ? ' hidden' : ''}>暂无公开文稿。</p><p class="search-empty" hidden>没有找到匹配的文稿。<button class="text-button" type="button" data-clear-search>清除筛选</button></p></section></main>${siteFooter(title)}</body></html>`;
}
