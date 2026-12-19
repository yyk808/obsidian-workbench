import { Platform, Setting } from 'obsidian'
import type OmnisearchPlugin from '../main'
import type { OmnisearchSettings } from './utils'
import { htmlDescription, saveSettings } from './utils'

export function injectSettingsHttp(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement
) {
  if (!Platform.isMobile) {
    new Setting(containerEl)
      .setName("HTTP 接口")
      .setHeading()
      .setDesc(
        htmlDescription(
          "允许通过本地 HTTP 接口调用搜索。"
        )
      )

    new Setting(containerEl)
      .setName("启用 HTTP 服务")
      .addToggle(toggle =>
        toggle.setValue(settings.httpApiEnabled).onChange(async v => {
          settings.httpApiEnabled = v
          if (v) {
            plugin.apiHttpServer?.listen(settings.httpApiPort)
          } else {
            plugin.apiHttpServer?.close()
          }
          await saveSettings(plugin)
        })
      )

    new Setting(containerEl).setName("HTTP 端口").addText(component => {
      component
        .setValue(settings.httpApiPort)
        .setPlaceholder('51361')
        .onChange(async v => {
          if (parseInt(v) > 65535) {
            v = settings.httpApiPort
            component.setValue(settings.httpApiPort)
          }
          settings.httpApiPort = v
          if (settings.httpApiEnabled) {
            plugin.apiHttpServer?.close()
            plugin.apiHttpServer?.listen(settings.httpApiPort)
          }
          await saveSettings(plugin)
        })
    })

    new Setting(containerEl)
      .setName("服务启动时通知")
      .setDesc(
        "启动 Obsidian 并开启 HTTP 服务时显示通知。"
      )
      .addToggle(toggle =>
        toggle.setValue(settings.httpApiNotice).onChange(async v => {
          settings.httpApiNotice = v
          await saveSettings(plugin)
        })
      )
  }
}
