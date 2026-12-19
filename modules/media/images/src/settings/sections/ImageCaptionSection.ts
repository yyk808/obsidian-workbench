import { SettingDefinitionGroup } from "obsidian";
import ImageConverterPlugin from "../../main";
import { SettingChangeHandlers, SettingKey, SettingsSection, showReloadNotice } from "../settingsSection";

/** The settings that style captions, so a change to any of them restyles the captions on screen. */
const CAPTION_STYLE_KEYS = [
    "captionAlignment",
    "captionTextTransform",
    "captionFontSize",
    "captionFontWeight",
    "captionColor",
    "captionFontStyle",
    "captionBackgroundColor",
    "captionBorder",
    "captionBorderRadius",
    "captionMarginTop",
    "captionPadding",
] as const satisfies readonly SettingKey[];

/** The "Captions" settings. */
export class ImageCaptionSection implements SettingsSection {
    readonly onChange: SettingChangeHandlers = {
        enableImageCaptions: (enabled) => showReloadNotice("Image captions", enabled),
        // Hides or shows the captions on screen as the list changes, both ways
        skipCaptionExtensions: () => this.plugin.captionManager?.refresh(),
        ...Object.fromEntries(CAPTION_STYLE_KEYS.map((key) => [key, () => this.plugin.captionManager?.applyCaptionStyles()])),
    };

    constructor(private readonly plugin: ImageConverterPlugin) {}

    getDefinition(): SettingDefinitionGroup<SettingKey> {
        const visible = () => this.plugin.settings.enableImageCaptions;
        return {
            type: "group",
            heading: "图注",
            items: [
                {
                    name: "启用图注",
                    control: { type: "toggle", key: "enableImageCaptions" },
                },
                {
                    name: "图注文字对齐",
                    visible,
                    control: {
                        type: "dropdown",
                        key: "captionAlignment",
                        options: { left: "左对齐", center: "居中", right: "右对齐" },
                    },
                },
                {
                    name: "大小写转换",
                    desc: "选择文字大小写形式。",
                    visible,
                    control: {
                        type: "dropdown",
                        key: "captionTextTransform",
                        options: {
                            none: "无",
                            uppercase: "UPPERCASE",
                            lowercase: "lowercase",
                            capitalize: "首字母大写",
                        },
                    },
                },
                {
                    name: "字号",
                    desc: "例如 12px 或 1.2em。",
                    visible,
                    control: { type: "text", key: "captionFontSize" },
                },
                {
                    name: "字重",
                    desc: "例如 normal、bold 或 600。",
                    visible,
                    control: {
                        type: "dropdown",
                        key: "captionFontWeight",
                        options: {
                            normal: "常规",
                            bold: "Bold",
                            300: "Light",
                            400: "Regular",
                            500: "Medium",
                            600: "Semi-bold",
                            700: "Bold",
                        },
                    },
                },
                {
                    name: "文字颜色",
                    desc: "可填颜色名、十六进制颜色或 HSL 值。",
                    visible,
                    control: { type: "text", key: "captionColor" },
                },
                {
                    name: "字体样式",
                    desc: "例如 italic 或 normal。",
                    visible,
                    control: {
                        type: "dropdown",
                        key: "captionFontStyle",
                        options: { italic: "斜体", normal: "常规" },
                    },
                },
                {
                    name: "背景色",
                    desc: "例如 transparent、#f5f5f5 或 rgba 颜色。",
                    visible,
                    control: { type: "text", key: "captionBackgroundColor" },
                },
                {
                    name: "边框",
                    desc: "例如 1px solid gray。",
                    visible,
                    control: { type: "text", key: "captionBorder" },
                },
                {
                    name: "圆角半径",
                    desc: "例如 4px。",
                    visible,
                    control: { type: "text", key: "captionBorderRadius" },
                },
                {
                    name: "上方间距",
                    desc: "图片与图注之间的距离，例如 8px。",
                    visible,
                    control: { type: "text", key: "captionMarginTop" },
                },
                {
                    name: "内边距",
                    desc: "例如 4px 8px。",
                    visible,
                    control: { type: "text", key: "captionPadding" },
                },
                {
                    name: "不显示图注的扩展名",
                    desc: "用英文逗号分隔扩展名，例如 PNG, JPG。",
                    visible,
                    control: { type: "text", key: "skipCaptionExtensions" },
                },
            ],
        };
    }
}
