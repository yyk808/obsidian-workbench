import type { Crop } from './Crop';
import { MarkdownView } from 'obsidian';
import BannersPlugin from './main';
import buildBanner from './Banner';
import buildIcon from './Icon';

interface Entry {
  slot: HTMLElement;
  signature: string;
  sync?: (crop: Crop) => void;
  removeListeners: () => void;
}

/** Keep a banner in normal flow, before Obsidian's title and Properties UI. */
export default class ReadingBanners {
  private entries = new Map<MarkdownView, Entry>();
  private observer: MutationObserver | null = null;
  private scheduled = false;

  constructor(private plugin: BannersPlugin) {}

  start(): void {
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(this.plugin.workspace.containerEl, { childList: true, subtree: true });
    this.schedule();
  }

  schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => { this.scheduled = false; this.refresh(); });
  }

  refresh(): void {
    const views = new Set(this.plugin.workspace.getLeavesOfType('markdown')
      .map(leaf => leaf.view as MarkdownView)
      .filter(view => typeof view.getMode === 'function'));
    for (const [view, entry] of this.entries) {
      if (!views.has(view) || view.getMode() !== 'preview' || !entry.slot.isConnected) this.remove(view);
    }
    for (const view of views) {
      if (view.getMode() !== 'preview' || !view.file) continue;
      const sizer = view.containerEl.querySelector<HTMLElement>('.markdown-reading-view .markdown-preview-sizer');
      if (!sizer) continue;
      // Obsidian creates the sizer before it renders the note. Adding a child at that
      // point can prevent its virtualized renderer from mounting the title and body.
      const header = sizer.querySelector(':scope > .mod-header');
      const footer = sizer.querySelector(':scope > .mod-footer');
      if (!header && !footer) continue;
      const frontmatter = this.plugin.metadataCache.getFileCache(view.file)?.frontmatter ?? {};
      const data = this.plugin.metaManager.getBannerData(frontmatter, view.file.path);
      const signature = JSON.stringify([view.file.path, data?.src, this.plugin.settings.allowMobileDrag, this.plugin.settings.bannerDragModifier, data?.icon, data?.lock,
        this.plugin.settings.style, this.plugin.settings.iconHorizontalAlignment, this.plugin.settings.iconVerticalAlignment]);
      const old = this.entries.get(view);
      if (old?.signature === signature && old.slot.parentElement === sizer) {
        old.sync?.(data);
        if (header && Array.from(sizer.children).indexOf(old.slot) > Array.from(sizer.children).indexOf(header)) {
          sizer.insertBefore(old.slot, header);
        }
        continue;
      }
      this.remove(view);
      if (!data?.src && !data?.icon) continue;

      const slot = document.createElement('div');
      slot.className = 'obsidian-banner-slot cm5-banner-slot';
      let sync: (crop: Crop) => void;
      let removeListeners = () => {};
      if (data.src) {
        const banner = document.createElement('div');
        banner.addClass('obsidian-banner', 'cm5-banner', this.plugin.settings.style);
        const [elements, cleanup, updateCrop] = buildBanner(this.plugin, data, view.file.path, banner, view.containerEl);
        banner.append(...elements);
        slot.append(banner);
        removeListeners = cleanup;
        sync = updateCrop;
      }
      if (data.icon) {
        const icon = document.createElement('div');
        icon.className = 'obsidian-banner-icon cm5-banner-icon';
        icon.append(buildIcon(this.plugin, data.icon, view.file));
        slot.append(icon);
        slot.classList.add('has-banner-icon');
      }
      if (!data.src) slot.classList.add('icon-only');
      const firstContent = Array.from(sizer.children)
        .find(child => !child.classList.contains('markdown-preview-pusher'));
      sizer.insertBefore(slot, header ?? firstContent ?? footer);
      this.entries.set(view, { slot, signature, removeListeners, sync });
    }
  }

  private remove(view: MarkdownView): void {
    const entry = this.entries.get(view);
    if (!entry) return;
    entry.removeListeners();
    entry.slot.remove();
    this.entries.delete(view);
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    for (const view of this.entries.keys()) this.remove(view);
  }
}
