import { FileSystemAdapter, type App } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { safeRelativeFolder, slugFor } from './domain';
import type { Snapshot } from './render';
import type { WorkbenchSettings } from './settings';

export async function outputDirectory(app: App, relative: string): Promise<string> {
  if (!(app.vault.adapter instanceof FileSystemAdapter)) throw new Error('此功能需要桌面文件系统。');
  const root = await fs.realpath(app.vault.adapter.getBasePath());
  const parts = safeRelativeFolder(relative).split('/');
  let target = root;
  for (const part of parts) {
    target = path.join(target, part);
    await fs.mkdir(target).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if ((await fs.lstat(target)).isSymbolicLink()) throw new Error('输出目录不能包含符号链接。');
    if (!(await fs.stat(target)).isDirectory()) throw new Error('输出路径不是目录。');
  }
  return target;
}

function filename(snapshot: Snapshot, extension: string): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
  return `${slugFor(snapshot.sourcePath)}-${stamp}.${extension}`;
}

export async function writeHtml(app: App, settings: WorkbenchSettings, snapshot: Snapshot): Promise<string> {
  const folder = await outputDirectory(app, settings.exportFolder);
  const destination = path.join(folder, filename(snapshot, 'html'));
  await fs.writeFile(destination, snapshot.html, { flag: 'wx' });
  return destination;
}

/**
 * Printing options derived from Better Export PDF 2.0.3 (src/pdf.ts), MIT, l1xnan.
 * Prints the SAME HTML used in the preview; no second Markdown converter.
 */
export async function writePdf(app: App, settings: WorkbenchSettings, snapshot: Snapshot): Promise<string> {
  if (snapshot.warnings.length) throw new Error('请先修复预览中的资源警告，再导出 PDF。\n' + snapshot.warnings.join('\n'));
  const electron = require('electron');
  if (!electron.remote?.BrowserWindow) throw new Error('当前 Obsidian 不提供桌面打印接口。');
  const folder = await outputDirectory(app, settings.exportFolder);
  const destination = path.join(folder, filename(snapshot, 'pdf'));
  const temporary = await fs.mkdtemp(path.join(electron.remote.app.getPath('temp'), 'notes-workbench-'));
  let window: any;
  try {
    const source = path.join(temporary, 'document.html');
    await fs.writeFile(source, snapshot.html);
    window = new electron.remote.BrowserWindow({
      show: false, width: settings.documentWidth + 48, height: 1000,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, backgroundThrottling: false }
    });
    await window.loadURL(pathToFileURL(source).href);
    await window.webContents.executeJavaScript(`(async () => {
      if (document.querySelector('[data-nw-page-source]') && !window.NWPages) throw new Error('交互页面未能初始化，已停止导出。');
      await window.NWPages?.preparePrint();
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, img => img.decode()));
      const article = document.querySelector('.nw-document');
      if (!article || !article.textContent.trim()) throw new Error('文稿为空，未生成 PDF。');
      return true;
    })()`);
    const bytes = await window.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, preferCSSPageSize: true,
      generateTaggedPDF: true, generateDocumentOutline: true,
      displayHeaderFooter: false,
      margins: { top: 0, bottom: 0, left: 0, right: 0 }
    });
    await fs.writeFile(destination, bytes, { flag: 'wx' });
    return destination;
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

export function revealOutput(file: string): void {
  require('electron').remote.shell.showItemInFolder(file);
}
