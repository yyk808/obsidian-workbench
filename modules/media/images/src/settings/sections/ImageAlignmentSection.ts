import { SettingDefinitionGroup } from "obsidian";
import ImageConverterPlugin from "../../main";
import { SettingChangeHandlers, SettingKey, SettingsSection, showReloadNotice } from "../settingsSection";

const MINUTE_MS = 60 * 1000;

/** The "Image alignment" settings. */
export class ImageAlignmentSection implements SettingsSection {
    readonly onChange: SettingChangeHandlers = {
        isImageAlignmentEnabled: (enabled) => showReloadNotice("Image alignment", enabled),
        imageAlignmentCacheLocation: () => {
            this.plugin.ImageAlignmentManager?.updateCacheFilePath();
            void this.plugin.ImageAlignmentManager?.loadCache();
        },
    };

    constructor(private readonly plugin: ImageConverterPlugin) {}

    getDefinition(): SettingDefinitionGroup<SettingKey> {
        const isEnabled = () => this.plugin.settings.isImageAlignmentEnabled;
        return {
            type: "group",
            heading: "图片对齐",
            items: [
                {
                    name: "启用图片对齐",
                    control: { type: "toggle", key: "isImageAlignmentEnabled" },
                },
                {
                    name: "新图片的默认对齐方式",
                    desc: "插入新图片时自动应用，选择无可关闭。",
                    visible: isEnabled,
                    control: {
                        type: "dropdown",
                        key: "imageAlignmentDefaultAlignment",
                        options: {
                            none: "无",
                            left: "左对齐",
                            center: "居中",
                            right: "右对齐",
                        },
                    },
                },
                {
                    name: "对齐缓存位置",
                    desc: "选择对齐缓存的位置，修改后需要重启应用。",
                    visible: isEnabled,
                    control: {
                        type: "dropdown",
                        key: "imageAlignmentCacheLocation",
                        options: {
                            config: "Within config folder (syncable)",
                            plugin: "Within plugin folder (not syncable)",
                        },
                    },
                },
                {
                    name: "对齐缓存清理间隔",
                    desc: "定期清理失效的缓存条目，单位为分钟。",
                    visible: isEnabled,
                    // Stored in milliseconds but chosen in minutes, so not a plain slider control
                    render: (setting) => {
                        setting.addSlider((slider) => slider
                            .setLimits(0, 120, 5)
                            .setValue(this.plugin.settings.imageAlignmentCacheCleanupInterval / MINUTE_MS)
                            .onChange(async (minutes) => {
                                this.plugin.settings.imageAlignmentCacheCleanupInterval = minutes * MINUTE_MS;
                                await this.plugin.saveSettings();
                                this.plugin.ImageAlignmentManager?.scheduleCacheCleanup();
                            }));
                    },
                },
            ],
        };
    }
}
