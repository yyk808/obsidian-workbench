import { MarkdownView, MetadataCache, Notice, Plugin, TFile, Vault, Workspace } from 'obsidian';
import { Extension } from '@codemirror/state';
import isURL from 'validator/lib/isURL';

import './styles/styles.scss';
import IconModal from './modals/IconModal';
import LocalImageModal from './modals/LocalImageModal';
import MetaManager from './MetaManager';
import SettingsTab, { INITIAL_SETTINGS, DEFAULT_VALUES, ISettingsOptions, PartialSettings } from './Settings';
import getPostProcessor from './cm5';
import getViewPlugin from './cm6';
import { bannerDecorFacet, iconDecorFacet } from './cm6/helpers';
import ReadingBanners from './ReadingBanners';

export default class BannersPlugin extends Plugin {
  settings: ISettingsOptions;
  workspace: Workspace;
  vault: Vault;
  metadataCache: MetadataCache;
  extensions: Extension[];
  metaManager: MetaManager;
  readingBanners!: ReadingBanners;

  readonly suiteApi = {
    version: 1,
    getBanner: (path: string, meta: Record<string, unknown>) => this.metaManager.forExport(path, meta)
  };

  holdingDragModKey: boolean

  async onload() {
    console.log('Loading Banners...');

    this.settings = Object.assign({}, INITIAL_SETTINGS, await this.loadData());
    this.workspace = this.app.workspace;
    this.vault = this.app.vault;
    this.metadataCache = this.app.metadataCache;
    this.metaManager = new MetaManager(this);
    this.readingBanners = new ReadingBanners(this);
    this.holdingDragModKey = false;

    this.loadProcessor();
    this.loadExtension();
    this.loadCommands();
    this.loadStyles();
    this.loadListeners();
    this.registerEvent(this.workspace.on('file-open', () => this.readingBanners.schedule()));
    this.registerEvent(this.workspace.on('file-menu', (menu, file) => {
      if (file instanceof TFile && file.extension === 'md') {
        menu.addItem(item => item.setIcon('image').setTitle('选择横幅图片')
          .onClick(() => new LocalImageModal(this, file).open()));
      }
    }));
    this.readingBanners.start();
    this.registerEvent(this.metadataCache.on('changed', () => this.readingBanners.schedule()));

    this.addSettingTab(new SettingsTab(this));

    // Views already render with the registered extension on startup. Forcing a
    // reading-mode rerender here races Obsidian's initial document render.
    this.isDragModHeld();
  }

  async onunload() {
    console.log('Unloading Banners...');

    this.unloadListeners();
    this.readingBanners.stop();
    this.unloadBanners();
    this.unloadStyles();
  }

  loadListeners() {
    // Banner cursor toggling
    window.addEventListener('keydown', this.isDragModHeld);
    window.addEventListener('keyup', this.isDragModHeld);
  }

  loadProcessor() {
    const processor = getPostProcessor(this);
    this.registerMarkdownPostProcessor(processor);
  }

  loadExtension() {
    this.extensions = [
      bannerDecorFacet.of(this.settings),
      iconDecorFacet.of(this.settings),
      getViewPlugin(this)
    ];
    this.registerEditorExtension(this.extensions);
  }

  loadCommands() {
    this.addCommand({
      id: 'banners:addBanner',
      name: '选择或更换横幅图片',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) { return !!file }
        new LocalImageModal(this, file).open();
      }
    });

    this.addCommand({
      id: 'banners:addIcon',
      name: '选择或更换横幅图标',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) { return !!file }
        new IconModal(this, file).open();
      }
    });

    this.addCommand({
      id: 'banners:pasteBanner',
      name: '从剪贴板粘贴横幅图片网址',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) { return !!file }
        this.pasteBanner(file);
      }
    });

    this.addCommand({
      id: 'banners:lockBanner',
      name: '锁定或解锁横幅构图',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) { return !!file && !!this.metaManager.getBannerDataFromFile(file).src }
        this.toggleBannerLock(file);
      }
    })

    this.addCommand({
      id: 'banners:removeBanner',
      name: '移除横幅图片',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) {
          if (!file) { return false }
          return !!this.metaManager.getBannerDataFromFile(file)?.src;
        }
        this.removeBanner(file);
      }
    });

    this.addCommand({
      id: 'banners:removeIcon',
      name: '移除横幅图标',
      checkCallback: (checking) => {
        const file = this.workspace.getActiveFile();
        if (checking) {
          if (!file) { return false }
          return !!this.metaManager.getBannerDataFromFile(file)?.icon;
        }
        this.removeIcon(file);
      }
    });
  }

  loadStyles() {
    document.documentElement.style.setProperty('--banner-height', `${this.getSettingValue('height')}px`);
    document.documentElement.style.setProperty('--banner-internal-embed-height', `${this.getSettingValue('internalEmbedHeight')}px`);
    document.documentElement.style.setProperty('--banner-preview-embed-height', `${this.getSettingValue('previewEmbedHeight')}px`);
  }

  unloadListeners() {
    window.removeEventListener('keydown', this.isDragModHeld);
    window.removeEventListener('keyup', this.isDragModHeld);
  }

  unloadBanners() {
    this.workspace.containerEl
      .querySelectorAll('.obsidian-banner-wrapper')
      .forEach((wrapper) => {
        wrapper.querySelector('.obsidian-banner')?.remove();
        wrapper.querySelector('.obsidian-banner-icon')?.remove();
        wrapper.removeClasses(['obsidian-banner-wrapper', 'has-banner-icon']);
      });
  }

  unloadStyles() {
    document.documentElement.style.removeProperty('--banner-height');
    document.documentElement.style.removeProperty('--banner-internal-embed-height');
    document.documentElement.style.removeProperty('--banner-preview-embed-height');
  }

  // Helper to check if the drag modifier key is being held down or not, if specified
  isDragModHeld = (e?: KeyboardEvent) => {
    let ret: boolean;
    if (e) {
      switch (this.settings.bannerDragModifier) {
        case 'alt': ret = e.altKey; break;
        case 'ctrl': ret = e.ctrlKey; break;
        case 'meta': ret = e.metaKey; break;
        case 'shift': ret = e.shiftKey; break;
        default: ret = true;
      }
    } else {
      ret = (this.settings.bannerDragModifier === 'none');
    }
    this.holdingDragModKey = ret;
    this.toggleBannerCursor(ret);
  }

  // Helper to refresh views
  refreshViews() {
    // Reconfigure CM6 extensions and update Live Preview views
    this.extensions[0] = bannerDecorFacet.of(this.settings);
    this.extensions[1] = iconDecorFacet.of(this.settings);
    this.workspace.updateOptions();
    this.readingBanners.schedule();

    // Rerender Reading views
    this.workspace.getLeavesOfType('markdown').forEach((leaf) => {
      const view = leaf.view as MarkdownView;
      if (view.file && view.getMode?.() === 'preview') {
        view.previewMode.rerender(true);
      }
    });

    // Refresh banners' drag state
    this.isDragModHeld();
  }

  // Helper to use clipboard for banner
  async pasteBanner(file: TFile) {
    const clipboard = await navigator.clipboard.readText();
    if (!isURL(clipboard)) {
      new Notice('请先复制图片网址。');
    } else {
      await this.metaManager.upsertBannerData(file, { src: clipboard });
      new Notice('已更换横幅图片');
    }
  }

  // Helper to apply grab cursor for banner images
  // TODO: This feels fragile, perhaps look for a better way
  toggleBannerCursor = (val: boolean) => {
    document.querySelectorAll('.obsidian-banner.can-adjust').forEach((el) => el.toggleClass('draggable', val));
  }

  // Helper to toggle banner position locking
  async toggleBannerLock(file: TFile) {
    const { lock = false } = this.metaManager.getBannerDataFromFile(file);
    if (lock) {
      await this.metaManager.upsertBannerData(file, { lock: false });
      new Notice(`横幅已解锁`);
    } else {
      await this.metaManager.upsertBannerData(file, { lock: true });
      new Notice(`横幅已锁定`);
    }
  }

  // Helper to remove banner
  async removeBanner(file: TFile) {
    await this.metaManager.upsertBannerData(file, { src: '' });
    new Notice(`已移除横幅图片`);
  }

  // Helper to remove banner icon
  async removeIcon(file: TFile) {
    await this.metaManager.upsertBannerData(file, { icon: '' });
    new Notice(`已移除横幅图标`);
  }

  // Helper to get setting value (or the default setting value if not set)
  getSettingValue<K extends keyof ISettingsOptions>(key: K): PartialSettings[K] {
    return this.settings[key] ?? DEFAULT_VALUES[key];
  }
}
