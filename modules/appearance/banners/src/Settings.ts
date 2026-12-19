import { PluginSettingTab, Setting } from 'obsidian';

import BannersPlugin from './main';

type StyleOption = 'solid' | 'gradient';
export type BannerDragModOption = 'none' | 'shift' | 'ctrl' | 'alt' | 'meta';
type IconHorizontalOption = 'left' | 'center' | 'right' | 'custom';
type IconVerticalOption = 'above' | 'center' | 'below' | 'custom';

export interface ISettingsOptions {
  height: number,
  style: StyleOption,
  showInInternalEmbed: boolean,
  internalEmbedHeight: number,
  showInPreviewEmbed: boolean,
  previewEmbedHeight: number,
  frontmatterField: string,
  bannerDragModifier: BannerDragModOption,
  iconHorizontalAlignment: IconHorizontalOption,
  iconHorizontalTransform: string,
  iconVerticalAlignment: IconVerticalOption,
  iconVerticalTransform: string,
  useTwemoji: boolean,
  showPreviewInLocalModal: boolean,
  localSuggestionsLimit: number,
  bannersFolder: string,
  allowMobileDrag: boolean
};
export type PartialSettings = Partial<ISettingsOptions>;

interface ISaveOptions {
  reloadSettings?: boolean,
  refreshViews?: boolean
}

export const INITIAL_SETTINGS: ISettingsOptions = {
  height: null,
  style: 'solid',
  showInInternalEmbed: true,
  internalEmbedHeight: null,
  showInPreviewEmbed: true,
  previewEmbedHeight: null,
  frontmatterField: null,
  bannerDragModifier: 'none',
  iconHorizontalAlignment: 'left',
  iconHorizontalTransform: null,
  iconVerticalAlignment: 'center',
  iconVerticalTransform: null,
  useTwemoji: true,
  showPreviewInLocalModal: true,
  localSuggestionsLimit: null,
  bannersFolder: null,
  allowMobileDrag: false
};

export const DEFAULT_VALUES: PartialSettings = {
  height: 250,
  internalEmbedHeight: 200,
  previewEmbedHeight: 120,
  frontmatterField: 'banner',
  iconHorizontalTransform: '0px',
  iconVerticalTransform: '0px',
  localSuggestionsLimit: 10,
  bannersFolder: '/'
};

const STYLE_OPTIONS: Record<StyleOption, string> = {
  solid: "纯色",
  gradient: "渐变"
};

const BANNER_DRAG_MOD_OPTIONS: Record<BannerDragModOption, string> = {
  none: "无",
  shift: '⇧ Shift',
  ctrl: '⌃ Ctrl',
  alt: '⎇ Alt',
  meta: '⌘ Meta'
}

const ICON_HORIZONTAL_OPTIONS: Record<IconHorizontalOption, string> = {
  left: "靠左",
  center: "居中",
  right: "靠右",
  custom: "自定义"
};

const ICON_VERTICAL_OPTIONS: Record<IconVerticalOption, string> = {
  above: "上方",
  center: "居中",
  below: "下方",
  custom: "自定义"
};

export default class SettingsTab extends PluginSettingTab {
  plugin: BannersPlugin;

  constructor(plugin: BannersPlugin) {
    super(plugin.app, plugin);
    this.plugin = plugin;
    this.containerEl.addClass('banner-settings');
  }

  async saveSettings(changed: PartialSettings, options: ISaveOptions = {}) {
    this.plugin.settings = { ...this.plugin.settings, ...changed };
    await this.plugin.saveData(this.plugin.settings);
    this.plugin.loadStyles();

    const { refreshViews, reloadSettings } = options;
    if (reloadSettings) { this.display() }
    if (refreshViews) { this.plugin.refreshViews() }
  }

  display() {
    const { containerEl } = this;
    const {
      height,
      style,
      showInInternalEmbed,
      internalEmbedHeight,
      showInPreviewEmbed,
      previewEmbedHeight,
      frontmatterField,
      bannerDragModifier,
      iconHorizontalAlignment,
      iconHorizontalTransform,
      iconVerticalAlignment,
      iconVerticalTransform,
      useTwemoji,
      showPreviewInLocalModal,
      localSuggestionsLimit,
      bannersFolder,
      allowMobileDrag
    } = this.plugin.settings;
    containerEl.empty();

    this.createHeader(
      "横幅显示",
      "为笔记设置横幅图片及显示方式。"
    );

    // Banner height
    new Setting(containerEl)
      .setName("横幅高度")
      .setDesc("设置横幅高度，单位为像素。")
      .addText(text => {
        text.inputEl.type = 'number';
        text.setValue(`${height}`);
        text.setPlaceholder(`${DEFAULT_VALUES.height}`);
        text.onChange(async (val) => this.saveSettings({ height: val ? parseInt(val) : null }));
      });

    // Banner style
    new Setting(containerEl)
      .setName("横幅样式")
      .setDesc("所有横幅共用的显示样式。")
      .addDropdown(dropdown => dropdown
        .addOptions(STYLE_OPTIONS)
        .setValue(style)
        .onChange(async (val: StyleOption) => this.saveSettings({ style: val }, { refreshViews: true })));

    // Show banner in internal embed
    new Setting(containerEl)
      .setName("嵌入笔记中显示横幅")
      .setDesc(createFragment(frag => {
        frag.appendText("在通过 ");
        frag.createEl('code', { text: '![[file]]' });
        frag.appendText(" 嵌入的笔记中显示横幅。");
      }))
      .addToggle(toggle => toggle
        .setValue(showInInternalEmbed)
        .onChange(async (val) => this.saveSettings({ showInInternalEmbed: val }, { reloadSettings: true, refreshViews: true })));

    // Internal embed banner height
    if (this.plugin.settings.showInInternalEmbed) {
      new Setting(containerEl)
        .setName("嵌入横幅高度")
        .setDesc("设置嵌入笔记中的横幅高度。")
        .addText(text => {
          text.inputEl.type = 'number';
          text.setValue(`${internalEmbedHeight}`);
          text.setPlaceholder(`${DEFAULT_VALUES.internalEmbedHeight}`);
          text.onChange(async (val) => this.saveSettings({ internalEmbedHeight: val ? parseInt(val) : null }));
        });
    }

    // Show banner in preview embed
    new Setting(containerEl)
      .setName("页面预览中显示横幅")
      .setDesc(createFragment(frag => {
        frag.appendText("在核心插件“");
        frag.createEl('span', { text: "页面预览", attr: { style: 'color: --var(text-normal)' }});
        frag.appendText("”弹出的预览中显示横幅。")
      }))
      .addToggle(toggle => toggle
        .setValue(showInPreviewEmbed)
        .onChange(async (val) => this.saveSettings({ showInPreviewEmbed: val }, { reloadSettings: true })));

    // Preview embed banner height
    if (this.plugin.settings.showInPreviewEmbed) {
      new Setting(containerEl)
        .setName("预览横幅高度")
        .setDesc("设置页面预览中的横幅高度。")
        .addText(text => {
          text.inputEl.type = 'number';
          text.setValue(`${previewEmbedHeight}`);
          text.setPlaceholder(`${DEFAULT_VALUES.previewEmbedHeight}`);
          text.onChange(async (val) => this.saveSettings({ previewEmbedHeight: val ? parseInt(val) : null }));
        });
    }

    // Customizable banner metadata fields
    new Setting(containerEl)
      .setName("笔记属性字段名")
      .setDesc(createFragment(frag => {
        frag.appendText("指定用于存放横幅信息的笔记属性字段。");
        frag.createEl('br');
        frag.appendText("例如，默认值 ");
        frag.createEl('code', { text: DEFAULT_VALUES.frontmatterField });
        frag.appendText(" 对应字段 ");
        frag.createEl('code', { text: DEFAULT_VALUES.frontmatterField });
        frag.appendText(', ');
        frag.createEl('code', { text: `${DEFAULT_VALUES.frontmatterField}_x` });
        frag.appendText(', ');
        frag.createEl('code', { text: `${DEFAULT_VALUES.frontmatterField}_y` });
        frag.appendText(" 等。");
      }))
      .addText(text => text
        .setValue(frontmatterField)
        .setPlaceholder(DEFAULT_VALUES.frontmatterField)
        .onChange(async (val) => this.saveSettings({ frontmatterField: val || null }, { refreshViews: true })));

    // Banner drag modifier key
    new Setting(containerEl)
      .setName("拖动横幅时的辅助键")
      .setDesc(createFragment(frag => {
        frag.appendText("拖动横幅时需要按住的辅助键。");
        frag.createEl('br');
        frag.appendText("例如设为 ");
        frag.createEl('b', { text: '⇧ Shift' });
        frag.appendText(" 时，必须按住 Shift 才能拖动横幅，减少误操作。");
      }))
      .addDropdown(dropdown => dropdown
        .addOptions(BANNER_DRAG_MOD_OPTIONS)
        .setValue(bannerDragModifier)
        .onChange(async (val: BannerDragModOption) => {
          await this.saveSettings({ bannerDragModifier: val }, { refreshViews: true });
          this.plugin.toggleBannerCursor(val === 'none');
        }));

    this.createHeader(
      "横幅图标",
      "为笔记添加一个易于辨认的图标。"
    );

    // Horizontal icon alignment
    const settingHIA = new Setting(containerEl)
      .setName("水平对齐")
      .setDesc(createFragment(frag => {
        frag.appendText("设置图标的水平位置。");
        frag.createEl('br');;
        frag.appendText("选择“");
        frag.createEl('b', { text: "自定义" });
        frag.appendText("”后，可设置相对笔记左侧的偏移量，支持任意有效的 ");
        frag.createEl('a', { text: "CSS 长度值", href: 'https://developer.mozilla.org/en-US/docs/Learn/CSS/Building_blocks/Values_and_units#lengths' });
        frag.appendText("，例如 ");
        frag.createEl('code', { text: '10px' });
        frag.appendText(', ');
        frag.createEl('code', { text: '-30%' });
        frag.appendText(', ');
        frag.createEl('code', { text: 'calc(1em + 10px)' });
        frag.appendText(" 等。");
      }));
    if (iconHorizontalAlignment === 'custom') {
      settingHIA.addText(text => text
        .setValue(iconHorizontalTransform)
        .setPlaceholder(DEFAULT_VALUES.iconHorizontalTransform)
        .onChange(async (val) => this.saveSettings({ iconHorizontalTransform: val || null }, { refreshViews: true })));
    }
    settingHIA.addDropdown(dd => dd
      .addOptions(ICON_HORIZONTAL_OPTIONS)
      .setValue(iconHorizontalAlignment)
      .onChange(async (val: IconHorizontalOption) => this.saveSettings({ iconHorizontalAlignment: val }, { reloadSettings: true, refreshViews: true })));

    // Vertical icon alignment
    const settingVIA = new Setting(containerEl)
      .setName("垂直对齐")
      .setDesc(createFragment(frag => {
        frag.appendText("设置图标相对横幅的垂直位置。");
        frag.createEl('br');;
        frag.appendText("选择“");
        frag.createEl('b', { text: "自定义" });
        frag.appendText("”后，可设置相对横幅底边中心的偏移量，格式与上方相同。");
      }));
    if (iconVerticalAlignment === 'custom') {
      settingVIA.addText(text => text
        .setValue(iconVerticalTransform)
        .setPlaceholder(DEFAULT_VALUES.iconVerticalTransform)
        .onChange(async (val) => this.saveSettings({ iconVerticalTransform: val || null }, { refreshViews: true })));
    }
    settingVIA.addDropdown(dd => dd
      .addOptions(ICON_VERTICAL_OPTIONS)
      .setValue(iconVerticalAlignment)
      .onChange(async (val: IconVerticalOption) => this.saveSettings({ iconVerticalAlignment: val }, { reloadSettings: true, refreshViews: true })));

    new Setting(containerEl)
      .setName("使用 Twemoji 表情")
      .setDesc(createFragment(frag => {
        frag.appendText("使用 Twemoji 图标获得更一致的表情显示效果。");
        frag.createEl('b', { text: "提示：" })
        frag.appendText("仅影响图标选择器和阅读视图中的横幅图标。");
      }))
      .addToggle(toggle => toggle
        .setValue(useTwemoji)
        .onChange(async (val) => this.saveSettings({ useTwemoji: val }, { refreshViews: true })));

    this.createHeader(
      "本地图片选择",
      "用于“添加或更换本地横幅图片”命令的图片选择器。"
    );

    // Show preview images in local image modal
    new Setting(containerEl)
      .setName("显示图片预览")
      .setDesc("在搜索结果中显示图片缩略图。")
      .addToggle(toggle => toggle
        .setValue(showPreviewInLocalModal)
        .onChange(async (val) => this.saveSettings({ showPreviewInLocalModal: val })));

    // Limit of suggestions in local image modal
    new Setting(containerEl)
      .setName("建议数量上限")
      .setDesc(createFragment(frag => {
        frag.appendText("搜索本地图片时最多显示的建议数量。");
        frag.createEl('br');
        frag.createEl('b', { text: "提示："});
        frag.appendText("开启“");
        frag.createEl('span', { text: "显示图片预览", attr: { style: 'color: var(--text-normal)' } });
        frag.appendText("”时，数量过多可能影响响应速度。");
      }))
      .addText(text => {
        text.inputEl.type = 'number';
        text.setValue(`${localSuggestionsLimit}`);
        text.setPlaceholder(`${DEFAULT_VALUES.localSuggestionsLimit}`);
        text.onChange(async (val) => this.saveSettings({ localSuggestionsLimit: val ? parseInt(val) : null }));
      });

    // Search in a specific folder for banners
    new Setting(containerEl)
      .setName("横幅图片文件夹")
      .setDesc(createFragment(frag => {
        frag.appendText("仅在指定文件夹中搜索横幅图片。");
        frag.createEl('br');
        frag.appendText("留空时搜索整个仓库。");
      }))
      .addText(text => text
        .setValue(bannersFolder)
        .setPlaceholder(DEFAULT_VALUES.bannersFolder)
        .onChange(async (val) => this.saveSettings({ bannersFolder: val || null } )));

    this.createHeader(
      "实验功能",
      "这些功能可能需要进一步调整。"
    );

    // Drag banners in mobile
    new Setting(containerEl)
      .setName("允许在移动端拖动")
      .setDesc(createFragment(frag => {
        frag.appendText("在移动设备上拖动横幅以调整位置。");
        frag.createEl('br');
        frag.createEl('b', { text: "提示：" });
        frag.appendText("可能需要重新加载应用才能生效。");
      }))
      .addToggle(toggle => toggle
        .setValue(allowMobileDrag)
        .onChange(async (val) => this.saveSettings({ allowMobileDrag: val }, { refreshViews: true })));
  }

  private createHeader(text: string, desc: string = null) {
    const header = this.containerEl.createDiv({ cls: 'setting-item setting-item-heading banner-setting-header' });
    header.createEl('p', { text, cls: 'banner-setting-header-title' });
    if (desc) {
      header.createEl('p', { text: desc, cls: 'banner-setting-header-description' });
    }
  }
}
