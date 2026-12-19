import { Setting, debounce } from 'obsidian'
import type OmnisearchPlugin from '../main'
import type { OmnisearchSettings } from './utils'
import { htmlDescription, saveSettings } from './utils'

export function injectSettingsIndexing(
  plugin: OmnisearchPlugin,
  settings: OmnisearchSettings,
  containerEl: HTMLElement
) {
  const textExtractor = plugin.getTextExtractor()
  const aiImageAnalyzer = plugin.getAIImageAnalyzer()
  const database = plugin.database

  const clearCacheDebounced = debounce(async () => {
    await database.clearCache()
  }, 1000)

  new Setting(containerEl)
    .setName("索引范围")
    .setHeading()
    .setDesc(
      htmlDescription(`<div>更改索引设置会清空缓存，需要重启 Obsidian。</div><br/>${
          textExtractor
            ? "已检测到文字提取能力，可索引 PDF 和图片内容。文字提取仅在桌面端运行，缓存可同步到移动端。"
            : "PDF 和图片文字索引需要文字提取模块，当前未安装，相关选项暂不可用。"
        }
        ${
          aiImageAnalyzer
            ? "<br/>已检测到图片 AI 分析能力，可用于图片内容索引。"
            : "<br/>图片 AI 索引需要图片分析模块，当前未安装，相关选项暂不可用。"
        }`)
    )

  // PDF Indexing
  new Setting(containerEl)
    .setName(`PDF 内容索引 ${textExtractor ? '' : "（不可用）"}`)
    .setDesc(
      htmlDescription(
        "提取 PDF 正文并加入搜索索引。"
      )
    )
    .addToggle(toggle =>
      toggle.setValue(settings.PDFIndexing).onChange(async v => {
        await database.clearCache()
        settings.PDFIndexing = v
        await saveSettings(plugin)
      })
    )
    .setDisabled(!textExtractor)

  // Images Indexing
  new Setting(containerEl)
    .setName(`图片文字识别 ${textExtractor ? '' : "（不可用）"}`)
    .setDesc(
      htmlDescription(
        "识别图片中的文字并加入搜索索引。"
      )
    )
    .addToggle(toggle =>
      toggle.setValue(settings.imagesIndexing).onChange(async v => {
        await database.clearCache()
        settings.imagesIndexing = v
        await saveSettings(plugin)
      })
    )
    .setDisabled(!textExtractor)

  // Office Documents Indexing
  const indexOfficesDesc = htmlDescription(
    "提取 Office 文档内容，目前支持 .docx 与 .xlsx。"
  )
  new Setting(containerEl)
    .setName(`文档内容索引 ${textExtractor ? '' : "（不可用）"}`)
    .setDesc(indexOfficesDesc)
    .addToggle(toggle =>
      toggle.setValue(settings.officeIndexing).onChange(async v => {
        await database.clearCache()
        settings.officeIndexing = v
        await saveSettings(plugin)
      })
    )
    .setDisabled(!textExtractor)

  // AI Images Indexing
  const aiIndexImagesDesc =
    htmlDescription("使用图片分析能力理解并索引图片内容。<br/>同时启用文字提取时，文字提取仅作为备用方式。")
  new Setting(containerEl)
    .setName(`图片 AI 索引 ${aiImageAnalyzer ? '' : "（不可用）"}`)
    .setDesc(aiIndexImagesDesc)
    .addToggle(toggle =>
      toggle.setValue(settings.aiImageIndexing).onChange(async v => {
        await database.clearCache()
        settings.aiImageIndexing = v
        await saveSettings(plugin)
      })
    )
    .setDisabled(!aiImageAnalyzer)

  // Index filenames of unsupported files
  new Setting(containerEl)
    .setName("索引其他文件的路径")
    .setDesc(
      htmlDescription("可搜索未支持格式的文件名，例如 .mp4，以及尚未提取内容的 PDF 和图片。<br/>“跟随 Obsidian”使用“文件与链接 → 检测所有类型文件”的设置。")
    )
    .addDropdown(dropdown => {
      dropdown
        .addOptions({ yes: "开启", no: '关闭', default: "跟随 Obsidian" })
        .setValue(settings.unsupportedFilesIndexing)
        .onChange(async v => {
          clearCacheDebounced()
          settings.unsupportedFilesIndexing =
            v as OmnisearchSettings['unsupportedFilesIndexing']
          await saveSettings(plugin)
        })
    })

  // Custom display title
  new Setting(containerEl)
    .setName("用笔记属性作为标题")
    .setDesc(
      htmlDescription("将指定属性的值显示为搜索结果标题。填写 #heading 可使用正文第一个标题，留空则关闭。")
    )
    .addText(component => {
      component.setValue(settings.displayTitle).onChange(async v => {
        clearCacheDebounced()
        settings.displayTitle = v
        await saveSettings(plugin)
      })
    })

  // Additional text files to index
  new Setting(containerEl)
    .setName("额外索引的文本格式")
    .setDesc(
      htmlDescription("除 md 外，还可索引其他纯文本文件。扩展名用空格分隔，不含点，例如 txt org csv。<br/>请勿添加 pptx 等非纯文本格式，以免导致索引异常。")
    )
    .addText(component => {
      component
        .setValue(settings.indexedFileTypes.join(' '))
        .setPlaceholder("例如：txt org csv")
        .onChange(async v => {
          await database.clearCache()
          settings.indexedFileTypes = v.split(' ')
          await saveSettings(plugin)
        })
    })

  // Index files without extension
  new Setting(containerEl)
    .setName("索引无扩展名文件")
    .setDesc(
      htmlDescription("将没有扩展名的文件作为纯文本索引。")
    )
    .addToggle(toggle => {
      toggle.setValue(settings.indexFilesWithoutExtension).onChange(async v => {
        await database.clearCache()
        settings.indexFilesWithoutExtension = v
        await saveSettings(plugin)
      })
    })
}
