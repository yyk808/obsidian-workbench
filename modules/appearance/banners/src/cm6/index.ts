import type { Crop } from '../Crop';
import { editorViewField, parseYaml } from 'obsidian';
import { EditorView, PluginValue, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { EditorState } from '@codemirror/state';

import BannersPlugin from '../main';
import buildBanner from '../Banner';
import buildIcon from '../Icon';
import { bannerDecorFacet, iconDecorFacet } from './helpers';

const getFrontmatter = (state: EditorState): Record<string, string | number | boolean> => {
  const source = state.sliceDoc(0, Math.min(state.doc.length, 65536));
  const match = source.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)(?:\r?\n|$)/);
  if (!match) return {};
  try {
    const parsed = parseYaml(match[1]);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
};

const getViewPlugin = (plugin: BannersPlugin) => ViewPlugin.fromClass(class BannerPV implements PluginValue {
  private slot: HTMLElement | null = null;
  private sync: (crop: Crop) => void = () => {};
  private signature = '';
  private removeListeners: () => void = () => {};
  private observer: MutationObserver;

  private readonly refreshLayout: () => void;

  constructor(view: EditorView) {
    this.refreshLayout = () => this.refresh(view);
    plugin.metaManager.changes.addEventListener('change', this.refreshLayout);
    this.refresh(view);
    this.observer = new MutationObserver(() => {
      if (!this.slot) return;
      if (!this.slot.isConnected) this.refresh(view);
      else if (this.slot.parentElement?.firstElementChild !== this.slot) this.slot.parentElement?.prepend(this.slot);
    });
    this.observer.observe(view.dom, { childList: true, subtree: true });
  }

  update(update: ViewUpdate) {
    const { docChanged, view, state, startState } = update;
    if (docChanged || !this.slot?.isConnected || state.facet(bannerDecorFacet) !== startState.facet(bannerDecorFacet)
      || state.facet(iconDecorFacet) !== startState.facet(iconDecorFacet)) this.refresh(view);
  }

  private refresh(view: EditorView): void {
    const file = view.state.field(editorViewField).file;
    const data = plugin.metaManager.getBannerData(getFrontmatter(view.state), file?.path);
    const signature = JSON.stringify([file?.path, data?.src, plugin.settings.allowMobileDrag, plugin.settings.bannerDragModifier, data?.icon, data?.lock,
      plugin.settings.style, plugin.settings.iconHorizontalAlignment, plugin.settings.iconVerticalAlignment]);
    if (signature === this.signature && this.slot?.isConnected) {
      if (data.src) this.sync(data);
      return;
    }
    this.removeListeners();
    this.slot?.remove();
    this.slot = null;
    this.signature = signature;
    if (!file || (!data?.src && !data?.icon)) return;
    const sizer = view.dom.querySelector('.cm-sizer');
    if (!sizer) return;

    const slot = document.createElement('div');
    slot.className = 'obsidian-banner-slot cm6-banner-slot';
    if (data.src) {
      const banner = document.createElement('div');
      banner.addClass('obsidian-banner', 'cm6-banner', plugin.settings.style);
      const [elements, removeListeners, sync] = buildBanner(plugin, data, file.path, banner, view.dom);
      banner.append(...elements);
      slot.append(banner);
      this.removeListeners = removeListeners;
      this.sync = sync;
    }
    if (data.icon) {
      const icon = document.createElement('div');
      icon.className = 'obsidian-banner-icon cm6-banner-icon';
      icon.append(buildIcon(plugin, data.icon, file));
      slot.append(icon);
      slot.classList.add('has-banner-icon');
    }
    if (!data.src) slot.classList.add('icon-only');
    sizer.prepend(slot);
    this.slot = slot;
  }

  destroy(): void {
    plugin.metaManager.changes.removeEventListener('change', this.refreshLayout);
    this.observer.disconnect();
    this.removeListeners();
    this.slot?.remove();
  }
});

export default getViewPlugin;
