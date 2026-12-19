import { Setting, SliderComponent } from 'obsidian'
import { RecencyCutoff } from '../globals'
import type OmnisearchPlugin from '../main'
import { getDefaultSettings } from './index'
import type { OmnisearchSettings, WeightingSettings } from './utils'
import { saveSettings } from './utils'

export function injectSettingsWeighting(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement,
  refreshDisplay: () => void
) {
  function weightSlider(
    cb: SliderComponent,
    key: keyof WeightingSettings
  ): void {
    cb.setLimits(1, 10, 0.5)
      .setValue(settings[key])
      .setDynamicTooltip()
      .onChange(async v => {
        settings[key] = v
        await saveSettings(plugin)
      })
  }

  const defaultSettings = getDefaultSettings(plugin.app)

  new Setting(containerEl).setName("结果排序").setHeading()

  new Setting(containerEl)
    .setName(
      `文件名与别名（默认：${defaultSettings.weightBasename})`
    )
    .addSlider(cb => weightSlider(cb, 'weightBasename'))

  new Setting(containerEl)
    .setName(`文件夹路径（默认：${defaultSettings.weightDirectory})`)
    .addSlider(cb => weightSlider(cb, 'weightDirectory'))

  new Setting(containerEl)
    .setName(`一级标题（默认：${defaultSettings.weightH1})`)
    .addSlider(cb => weightSlider(cb, 'weightH1'))

  new Setting(containerEl)
    .setName(`二级标题（默认：${defaultSettings.weightH2})`)
    .addSlider(cb => weightSlider(cb, 'weightH2'))

  new Setting(containerEl)
    .setName(`三级标题（默认：${defaultSettings.weightH3})`)
    .addSlider(cb => weightSlider(cb, 'weightH3'))

  new Setting(containerEl)
    .setName(`标签（默认：${defaultSettings.weightUnmarkedTags})`)
    .addSlider(cb => weightSlider(cb, 'weightUnmarkedTags'))

  new Setting(containerEl)
    .setName("自定义属性权重")
    .setDesc(
      "为 keywords 等笔记属性设置搜索权重，小于 1 会降低排名。"
    )

  for (let i = 0; i < settings.weightCustomProperties.length; i++) {
    const item = settings.weightCustomProperties[i]
    const el = new Setting(containerEl).setName((i + 1).toString() + '.')
    el.settingEl.style.paddingLeft = '2em'

    // TODO: add autocompletion from app.metadataCache.getAllPropertyInfos()
    el.addText(text => {
      text
        .setPlaceholder("属性名称")
        .setValue(item.name)
        .onChange(async v => {
          item.name = v
          await saveSettings(plugin)
        })
    })
      .addSlider(cb => {
        cb.setLimits(0.1, 5, 0.1)
          .setValue(item.weight)
          .setDynamicTooltip()
          .onChange(async v => {
            item.weight = v
            await saveSettings(plugin)
          })
      })
      // Remove the tag
      .addButton(btn => {
        btn.setButtonText("移除")
        btn.onClick(async () => {
          settings.weightCustomProperties.splice(i, 1)
          await saveSettings(plugin)
          refreshDisplay()
        })
      })
  }

  // Add a new custom tag
  new Setting(containerEl).addButton(btn => {
    btn.setButtonText("添加属性")
    btn.onClick(_cb => {
      settings.weightCustomProperties.push({ name: '', weight: 1 })
      refreshDisplay()
    })
  })

  new Setting(containerEl)
    .setName("优先显示近期修改（实验）")
    .setDesc(
      "提高指定时间范围内修改过的文件的排名。"
    )
    .addDropdown(dropdown =>
      dropdown
        .addOptions({
          [RecencyCutoff.Disabled]: "关闭",
          [RecencyCutoff.Day]: "24 小时",
          [RecencyCutoff.Week]: "7 天",
          [RecencyCutoff.Month]: "30 天",
        })
        .setValue(settings.recencyBoost)
        .onChange(async v => {
          settings.recencyBoost = v as RecencyCutoff
          await saveSettings(plugin)
        })
    )
}
