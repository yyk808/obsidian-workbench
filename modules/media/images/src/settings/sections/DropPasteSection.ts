import { App, SettingDefinitionGroup } from "obsidian";
import ImageConverterPlugin from "../../main";
import { DEFAULT_SETTINGS } from "../defaults";
import { PRESET_SCOPE } from "../presets/GlobalPresetHeader";
import { PresetViewContext } from "../presets/PresetCategoryView";
import { PresetTabs } from "../presets/PresetTabs";
import { applyGlobalPreset } from "../presets/globalPresets";
import { PRESET_CATEGORIES } from "../presets/presetCategories";
import { SettingChangeHandlers, SettingKey, SettingsSection, SettingsTabActions } from "../settingsSection";

/** The "Drop/paste" settings: the presets a dropped or pasted image gets, and how a drop or paste behaves. */
export class DropPasteSection implements SettingsSection {
    readonly onChange: SettingChangeHandlers = {
        selectedGlobalPreset: (name) => this.applyGlobalPreset(name),
    };

    /** The panel with the global preset and the segmented control over the five categories' cards. */
    private readonly presetTabs: PresetTabs;

    constructor(
        app: App,
        private readonly plugin: ImageConverterPlugin,
        presetViewContext: PresetViewContext,
        private readonly tab: SettingsTabActions
    ) {
        this.presetTabs = new PresetTabs(app, plugin, presetViewContext, tab);
    }

    getDefinition(): SettingDefinitionGroup<SettingKey> {
        const isEnabled = () => this.plugin.settings.enableDropPaste;
        return {
            type: "group",
            heading: "拖放与粘贴",
            items: [
                {
                    // The handlers read it on each drop or paste, so it needs no reload
                    name: "处理拖放和粘贴的图片",
                    desc: "转换、压缩、重命名和保存拖入或粘贴到笔记的图片。",
                    aliases: ["drag and drop", "paste images"],
                    control: { type: "toggle", key: "enableDropPaste" },
                },
                {
                    // The row draws the global preset, the segmented control and the cards; settings search reads these
                    name: "预设",
                    desc: "点击卡片选择导入预设。博客使用上方指定的发布转换预设，编辑该卡片会影响后续发布。",
                    aliases: [
                        "Global preset",
                        "Folder, filename, conversion, link format and resize",
                        ...PRESET_CATEGORIES.map((category) => `${category.name} presets`),
                    ],
                    render: (setting) => this.presetTabs.render(setting),
                },
                {
                    name: "显示处理窗口",
                    desc: "选择拖入或粘贴图片时是否显示处理选项。",
                    visible: isEnabled,
                    control: {
                        type: "dropdown",
                        key: "modalBehavior",
                        options: {
                            always: "总是显示",
                            never: "从不显示",
                            ask: "Ask each time",
                        },
                    },
                },
                {
                    name: "光标位置",
                    desc: "插入图片后将光标放在哪里。",
                    aliases: ["Cursor position after drop/paste"],
                    visible: isEnabled,
                    control: {
                        type: "dropdown",
                        key: "dropPasteCursorLocation",
                        options: {
                            front: "At the front of the link",
                            back: "At the back of the link",
                        },
                    },
                },
                {
                    // Only drop and paste read it: the Convert/compress and Process image windows always show the size
                    name: "显示大小变化",
                    desc: "显示转换前后的图片大小。",
                    aliases: ["Show notification for image size changes", "Space saved notification"],
                    visible: isEnabled,
                    control: { type: "toggle", key: "showSpaceSavedNotification" },
                },
                {
                    name: "始终跳过的文件名",
                    visible: isEnabled,
                    desc: "用英文逗号分隔文件名或匹配规则，符合条件的图片将跳过处理。",
                    control: { type: "textarea", key: "neverProcessFilenames" },
                },
            ],
        };
    }

    /** Selects the five presets the global preset saved, or the defaults for "None". */
    private applyGlobalPreset(name: string): void {
        const { settings } = this.plugin;
        if (name) {
            const selectedPreset = settings.globalPresets.find((presetItem) => presetItem.name === name);
            if (selectedPreset) applyGlobalPreset(settings, selectedPreset);
        } else {
            settings.selectedFolderPreset = DEFAULT_SETTINGS.selectedFolderPreset;
            settings.selectedFilenamePreset = DEFAULT_SETTINGS.selectedFilenamePreset;
            settings.selectedConversionPreset = DEFAULT_SETTINGS.selectedConversionPreset;
            settings.linkFormatSettings.selectedLinkFormatPreset = DEFAULT_SETTINGS.linkFormatSettings.selectedLinkFormatPreset;
            settings.nonDestructiveResizeSettings.selectedResizePreset = DEFAULT_SETTINGS.nonDestructiveResizeSettings.selectedResizePreset;
        }
        // The panel shows the new selections
        this.tab.update();
    }
}
