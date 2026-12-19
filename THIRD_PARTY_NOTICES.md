# 来源与许可证

网页存档使用锁定的 `single-file-core` 1.6.27（Gildas Lormeau，AGPL-3.0-or-later，来源 https://github.com/gildas-lormeau/single-file-core），构建为独立的浏览器抓取代码，未修改上游源文件。OpenTimestamps 序列化和证明运算使用 `@vitrified/typescript-opentimestamps` 0.2.0（LGPL-3.0-or-later，来源 https://github.com/vitrified-glass/typescript-opentimestamps），哈希依赖 `@noble/hashes`；存档包使用 `fflate` 0.8.3（MIT）。构建自动复制这些依赖的完整许可和版本清单到 `licenses/npm/`。这些第三方部分保留其各自许可，不能按文稿核心的 GPL 声明重新许可；源码可由本仓库的锁文件恢复。

写作工坊文稿核心采用 GPL-3.0-only；各独立模块使用下表所列许可，不能把整个体系统一视作 MIT 或 GPL。这里记录实际纳入的上游代码；所有上游署名和许可证均保留。

| 上游 | 固定版本 | 原始文件 | 纳入模块 | 许可与修改 |
| --- | --- | --- | --- | --- |
| [Contextual Typography](https://github.com/mgmeyers/obsidian-contextual-typography/tree/2.2.5) · mgmeyers | 2.2.5 | `src/main.ts` | `src/typography.ts` | GPL-3.0。保留语义标签与嵌入分类，移除旧版段落重写，补充类型和生命周期管理。 |
| [Better Export PDF](https://github.com/l1xnan/obsidian-better-export-pdf/tree/2.0.3) · l1xnan | 2.0.3 | `src/render.ts`, `src/pdf.ts` | `src/render.ts`, `src/output.ts` | MIT，Copyright (c) 2023 l1xnan。改编完整文稿渲染、样式采集与打印设置；使用公开渲染接口、资源内嵌、隔离的打印窗口。 |
| [Table Master](https://github.com/moranrs/table-master/tree/0.2.1) · moranrs | 0.2.1 | `src/table/{model,parser,ops,serializer}.ts` | `src/tables/` | MIT，Copyright (c) 2026 moranrs。提取纯数据与合并操作，修复反斜杠分隔符解析；新增工坊专用界面、输入法保护、撤销、源码标记与统一导出。未纳入上游浮动工具栏、设置页和导航接管。 |

原始文件保存在 `vendor/`，下载地址和 SHA-256 记录在 `source-lock.json`；仅用于来源与许可追溯，不参与编译。完整许可位于 `LICENSE` 与 `licenses/`，构建时一并复制到安装目录。

私密原生编辑视图的生命周期设计参考 [Meld Encrypt 的 MarkdownView 实现](https://github.com/meld-cp/obsidian-encrypt/blob/88846516b1efc440c62d452ed6083770aa2c1c9f/src/features/feature-whole-note-encrypt/EncryptedMarkdownView.ts)（MIT，Copyright (c) 2021 Cleon Pinto）。工坊保留自己的加密容器、同名入口和写入保护，不依赖上游插件；其许可证副本见 `licenses/meld-encrypt.txt`。

## 一次性导入的自有模块

| 当前模块 | 原始来源 / 版本 | 许可 |
| --- | --- | --- |
| 输入 | Easy Typing 6.0.9 | MIT |
| 编辑工具栏 | Editing Toolbar 4.1.4 | MIT |
| 图片 | Image Converter 1.4.6 | MIT |
| 检索 | Omnisearch 1.31.0 | GPL-3.0 |
| 横幅 | Banners 1.3.3 | MIT |
| 外观 | Style Settings 1.0.9 | MIT |
| AI 助手 | Claudian 2.3.2 | MIT |
| 同步 | Remotely Save 0.5.25 的 Apache 部分，以及 adacda7ee5cf95cfaeb646bb4a0862925e9a4d02 的 Apache 同步引擎 | Apache-2.0 |

每项源码、原始署名和完整许可保存在 `modules/` 的相应功能目录，`ORIGIN.json` 记录导入摘要，`LOCAL_CHANGES.md` 记录本地修改。同步的 PolyForm Strict `pro/` 未纳入本体系。共享设置适配为本仓库新增代码，适用 MIT，见 `shared/LICENSE`。

以上来源是固定的历史记录，之后不自动更新或合并上游插件。每个模块独立构建并安装自己的许可证。软件库依赖由各模块的锁文件固定；文稿核心若打包 npm 依赖，构建时会把其版本与原始许可证复制到 `licenses/npm/`。私密编辑视图使用 Obsidian 提供的原生 Markdown 编辑器。

Obsidian 是运行时依赖；插件通过其公开 API 渲染 Markdown。独立 HTML 包含运行时采集的已安装主题、插件及 Obsidian 样式，用于文稿呈现；本项目的 GPL 许可不改变这些样式及字体各自的权利与许可。

## 原生页面基础资源

`src/pages/assets` 可由本地项目提供 visualize 1.0.41 的公共 CSS、标签页、提示框、方案切换和日历实现，作为原生 HTML 页面扩展资源，公开源码只保留校验清单；来源及 SHA-256 见同目录 `sources.json`。这些 OpenAI 提供的资源保留其原有权利，本仓库不为其重新指定许可。基础资源的主题变量统一映射到文稿主题，未纳入 Codex 专属宿主接口。

离线图标使用 Lucide 1.17.0（ISC），提示框定位使用 Floating UI Core 1.7.3 / DOM 1.7.4（MIT）。原始发行文件保留头部声明，完整许可位于 `licenses/lucide.txt` 和 `licenses/floating-ui.txt`。
