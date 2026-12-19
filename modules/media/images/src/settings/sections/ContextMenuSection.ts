import { SettingDefinitionGroup } from "obsidian";
import { SettingChangeHandlers, SettingKey, SettingsSection, showReloadNotice } from "../settingsSection";

/** The "Right-click menu" settings. */
export class ContextMenuSection implements SettingsSection {
    readonly onChange: SettingChangeHandlers = {
        enableContextMenu: (enabled) => showReloadNotice("Context menu", enabled),
    };

    getDefinition(): SettingDefinitionGroup<SettingKey> {
        return {
            type: "group",
            heading: "右键菜单",
            items: [
                {
                    name: "启用图片右键菜单",
                    desc: "右键点击图片可以转换、裁剪、标注、复制、删除或用其他应用打开。",
                    aliases: ["context menu"],
                    control: { type: "toggle", key: "enableContextMenu" },
                },
            ],
        };
    }
}
