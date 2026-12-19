import { Notice, SettingDefinitionGroup } from "obsidian";
import ImageConverterPlugin from "../../main";
import { SettingChangeHandlers, SettingKey, SettingsSection, showReloadNotice } from "../settingsSection";

/** The "Drag & scroll resize" settings. */
export class ImageDragResizeSection implements SettingsSection {
    readonly onChange: SettingChangeHandlers = {
        isImageResizeEnbaled: (enabled) => showReloadNotice("Image resizing", enabled),
        disableObsidianImageSelectionOnClick: (disabled) => {
            new Notice(
                disabled
                    ? "Obsidian image selection disabled. Reload Obsidian to see changes."
                    : "Obsidian image selection enabled. Reload Obsidian to see changes.",
                5000
            );
        },
    };

    constructor(private readonly plugin: ImageConverterPlugin) {}

    getDefinition(): SettingDefinitionGroup<SettingKey> {
        const isEnabled = () => this.plugin.settings.isImageResizeEnbaled;
        return {
            type: "group",
            heading: "拖拽与滚轮缩放",
            items: [
                {
                    name: "启用拖拽与滚轮缩放",
                    control: { type: "toggle", key: "isImageResizeEnbaled" },
                },
                {
                    name: "拖拽缩放",
                    desc: "拖动图片边缘调整显示尺寸。",
                    visible: isEnabled,
                    control: { type: "toggle", key: "isDragResizeEnabled" },
                },
                {
                    name: "拖拽时锁定宽高比",
                    desc: "保持原始比例，避免图片变形。",
                    visible: () => isEnabled() && this.plugin.settings.isDragResizeEnabled,
                    control: { type: "toggle", key: "isDragAspectRatioLocked" },
                },
                {
                    name: "允许滚轮缩放",
                    desc: "用滚轮调整显示尺寸。",
                    visible: isEnabled,
                    control: { type: "toggle", key: "isScrollResizeEnabled" },
                },
                {
                    name: "滚轮缩放组合键",
                    desc: "缩放时需要按住的按键。",
                    visible: () => isEnabled() && this.plugin.settings.isScrollResizeEnabled,
                    control: {
                        type: "dropdown",
                        key: "scrollwheelModifier",
                        options: {
                            None: "无",
                            Shift: "Shift",
                            Control: "Control",
                            Alt: "Alt",
                            Meta: "Meta",
                        },
                    },
                },
                {
                    name: "滚轮灵敏度",
                    desc: "可选范围为 0.01 至 1.0。",
                    visible: () => isEnabled() && this.plugin.settings.isScrollResizeEnabled,
                    control: { type: "slider", key: "resizeSensitivity", min: 0.01, max: 1, step: 0.01 },
                },
                {
                    name: "点击图片时隐藏原生选中框",
                    desc: "在实时预览中显示图片链接，保留编辑焦点，隐藏原生选框和工具按钮。光标遵循拖放与粘贴设置。",
                    visible: isEnabled,
                    control: { type: "toggle", key: "disableObsidianImageSelectionOnClick" },
                },
                {
                    name: "缩放时光标位置",
                    desc: "选择缩放后光标的位置。尝试保持原位时，结束拖拽的光标若仍在图片上，可能会选中图片链接。",
                    visible: isEnabled,
                    control: {
                        type: "dropdown",
                        key: "resizeCursorLocation",
                        options: {
                            front: "At the front of the link",
                            back: "At the back of the link",
                            below: "1 Line below the image",
                            none: "Don't move Cursor",
                        },
                    },
                },
                {
                    name: "阅读模式允许缩放",
                    desc: "仅改变阅读模式中的显示尺寸，原图不变。",
                    visible: isEnabled,
                    control: { type: "toggle", key: "isResizeInReadingModeEnabled" },
                },
            ],
        };
    }
}
