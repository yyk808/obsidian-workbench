import { SettingDefinitionGroup } from "obsidian";
import { SettingKey, SettingsSection } from "../settingsSection";

/** The settings for every image the plugin processes, however it got there: its metadata. */
export class GeneralSettingsSection implements SettingsSection {
    getDefinition(): SettingDefinitionGroup<SettingKey> {
        return {
            type: "group",
            items: [
                {
                    name: "保留 HDR",
                    desc: "本地保留 HDR 原图。发布时按所选预设的尺寸和质量生成带增益图的 JPEG，并校验图床返回的文件。关闭后按常规格式处理。",
                    aliases: ["Ultra HDR", "Gain Map", "增益图", "PQ", "HLG"],
                    control: { type: "toggle", key: "preserveHDR" },
                },
                {
                    name: "图片元数据",
                    desc: "选择如何处理相机、拍摄日期和 GPS 等 EXIF 信息。适用于转换、压缩、缩放和因节省空间太少而按原格式保存的粘贴图片。跳过或保留的已有原文件不会改变。",
                    control: {
                        type: "dropdown",
                        key: "metadataMode",
                        options: {
                            "keep-all": "全部保留",
                            "strip-location": "仅移除定位信息",
                            "strip-all": "全部移除",
                        },
                    },
                },
            ],
        };
    }
}
