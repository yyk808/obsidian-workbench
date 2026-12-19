import { Platform, Setting } from 'obsidian'
import type OmnisearchPlugin from '../main'
import { getCtrlKeyLabel } from '../tools/utils'
import type { OmnisearchSettings } from './utils'
import { htmlDescription, needsARestart, saveSettings } from './utils'

export function injectSettingsBehavior(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement
) {
  const database = plugin.database

  new Setting(containerEl).setName("搜索行为").setHeading()

  // Caching
  new Setting(containerEl)
    .setName("缓存索引")
    .setDesc(
      "保存索引以加快启动。若缓存写入导致异常，此选项会自动关闭。"
    )
    .addToggle(toggle =>
      toggle.setValue(settings.useCache).onChange(async v => {
        settings.useCache = v
        await saveSettings(plugin)
      })
    )

  // Show previous query results
  new Setting(containerEl)
    .setName("恢复上次搜索")
    .setDesc("打开搜索时重新执行上次查询。")
    .addToggle(toggle =>
      toggle.setValue(settings.showPreviousQueryResults).onChange(async v => {
        settings.showPreviousQueryResults = v
        await saveSettings(plugin)
      })
    )

  // Scroll to the matched text
  new Setting(containerEl)
    .setName('Scroll to the matched text when opening a note')
    .setDesc(
      'When a note is opened from the vault search, place the cursor on the first match. Disable this to open the note without moving the cursor.'
    )
    .addToggle(toggle =>
      toggle.setValue(settings.scrollToMatch).onChange(async v => {
        settings.scrollToMatch = v
        await saveSettings(plugin)
      })
    )

  // Respect excluded files
  new Setting(containerEl)
    .setName("隐藏 Obsidian 排除的文件")
    .setDesc(
      "默认会降低“文件与链接 → 排除文件”中项目的搜索排名；开启后完全隐藏这些项目。"
    )
    .addToggle(toggle =>
      toggle.setValue(settings.hideExcluded).onChange(async v => {
        settings.hideExcluded = v
        await saveSettings(plugin)
      })
    )

  // Downranked files
  new Setting(containerEl)
    .setName("降低指定文件夹的排名")
    .setDesc(
      "这些文件夹中的文件仍参与标签索引，但在搜索结果中靠后。多个文件夹用英文逗号分隔。"
    )
    .addText(component => {
      component
        .setValue(settings.downrankedFoldersFilters.join(','))
        .setPlaceholder("例如：src,p2/dir")
        .onChange(async v => {
          let folders = v.split(',')
          folders = folders.map(f => f.trim())
          settings.downrankedFoldersFilters = folders
          await saveSettings(plugin)
        })
    })

  // Split CamelCaseWords
  new Setting(containerEl)
    .setName("拆分驼峰单词")
    .setDesc(
      htmlDescription(`允许将 CamelCaseWords 拆成独立单词搜索。<br/>更改后会清空缓存。${needsARestart}`)
    )
    .addToggle(toggle =>
      toggle.setValue(settings.splitCamelCase).onChange(async v => {
        await database.clearCache()
        settings.splitCamelCase = v
        await saveSettings(plugin)
      })
    )

  // Simpler search
  new Setting(containerEl)
    .setName("简化搜索")
    .setDesc(
      "搜索时经常卡顿可开启。少于三个字符的单词不再匹配前缀，可缩短等待时间，但结果可能变少。"
    )
    .addToggle(toggle =>
      toggle.setValue(settings.simpleSearch).onChange(async v => {
        settings.simpleSearch = v
        await saveSettings(plugin)
      })
    )

  // Extract URLs
  // Crashes on iOS
  if (!Platform.isIosApp) {
    new Setting(containerEl)
      .setName("拆分网址")
      .setDesc(
        "将网址拆成独立单词供搜索。会显著增加索引开销，某些情况下可能导致应用无响应。"
      )
      .addToggle(toggle =>
        toggle.setValue(settings.tokenizeUrls).onChange(async v => {
          settings.tokenizeUrls = v
          await saveSettings(plugin)
        })
      )
  }

  // Set Vim like navigation keys
  new Setting(containerEl)
    .setName("使用 Vim 风格导航")
    .setDesc(
      `向下选择结果：${getCtrlKeyLabel()} + J/N；向上选择：${getCtrlKeyLabel()} + K/P.`
    )
    .addToggle(toggle =>
      toggle.setValue(settings.vimLikeNavigationShortcut).onChange(async v => {
        settings.vimLikeNavigationShortcut = v
        await saveSettings(plugin)
      })
    )

  // Fuzziness
  new Setting(containerEl)
    .setName("模糊匹配程度")
    .setDesc(
      "程度越高，可匹配的结果越多。"
    )
    .addDropdown(dropdown =>
      dropdown
        .addOptions({
          0: "精确匹配",
          1: "轻度模糊",
          2: "较宽松",
        })
        .setValue(settings.fuzziness)
        .onChange(async v => {
          if (!['0', '1', '2'].includes(v)) {
            v = '2'
          }
          settings.fuzziness = v as '0' | '1' | '2'
          await saveSettings(plugin)
        })
    )
}
