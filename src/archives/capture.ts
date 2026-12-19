import { randomUUID } from 'node:crypto';
import singleFileRuntime from 'archive-singlefile-runtime';
import { captureOptions, makeBundle, offlineHtml, sha256, MAX_ARCHIVE_BYTES, type ArchiveBundle, type CaptureOptions } from './model';
import { webUrl } from '../link-cards/model';

const deadline = async <T>(work: Promise<T>, ms: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
};
export async function capturePage(url: string, preferences: Partial<CaptureOptions>, progress: (message: string) => void, signal?: AbortSignal): Promise<ArchiveBundle> {
  const normalized = webUrl(url); if (!normalized) throw new Error('网页地址无效。');
  const options = captureOptions(preferences), startedAt = new Date().toISOString();
  const electron = require('electron').remote;
  const partition = 'notes-archive-' + randomUUID();
  const window = new electron.BrowserWindow({ show: false, width: 1280, height: 900,
    webPreferences: { partition, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, backgroundThrottling: false } });
  const web = window.webContents, session = web.session;
  const cancel = () => { if (!window.isDestroyed()) window.destroy(); };
  signal?.addEventListener('abort', cancel, { once: true });
  const warnings: string[] = [], redirects: string[] = [];
  let status = 0, responseHeaders: Record<string, string> = {};
  session.setPermissionRequestHandler((_contents: unknown, _permission: string, callback: (allow: boolean) => void) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.on('will-download', (event: { preventDefault(): void }) => event.preventDefault());
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  session.webRequest.onBeforeRequest((details: { url: string }, callback: (value: { cancel: boolean }) => void) => callback({ cancel: !/^(https?:|data:|blob:|about:blank$)/i.test(details.url) }));
  session.webRequest.onHeadersReceived((details: any, callback: (value: any) => void) => {
    if (details.resourceType === 'mainFrame') {
      status = details.statusCode;
      responseHeaders = Object.fromEntries(Object.entries(details.responseHeaders ?? {}).filter(([key]) => /^(content-type|date|etag|last-modified)$/i.test(key)).map(([key, value]) => [key.toLowerCase(), String(value)]));
    }
    // Fresh, isolated visitor session. This permits bundling cross-origin public assets,
    // without disabling Chromium's sandbox, TLS verification, or web security.
    const headers = { ...details.responseHeaders };
    for (const key of Object.keys(headers)) if (/^access-control-allow-origin$/i.test(key)) delete headers[key];
    headers['Access-Control-Allow-Origin'] = ['*'];
    callback({ responseHeaders: headers });
  });
  session.webRequest.onErrorOccurred((details: any) => { if (warnings.length < 40) warnings.push(`资源读取失败：${details.url} (${details.error})`); });
  web.on('did-redirect-navigation', (_event: unknown, next: string, _inPage: boolean, main: boolean) => { if (main) redirects.push(next); });
  try {
    if (signal?.aborted) throw new Error('已取消抓取。');
    progress('正在重新访问网页…');
    await deadline(web.loadURL(normalized), 45000, '网页加载超时。');
    if (status < 200 || status >= 300) throw new Error(`网页返回 HTTP ${status}，没有替换当前快照。`);
    if (!/text\/html|application\/xhtml\+xml/i.test(responseHeaders['content-type'] || 'text/html')) throw new Error('当前支持 HTML 网页，请使用网页地址。');
    await deadline(web.executeJavaScript(`new Promise(resolve=>setTimeout(resolve,${options.waitMs}))`), 20000, '等待网页内容超时。');
    if (options.scroll) {
      progress('正在加载长页面…');
      await deadline(web.executeJavaScript(`(async()=>{for(let i=0;i<20;i++){window.scrollBy(0,800);await new Promise(r=>setTimeout(r,150));if(innerHeight+scrollY>=document.documentElement.scrollHeight)break}window.scrollTo(0,0);await new Promise(r=>setTimeout(r,300))})()`), 10000, '长页面加载超时。');
    }
    const environment = await web.executeJavaScript(`({userAgent:navigator.userAgent,language:navigator.language,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,viewport:{width:innerWidth,height:innerHeight},devicePixelRatio,session:'fresh-anonymous',height:document.documentElement.scrollHeight})`);
    const finalUrl = web.getURL(); if (!webUrl(finalUrl)) throw new Error('网页跳转到了不支持的地址。');
    progress('正在保存网页与资源…');
    const data = await deadline<any>(web.executeJavaScriptInIsolatedWorld(999, [{ code: singleFileRuntime + `\n(async()=>{const result=await __nwSingleFile.getPageData({saveUrl:${JSON.stringify(normalized)},removeScripts:true,removeFrames:true,blockScripts:true,blockAudios:true,blockVideos:true,removeHiddenElements:false,removeUnusedStyles:false,compressHTML:true,loadDeferredContent:false,manifest:true,rootDocument:true,maxResourceSizeEnabled:true,maxResourceSize:10,networkTimeout:10000});return {content:result.content,manifest:result.manifest}})()` }]), 90000, '网页资源打包超时，请减少等待或关闭滚动后重试。');
    const doc = new DOMParser().parseFromString(data.content, 'text/html');
    const title = doc.title || new URL(finalUrl).hostname;
    const text = (doc.body?.textContent ?? '').replace(/\n{3,}/g, '\n\n');
    const html = offlineHtml(doc);
    const resources = data.manifest?.frames?.flatMap((frame: any) => frame.resources ?? []) ?? [];
    for (const resource of resources) if (resource.outcome !== 'embedded' && warnings.length < 50) warnings.push(`未内嵌资源：${resource.url} (${resource.outcome})`);
    warnings.push('快照停用脚本、表单和嵌入框架；视频、音频及未加载的内容不保证保留。');
    const height = Math.max(900, Math.min(16000, environment.height));
    if (environment.height > height) warnings.push(`截图截取前 ${height} 像素，网页内容另见 HTML。`);
    progress('正在保存截图…');
    web.debugger.attach('1.3');
    const screenshot = await web.debugger.sendCommand('Page.captureScreenshot', { format: 'webp', quality: 80, captureBeyondViewport: true, fromSurface: true, clip: { x: 0, y: 0, width: 1280, height, scale: 1 } });
    return makeBundle({ url: normalized, finalUrl, title, startedAt, finishedAt: new Date().toISOString(), generator: 'notes-workbench/archive-v1; SingleFile 1.6.27',
      options, environment, redirects, status, responseHeaders, warnings: [...new Set(warnings)] },
    { 'page.html': Buffer.from(html), 'content.txt': Buffer.from(text), 'screenshot.webp': Buffer.from(screenshot.data, 'base64') });
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (!window.isDestroyed()) window.destroy();
    await session.clearStorageData().catch(() => {}); await session.clearCache().catch(() => {});
  }
}

export async function editCapturedPage(original: ArchiveBundle, source: string): Promise<ArchiveBundle> {
  if (Buffer.byteLength(source) > MAX_ARCHIVE_BYTES) throw new Error('编辑后的页面超过大小限制。');
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const html = offlineHtml(doc), text = doc.body.textContent || '';
  if (!text.trim() && !doc.querySelector('img')) throw new Error('修改后的快照为空。');
  const window = new (require('electron').remote.BrowserWindow)({ show: false, width: 1280, height: 900,
    webPreferences: { partition: 'notes-archive-edit-' + randomUUID(), nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true } });
  const session = window.webContents.session;
  session.webRequest.onBeforeRequest((details: any, callback: any) => callback({ cancel: !/^(data:|blob:|about:blank$)/.test(details.url) }));
  try {
    await deadline(window.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64')), 15000, '编辑预览加载超时。');
    await deadline(window.webContents.executeJavaScript('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))))'), 10000, '编辑预览资源加载超时。');
    const height = await window.webContents.executeJavaScript('Math.max(900,Math.min(16000,document.documentElement.scrollHeight))');
    window.webContents.debugger.attach('1.3');
    const screenshot = await window.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'webp', quality: 80, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1280, height, scale: 1 } });
    const { schema, id, clock, files, ...metadata } = original.manifest;
    return makeBundle({ ...metadata, edited: true, editedAt: new Date().toISOString(), generator: metadata.generator + '; manual-edit',
      environment: { ...metadata.environment, sourceManifestSha256: sha256(original.manifestBytes) },
      warnings: [...metadata.warnings.filter(w => !w.startsWith('此副本')), '此副本经过手动编辑；截图已按编辑后的内容重新生成。'] },
    { 'page.html': Buffer.from(html), 'content.txt': Buffer.from(text), 'screenshot.webp': Buffer.from(screenshot.data, 'base64') });
  } finally { window.destroy(); await session.clearStorageData().catch(() => {}); }
}
