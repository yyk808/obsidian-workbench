import { Setting } from 'obsidian'
import { showExcerpt } from '.'
import type OmnisearchPlugin from '../main'
import type { OmnisearchSettings } from './utils'
import { htmlDescription, saveSettings } from './utils'

export function injectSettingsUserInterface(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement
) {
  new Setting(containerEl).setName("结果显示").setHeading()

  // Show Ribbon Icon
  new Setting(containerEl)
    .setName("显示侧边栏按钮")
    .setDesc("在侧边栏添加打开仓库搜索的按钮。")
    .addToggle(toggle =>
      toggle.setValue(settings.ribbonIcon).onChange(async v => {
        settings.ribbonIcon = v
        await saveSettings(plugin)
        if (v) {
          plugin.addRibbonButton()
        } else {
          plugin.removeRibbonButton()
        }
      })
    )

  // Show context excerpt
  new Setting(containerEl)
    .setName("显示内容摘要")
    .setDesc(
      "显示匹配位置附近的文字。关闭后仅显示文件名。"
    )
    .addToggle(toggle =>
      toggle.setValue(settings.showExcerpt).onChange(async v => {
        showExcerpt.set(v)
      })
    )

  // Skip frontmatter in excerpts
  new Setting(containerEl)
    .setName('Prefer body matches in excerpts')
    .setDesc(
      'When a note matches both in its properties (frontmatter) and in its body, center the excerpt on the first body match. Notes that only match in their properties still show the properties. Disable to always use the first match in the file.'
    )
    .addToggle(toggle =>
      toggle.setValue(settings.excerptSkipFrontmatter).onChange(async v => {
        settings.excerptSkipFrontmatter = v
        await saveSettings(plugin)
      })
    )

  // Show embeds
  new Setting(containerEl)
    .setName("显示嵌入引用")
    .setDesc(
      htmlDescription("显示结果被其他笔记嵌入的位置。设置最多显示的引用数量，0 表示关闭。也支持已提取内容的图片和文档。")
    )
    .addSlider(cb => {
      cb.setLimits(0, 10, 1)
        .setValue(settings.maxEmbeds)
        .setDynamicTooltip()
        .onChange(async v => {
          settings.maxEmbeds = v
          await saveSettings(plugin)
        })
    })

  // Keep line returns in excerpts
  new Setting(containerEl)
    .setName("保留摘要换行")
    .setDesc("按照原文显示搜索摘要中的换行。")
    .addToggle(toggle =>
      toggle.setValue(settings.renderLineReturnInExcerpts).onChange(async v => {
        settings.renderLineReturnInExcerpts = v
        await saveSettings(plugin)
      })
    )

  // Show "Create note" button
  new Setting(containerEl)
    .setName("显示“新建笔记”按钮")
    .setDesc(
      htmlDescription("在搜索框旁显示新建笔记按钮，作用与 Shift + Enter 相同，方便移动端使用。")
    )
    .addToggle(toggle =>
      toggle.setValue(settings.showCreateButton).onChange(async v => {
        settings.showCreateButton = v
        await saveSettings(plugin)
      })
    )

  // Highlight results
  new Setting(containerEl)
    .setName("高亮匹配文字")
    .setDesc(
      "在结果中突出显示与查询匹配的文字。"
    )
    .addToggle(toggle =>
      toggle.setValue(settings.highlight).onChange(async v => {
        settings.highlight = v
        await saveSettings(plugin)
      })
    )
}
