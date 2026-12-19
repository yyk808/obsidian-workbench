import { LinkFormatPreset } from "../LinkFormatSettings";
import { NonDestructiveResizePreset } from "../NonDestructiveResizeSettings";
import { PresetUIState } from "../presetUIState";
import { ActivePresetSetting, ConversionPreset, FilenamePreset, FolderPreset, ImageConverterSettings } from "../types";

export type AnyPreset = FolderPreset | FilenamePreset | ConversionPreset | LinkFormatPreset | NonDestructiveResizePreset;

/** One kind of preset, with its own segment in the Drop/paste group. */
export interface PresetCategory {
    setting: ActivePresetSetting;
    uiStateKey: keyof PresetUIState;
    /** The segment's label. */
    name: string;
    /** A short line, shown as the segment's tooltip. */
    summary: string;
    /** The explanation above the category's cards. */
    description: string;
}

export const PRESET_CATEGORIES: readonly PresetCategory[] = [
    {
        setting: "selectedFolderPreset",
        uiStateKey: "folder",
        name: "文件夹",
        summary: "Where images are saved.",
        description: "Define where converted images will be stored. Choose from predefined locations or create custom paths using variables.",
    },
    {
        setting: "selectedFilenamePreset",
        uiStateKey: "filename",
        name: "文件名",
        summary: "How images are named.",
        description: "Control how converted images are named. Use variables like {notename}, {timestamp}, {uuid}, or {MD5:filename} to create unique filenames.",
    },
    {
        setting: "selectedConversionPreset",
        uiStateKey: "conversion",
        name: "格式转换",
        summary: "Output format, quality and size.",
        description: "设置输出格式、质量和实际像素尺寸。链接中的显示宽度请在「尺寸」中调整。",
    },
    {
        setting: "selectedLinkFormatPreset",
        uiStateKey: "linkformat",
        name: "链接格式",
        summary: "How image links are written into notes.",
        description: "Determine how image links are inserted into notes. Choose between Wikilinks and Markdown links, and specify how the file path should be formatted. This allows to use a different link style for images than your vault's default, offering better cross-compatibility with other applications.",
    },
    {
        setting: "selectedResizePreset",
        uiStateKey: "resize",
        name: "尺寸",
        summary: "Display size set in the link, without changing the file.",
        description: "Configure non-destructive resizing options for images directly within the editor. This allows to adjust the display size without altering the original file.",
    },
];

/** The stored presets of one category, as the live array (changes to it change the settings). */
export function getPresets(settings: ImageConverterSettings, activePresetSetting: ActivePresetSetting): AnyPreset[] {
    switch (activePresetSetting) {
        case "selectedFolderPreset":
            return settings.folderPresets;
        case "selectedFilenamePreset":
            return settings.filenamePresets;
        case "selectedConversionPreset":
            return settings.conversionPresets;
        case "selectedLinkFormatPreset":
            return settings.linkFormatSettings.linkFormatPresets;
        case "selectedResizePreset":
            return settings.nonDestructiveResizeSettings.resizePresets;
    }
}

export function getSelectedPresetName(settings: ImageConverterSettings, activePresetSetting: ActivePresetSetting): string | undefined {
    switch (activePresetSetting) {
        case "selectedFolderPreset":
            return settings.selectedFolderPreset;
        case "selectedFilenamePreset":
            return settings.selectedFilenamePreset;
        case "selectedConversionPreset":
            return settings.selectedConversionPreset;
        case "selectedLinkFormatPreset":
            return settings.linkFormatSettings.selectedLinkFormatPreset;
        case "selectedResizePreset":
            return settings.nonDestructiveResizeSettings.selectedResizePreset;
        default:
            return undefined;
    }
}

/** Selects the named preset of one category. */
export function setSelectedPresetName(settings: ImageConverterSettings, activePresetSetting: ActivePresetSetting, name: string): void {
    switch (activePresetSetting) {
        case "selectedFolderPreset":
            settings.selectedFolderPreset = name;
            break;
        case "selectedFilenamePreset":
            settings.selectedFilenamePreset = name;
            break;
        case "selectedConversionPreset":
            settings.selectedConversionPreset = name;
            break;
        case "selectedLinkFormatPreset":
            settings.linkFormatSettings.selectedLinkFormatPreset = name;
            break;
        case "selectedResizePreset":
            settings.nonDestructiveResizeSettings.selectedResizePreset = name;
            break;
    }
}
