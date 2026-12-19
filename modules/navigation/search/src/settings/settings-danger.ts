import { Notice, Setting } from 'obsidian'
import { K_DISABLE_OMNISEARCH } from '../globals'
import type OmnisearchPlugin from '../main'
import type { OmnisearchSettings } from './utils'
import { htmlDescription, isCacheEnabled, isPluginDisabled, needsARestart, saveSettings } from './utils'

export function injectSettingsDanger(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement
) {
  const database = plugin.database

  new Setting(containerEl).setName("高级与维护").setHeading()

  // Ignore diacritics
  new Setting(containerEl)
    .setName("忽略变音符号")
    .setDesc(
      htmlDescription(`将搜索词中的变音符号归一化，例如 brûlée 可用 brulee 搜索。建议保持开启；更改会清空缓存。${needsARestart}`)
    )
    .addToggle(toggle =>
      toggle.setValue(settings.ignoreDiacritics).onChange(async v => {
        await database.clearCache()
        settings.ignoreDiacritics = v
        await saveSettings(plugin)
      })
    )

  new Setting(containerEl)
    .setName("忽略阿拉伯语附加符号（测试）")
    .addToggle(toggle =>
      toggle.setValue(settings.ignoreArabicDiacritics).onChange(async v => {
        await database.clearCache()
        settings.ignoreArabicDiacritics = v
        await saveSettings(plugin)
      })
    )

  // Disable Omnisearch
  const disableDesc = htmlDescription(`仅在当前设备停用检索。${needsARestart}`)
  new Setting(containerEl)
    .setName("在当前设备停用")
    .setDesc(disableDesc)
    .addToggle(toggle =>
      toggle.setValue(isPluginDisabled(plugin.app)).onChange(async v => {
        if (v) {
          plugin.app.saveLocalStorage(K_DISABLE_OMNISEARCH, '1')
          new Notice("检索已停用，请重启 Obsidian。")
        } else {
          plugin.app.saveLocalStorage(K_DISABLE_OMNISEARCH) // No value = unset
          new Notice("检索已启用，请重启 Obsidian。")
        }
      })
    )

  // Force save cache
  new Setting(containerEl)
    .setName("强制保存缓存")
    .setDesc(
      htmlDescription("默认在无法完成写入时自动关闭缓存。此选项强制写入，可能反复导致应用异常，请仅在排查问题时使用。")
    )
    .addToggle(toggle =>
      toggle.setValue(settings.DANGER_forceSaveCache).onChange(async v => {
        settings.DANGER_forceSaveCache = v
        await saveSettings(plugin)
      })
    )

  // Clear cache data
  if (isCacheEnabled()) {
    new Setting(containerEl)
      .setName("清空缓存")
      .setDesc(
        htmlDescription(`清除全部搜索缓存。结果缺失、过时或不一致时可使用。${needsARestart}`)
      )
      .addButton(btn => {
        btn.setButtonText("清空缓存")
        btn.onClick(async () => {
          await database.clearCache()
        })
      })
  }
}
