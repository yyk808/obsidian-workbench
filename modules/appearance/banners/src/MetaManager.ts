import { Notice, TFile } from 'obsidian';
import type BannersPlugin from './main';
import type { Crop } from './Crop';
import { bannerFromFrontmatter, bannerZoom, type BannerData } from '../../../../src/banner';

export interface BannerLayout extends Crop {
  icon: string;
  lock: boolean;
}
export interface IBannerMetadata extends BannerLayout { src: string }

const defaults: BannerLayout = { x: 0.5, y: 0.5, zoom: 1, icon: '', lock: false };

export default class MetaManager {
  readonly changes = new EventTarget();

  constructor(private plugin: BannersPlugin) {
    const vault = plugin.vault;
    plugin.registerEvent(vault.on('rename', (file, old) => this.move(old, file.path)));
    plugin.registerEvent(vault.on('delete', file => this.move(file.path)));
  }

  private move(old: string, next?: string) {
    const layouts = this.plugin.settings.layouts;
    if (!layouts) return;
    let changed = false;
    for (const path of Object.keys(layouts)) {
      if (path !== old && !path.startsWith(old + '/')) continue;
      if (next) layouts[next + path.slice(old.length)] = layouts[path];
      delete layouts[path];
      changed = true;
    }
    if (changed) void this.persist().catch(error => new Notice(String(error)));
  }

  private async persist() {
    await this.plugin.saveData(this.plugin.settings);
    this.changes.dispatchEvent(new Event('change'));
    this.plugin.readingBanners.schedule();
  }

  getBannerData(frontmatter: Record<string, unknown> = {}, path: string): IBannerMetadata {
    const key = this.plugin.getSettingValue('frontmatterField');
    const legacy = bannerFromFrontmatter({
      banner: frontmatter[key], banner_x: frontmatter[key + '_x'], banner_y: frontmatter[key + '_y'],
      banner_zoom: frontmatter[key + '_zoom']
    });
    const layout = this.plugin.settings.layouts?.[path];
    const icon = layout?.icon ?? frontmatter[key + '_icon'];
    const lock = layout?.lock ?? frontmatter[key + '_lock'];
    return {
      src: legacy?.source ?? '',
      x: layout?.x ?? legacy?.x ?? defaults.x,
      y: layout?.y ?? legacy?.y ?? defaults.y,
      zoom: bannerZoom(layout?.zoom ?? legacy?.zoom),
      icon: typeof icon === 'string' ? icon.trim() : '',
      lock: lock === true || lock === 'true'
    };
  }

  forExport(path: string, frontmatter: Record<string, unknown>): BannerData | null {
    const { src, x, y, zoom, icon } = this.getBannerData(frontmatter, path);
    return src ? { source: src, x, y, ...(zoom > 1 && { zoom }), ...(icon && { icon }) } : null;
  }

  getBannerDataFromFile(file: TFile): IBannerMetadata {
    return this.getBannerData(this.plugin.metadataCache.getFileCache(file)?.frontmatter, file.path);
  }

  // Only selecting/removing a source or retiring legacy fields touches the note.
  async upsertBannerData(file: TFile, patch: Partial<IBannerMetadata>) {
    const key = this.plugin.getSettingValue('frontmatterField');
    const meta = this.plugin.metadataCache.getFileCache(file)?.frontmatter ?? {};
    const before = this.getBannerData(meta, file.path);
    const replace = patch.src !== undefined && patch.src !== before.src;
    const { src, ...layout } = { ...before, ...(replace && { ...defaults, icon: before.icon }), ...patch };
    const legacy = ['x', 'y', 'zoom', 'icon', 'lock'].map(k => key + '_' + k);
    const migrate = legacy.some(k => Object.hasOwn(meta, k));
    const layouts = this.plugin.settings.layouts ??= {};
    const previous = layouts[file.path];
    const clear = Object.entries(defaults).every(([k, v]) => layout[k as keyof BannerLayout] === v);
    if (clear && !migrate) delete layouts[file.path];
    else layouts[file.path] = layout;
    try {
      // Save first, so a failed settings write never removes the original coordinates.
      if (previous || !clear || migrate) await this.persist();
      if (replace || migrate) {
        await this.plugin.app.fileManager.processFrontMatter(file, fm => {
          if (replace) {
            if (src) fm[key] = src;
            else delete fm[key];
          }
          for (const field of legacy) delete fm[field];
        });
      }
    } catch (error) {
      if (previous) layouts[file.path] = previous;
      else delete layouts[file.path];
      await this.persist();
      throw error;
    }
  }
}
