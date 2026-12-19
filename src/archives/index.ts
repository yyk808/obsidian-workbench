import { MarkdownRenderChild, type App, type Menu, type Plugin } from 'obsidian';
import { webUrl, linkTargets } from '../link-cards/model';
import { archiveId } from './model';
import { ArchiveService } from './service';
import { ArchiveView, ARCHIVE_VIEW } from './view';
export { ArchiveService };

export function archiveService(app: App): ArchiveService | undefined { return (app as any).plugins?.plugins?.['notes-workbench']?.archives; }
export async function openArchive(app: App, url = ''): Promise<void> {
    const existing = app.workspace.getLeavesOfType(ARCHIVE_VIEW).find(leaf => leaf.getViewState().state?.url === url);
    const leaf = existing ?? app.workspace.getLeaf('tab');
    if (!existing) await leaf.setViewState({ type: ARCHIVE_VIEW, state: { url }, active: true });
    await app.workspace.revealLeaf(leaf);
}
const menus = new WeakSet<object>();
export function addArchiveMenu(menu: Menu, url: string, app: App): void {
    const archives = archiveService(app);
    if (!archives?.store || !webUrl(url) || menus.has(menu)) return; menus.add(menu);
    menu.addItem(entry => entry.setTitle(archives.store.index.has(archiveId(url)) ? '查看 / 替换网页快照' : '保存网页快照').setIcon('archive').onClick(() => void openArchive(app, url)));
}
export function registerArchives(plugin: Plugin, archives: ArchiveService): void {
  plugin.registerView(ARCHIVE_VIEW, leaf => new ArchiveView(leaf, archives));
  const open = (url = '') => openArchive(plugin.app, url);
  plugin.addCommand({ id: 'open-archives', name: '管理网页存档', callback: () => void open() });
  const item = (menu: Menu, url: string) => addArchiveMenu(menu, url, plugin.app);
  plugin.registerEvent(plugin.app.workspace.on('url-menu', (menu, url) => item(menu, url)));
  plugin.registerEvent(plugin.app.workspace.on('editor-menu', (menu, editor) => {
    const text = editor.getValue(), offset = editor.posToOffset(editor.getCursor());
    const target = linkTargets(text, true).find(link => link.from <= offset && link.to >= offset);
    if (target) item(menu, target.card.url);
  }));
  plugin.registerMarkdownPostProcessor((el, ctx) => {
    if (el.closest('.nw-render-host')) return;
    const child = new MarkdownRenderChild(el); ctx.addChild(child);
    const decorate = () => {
      el.querySelectorAll('.nw-archive-link').forEach(link => link.remove());
      for (const anchor of el.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        const url = webUrl(anchor.getAttribute('href')); if (!url) continue;
        const record = archives.store.index.get(archiveId(url)); if (!record) continue;
        const badge = document.createElement('a'); badge.className = 'nw-archive-link'; badge.href = '#';
        badge.textContent = `快照 · ${record.finishedAt.slice(0, 10)}`; badge.setAttribute('aria-label', `查看 ${record.title} 的网页快照`);
        badge.onclick = event => { event.preventDefault(); event.stopPropagation(); void open(url); }; anchor.after(badge);
      }
    };
    decorate(); archives.listeners.add(decorate); child.register(() => archives.listeners.delete(decorate));
  });
  plugin.register(() => archives.dispose());
}
