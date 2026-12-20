# 写作工坊 · 自有插件体系

本目录是唯一维护入口。Obsidian 启用本仓库构建的 10 个工坊模块，以及内置「模板」。8 个模块按需合并上游版本，保留本地接口、署名、许可和原始文件摘要。不要用社区商店安装包直接覆盖。npm 库、Obsidian API 和 AI 提供商 SDK 仍是正常依赖，版本由锁文件管理。

## 按功能组织

| 源码目录 | 设置名称 | 安装标识 |
| --- | --- | --- |
| `modules/writing/input` | 写作工坊 · 输入 | `notes-input` |
| `modules/writing/toolbar` | 写作工坊 · 编辑工具栏 | `notes-toolbar` |
| `modules/media/images` | 写作工坊 · 图片 | `notes-images` |
| `modules/navigation/search` | 写作工坊 · 检索 | `notes-search` |
| `modules/appearance/banners` | 写作工坊 · 横幅 | `notes-banners` |
| `modules/appearance/styles` | 写作工坊 · 外观设置 | `notes-style` |
| `modules/assistant/claude` | 写作工坊 · AI 助手 | `notes-assistant` |
| `modules/storage/sync` | 写作工坊 · 同步 | `notes-sync` |
| `src/` | 写作工坊 · 文稿与发布（含表格） | `notes-workbench` |
| `modules/workflow/actions` | 写作工坊 · 仓库动作 | `notes-actions` |

`shared/settings.ts` / `shared/settings.css` 提供统一设置标题、间距和主题色。各功能独立启停、保存自己的数据；公共构建、安装、迁移、验证工具在 `scripts/`。`suite.json` 是模块清单。

文稿核心：`writing.ts` 管写作动作，`tables/` 管可视表格，`document.css` 管共享排版，`render.ts` 管完整文稿渲染，`output.ts` 管 HTML/PDF，`publish.ts` 管博客白名单和生成，`publication-cache.ts` 管正文依赖和复用，`private/` 管库内私密文档。

`src/link-cards/` 管 URL 右键转换、卡片编辑和还原；不接管粘贴。网页元信息保存为 `link-card` 围栏中的 JSON。缺少 `icon` 的旧卡片会读取网页声明的 favicon，结果按页面地址在内存缓存一小时（读取失败缓存五分钟，上限 128 项），不回写源文稿或改变标题与摘要。图标依次回退为网站 `/favicon.ico` 和域名字母标记。输出时尝试内嵌封面，并把包括 SVG、ICO 在内的网站图标转为静态 PNG；失败保留文字与字母标记。操作捕获点击位置、文件身份与完整原文，异步读取后再次校验再写入。运行 `python3 scripts/link-card-smoke-test.py` 可检查真实菜单、重复 URL 定位、撤销重做、旧卡片补图标、SVG/ICO 显示与静态输出和并发保护；测试只访问本地临时 HTTP 服务并清理自己的笔记。

`src/archives/` 管 URL 单版本存档、隔离浏览器抓取、Obsidian 查看与编辑、文件完整性和 OpenTimestamps 凭证。数据在 `00 Assets/06 Archives/`；同一规范化 URL 共用一个稳定编号，采用新副本时原子替换并删除旧数据。发布只收集已引用且允许公开的快照，使用清单摘要组成资源路径，避免旧查看页误显示新内容；回滚目录只清除带工坊标记的快照载荷。捕获页面和发布查看器分离，保存内容停用脚本、实时请求和外部导航。证明网络状态独立于不可变清单；后台写回核对清单哈希，不能把旧任务的凭证写入新版本。`npm test` 包含存储、损坏检测、恢复、发布和证明的模拟服务测试；`python3 scripts/archive-smoke-test.py` 在真实 Obsidian 中使用本地网页检查抓取、检查后采用、取消、替换和网页弹层，不申请外部时间戳或部署。

## 模块联动

- 输入、工具栏、图片和表格继续使用同一个 Obsidian Markdown 编辑器；文稿预览、PDF、HTML 和博客共用完整文稿渲染器与排版规则。
- 私密文档保存后，同步模块先等待密文写入完成，再枚举本地文件。保存失败时本次同步停止，避免把旧密文当作最新版本上传。同步只看到入口标记与加密容器。
- AI 助手自动关联当前文稿、编辑器选区、文件提及、文件右键入口与行内改写时，统一避开私密文档。普通文稿的 AI 流程保持原样。
- 检索仍可通过文件名找到私密入口；正文不写入检索缓存。私密正文的内存检索需要单独的生命周期设计，当前不进入持久化索引。
- 图片模块通过版本化接口向文稿渲染器提供每篇笔记的手动对齐、环绕、尺寸和图注设置；文稿预览、HTML、PDF 与博客沿用同一份显示数据。关闭图片模块时，文稿仍按默认排版导出。
- 私密 Markdown 入口在文件打开、切换标签和恢复布局后自动进入内存编辑视图；插件热重载时记住已打开的私密标签路径并重新打开，不把正文写入会话存储。
- 私密编辑视图只接管经过入口标记校验的文件，不向 Obsidian 声明接收所有 `.md`；从私密文稿切到普通笔记时恢复原生 Markdown 视图。

`notes-workbench` 向同仓库模块提供版本化 `suiteApi`：`isPrivatePath(path)` 与 `prepareSync()`；`notes-images` 提供 `getImageLayout(notePath, imageSrc)` 和 `getCaptionSettings()`。调用方只依赖这些能力，模块关闭时安全退化；新增联动应沿版本化接口扩展，避免直接读取其他模块的数据文件或绕过私密入口写入限制。

## 从源码构建

```sh
cd .workbench
npm ci
npm run bootstrap
npm run check
npm run build
```

使用 Node 26。单独构建时使用浏览器原生控件和内置 HTML 插槽。可选页面组件的来源和校验值见 `src/pages/assets/sources.json`，组件文件由私有项目提供。博客联调另需 Hugo 0.169.0 和站点工程。

- `npm run check` 检查核心、9 个模块及图床接口的类型，运行工坊与检索测试。AI 的完整测试需在该模块单独运行。
- `npm run check:blog` 需要两个博客工作区，逐字节比较私有仓库已跟踪的共享输入。不会复制文件、联系 GitHub 或检查未纳入清单的新增文件。
- `npm run build` 生成全部插件，`npm run build:core` 单独构建核心并保留其他模块产物。要更新当前库，执行 `npm run install:vault`，它会重新构建再安装。
- 日常安装保留用户配置和快捷键。从旧插件 ID 恢复时才使用 `node scripts/install-suite.mjs --migrate-legacy` 导入旧配置和命令映射，再按迁移流程切换启用项。

`bootstrap` 使用各模块的 npm 锁文件，额外准备 AI 所需的 Node 24.16.0。AI 保留独立 npm/Bun 锁与生产打包流程，其他模块共用构建器。构建不读 `.obsidian` 中的旧压缩包；安装只覆盖生成文件，保留配置、规则、会话和同步记录。

单独构建某项：`node scripts/build-suite.mjs notes-images`。源码输出位于 `dist/modules/<id>`。单独安装某项：`node scripts/install-suite.mjs notes-actions`。安装后在 Obsidian 重载相应工坊模块；全部更新后可重启 Obsidian。不要在 `main.js` 中手改功能。

运行中的仓库验证：

```sh
npm run smoke
```

测试临时笔记都使用唯一名称并清理；测试不请求 AI、不执行远程同步、不部署博客。首次 ID 迁移已完成，`scripts/migrate-suite.py` 仅用于从旧配置恢复后的再次迁移。

## 维护与许可

- `modules/**/ORIGIN.json`：当前上游基线、版本和原始文件摘要。
- `modules/**/LOCAL_CHANGES.md`：本地改造边界与兼容约定。
- `modules/**/LICENSE*`：各模块原有许可；检索为 GPL-3.0，其余按各自许可。
- `source-lock.json` / `vendor/`：文稿核心提取代码的原始快照，不参与构建。
- `history/initial-upstream-lock.json`：首次整理的历史版本清单，仅归档。
- `npm run upstream` 离线比较各模块 `src/` 和基线，`npm run upstream -- --online` 额外通过 GitHub CLI 查询最新发布标签。两者都不修改源码。升级时以原版本、当前代码和新标签做三方比较，更新基线和锁文件后运行检查、构建与实际交互测试。

AI 的 `.claudian`、图片对齐文件、检索缓存、同步的 `remotelysavedb` 名字保留兼容，名称不表示依赖原插件。同步源码仅使用 Apache-2.0 部分；排除不可改编的 `pro/`。当前使用的手动 S3 同步、冲突策略与凭据保持不变。同步白名单与单向镜像由本地实现，测试包含误删保护。

## 渲染约束

1. 本地 Markdown 始终由 Obsidian 渲染；不依赖 Pandoc 或 Hugo 再解释正文。
2. 对完整文件调用渲染器，不复制滚动窗口中当前可见的部分。
3. HTML 和 PDF 使用同一份静态快照，PDF 由 Chromium 按 A4 分页。
4. 离线 HTML/PDF 内嵌图片等本地资源；博客通过 `src/hosted-resources.ts` 收集图片，部署时使用图床直链。公式字体仍作为站点共享资源。
5. 文稿内容不经过大批量格式化，输入自动纠正默认关闭。
6. 发布只纳入 `10 Source/` 下布尔值 `publish: true`、非草稿的 Markdown。未授权的文稿嵌入导致整次构建失败。指向非公开文稿的普通链接降为文字。
7. 构建在临时目录完成再替换成功版本。将最后一篇文章改为不发布后，重建会生成空站点，清除该文章的当前发布副本。
8. 工坊只同步文章数据和共享资源到 `static/writing`，同步路由到 `content/writing`。Hugo 独占 `public/`。无变化的目录保持原样，变更时的旧副本留在发布目录外。
9. 仓库动作 `generate-blog` 等待 `publication.local` 完成再执行 `scripts/build-blog.mjs`。部署动作复用同一个脚本，保留图片准备、部署和成功登记。单独的 `build-blog` 强制执行 Hugo，不读取笔记。
10. `.workbench/.cache/publication-*.json` 只存当前站点上次成功生成的中间正文和公式规则，包括彩蛋。该目录仅供本机使用，不能放入发布包。源码版本、Obsidian API 版本、排版设置、原稿、链接解析及递归嵌入参与缓存判断。每次仍校验授权，重新收集图片和快照，按当前公开地址重写链接。无法序列化的画布和临时资源会重新渲染。强制重渲染命令可用于第三方渲染插件或动态内容发生变化的情况。
11. `scripts/build-blog.mjs` 在 Hugo 根目录执行，按当日、Hugo 版本和环境、站点输入及实际输出校验最近一次成功构建。仅在这些内容都一致时跳过 Hugo。缓存文件位于 `.workbench/.cache/hugo-*`。运行 `npm test` 需要本机 Hugo。运行 `python3 scripts/smoke-test.py` 可用隔离文稿验证首次生成、复用、改名、撤回和失败保留。

图片托管的纯模型、适配器和服务位于 `shared/image-hosting/`；图片模块的 `src/hosting.ts` 负责原生设置、SecretStorage、磁盘索引和维护面板。两家服务采用文件表单上传，不在 URL 或日志中保存密钥。发布源文稿继续保留本地引用。内容哈希标识不可变发布副本，按图床保存上传与检查结果，已上线引用和待发布引用分开记录。维护不会删除任何本地图片或远程历史副本。运行 `npm run check:hosting` 和 `python3 scripts/image-hosting-smoke.py` 验证；后者使用模拟图床，隔离所有测试笔记、记录和输出，不上传或部署。

仓库动作插件只负责读取 `actions.json`、注册 Obsidian 命令、确认和运行步骤。博客路径、Hugo、Wrangler 与同步命令均由配置定义，不放进插件代码。`obsidian` 步骤通过命令 ID 调用其他插件；由于 Obsidian 的命令接口不会等待异步任务结束，它只能单独作为一个动作。`process` 步骤按顺序等待，前一步失败就停止。编辑工具栏直接从 Obsidian 命令列表选择 `notes-actions:action-<id>`，不需要反向依赖仓库动作插件。同步前的分支检查位于 `scripts/push-sources.mjs`，由可编辑的动作配置调用。

## 私有远程构建

将此仓库作为子模块放到 Obsidian 库的 `.workbench/`。私有主仓库提供 `.blog/`，含主题、Worker、发布副本、渲染器和共享排版代码。需要在 `.blog/package.json` 的 `privateRepository` 中指定 `owner/repo`，主库使用 GitHub SSH origin 和 main 分支。仅使用插件时无需配置发布。

在工坊目录运行 `npm run restore:blog` 可从私有主仓库恢复本地构建输入到 `30 Release/32 Hugo/`，已有差异会中止。运行 `npm run check:blog` 核对共享输入并执行站点和 Worker 集成测试。修改站点时先在私有库维护 `.blog/`，同步本地构建输入后再校验。

“同步原稿并远程构建”在确认前对比本机的 `origin/main`，列出授权稿件和博客代码的差异。预览复用导出逻辑和现有图床记录，不上传图片或写入发布副本。该基准可能落后于远端，不能据此判断线上部署状态。本机直部署也显示稿件对比，主题及渲染差异不在此预览内。

确认后，动作将授权稿件转成 Markdown 发布副本和图床直链，使用 GitHub CLI 核实仓库为私有，按 `src/blog-sync.ts` 的范围提交稿件、博客构建与校验脚本、依赖、主题、Worker、共享渲染代码、个人页和博客工作流。只改代码也会触发构建。已有暂存内容、范围外的未推送提交或非线性历史会阻止推送。

本机发布的 `scripts/deploy-blog.mjs` 分别记录上一次成功的 KV 和 Worker 输入摘要。外部部署、回滚或切换发布端之后如需由本机接管，先移除 `.workbench/.cache/deployed-*` 再发版，避免沿用本机旧记录。原有 Worker 和线上密钥不因远端干跑而变化。

## 私密文档

- 私密文档在原文件夹保留同名 `.md` 入口；入口只含不可见识别标记，不含标题之外的私密内容。像普通笔记一样从文件列表点开，即进入原标签页的 Obsidian 原生 Markdown 编辑器，支持实时预览、阅读模式和原有编辑快捷键。保存被工坊接管，只更新加密容器，不把正文写回入口。命令「打开私密文档」仍可查看容器中的文档列表。命令「将当前文稿转为私密文档」会先加密并重新解密校验，再移除原文并建立入口。不要将密钥或解密后的正文粘贴到普通笔记。
- `20 Private/private.nsec` 是唯一容器，标题与正文均在 AES-256-GCM 密文内；密钥由 Obsidian `SecretStorage` 以 `notes-workbench-private` 标识保存在本机钥匙串。加密采用随机盐、PBKDF2-SHA256（600,000 次）和每次写入的新随机 nonce。容器可随仓库同步，但密钥不会随仓库自动转移；换机前务必在 Obsidian 设置 → 钥匙串中妥善保管并在新设备恢复。丢失密钥即无法恢复文档。
- 私密视图只在内存中编辑明文，关闭视图或十分钟无操作后锁定。普通 Markdown 索引只能看到入口路径，不能搜索加密正文；文稿预览、HTML/PDF 导出和博客构建不读取容器，公开文稿引用私密入口时输出失败。工坊会拒绝其他模块通过 Obsidian Vault/Adapter API 向入口写入非标记内容。同步模块可以传输密文容器，勿同时在两台设备编辑同一容器。
- 迁移只改变当前文件。Git 旧提交、远端仓库、同步历史、系统快照、剪贴板和其他应用曾保存的明文不会自动清除。若旧文件含有曾上传的凭据，应更换这些凭据；清理 Git 历史需要单独协调远端和其他克隆。

## 已知边界

- 独立文稿使用浅色纸面预览；Obsidian 编辑界面继续保留原来的深色偏好。正文排版共用规则。
- 连续 HTML 与分页 PDF 的换页位置不同。极宽表格、长公式及特别大的图需要在预览和 PDF 中检查。
- 远程图片、iframe、依赖运行脚本的交互内容不保证离线可用；存在资源问题时 PDF/博客生成会报错，HTML 可用于检查。
- 本机系统字体没有随 HTML 分发。PDF 会嵌入使用的字体；其他设备上的博客会按字体列表回退，字形和换行可能不同。需要跨平台像素级一致时，应另选具有可分发许可的 CJK 网页字体。
- Obsidian 的 Electron 打印接口与外部插件设置接口不是稳定的插件 API，升级 Obsidian 或修改工坊模块 后必须复跑样张和集成检查。
- 预览会在停止输入后重新渲染全文。非常长或包含大量附件的文件应关闭侧边预览、在需要时手动打开。
- 不声称支持所有第三方动态代码块。当前验收范围为常规 Markdown、标题、代码、表格、任务、脚注、数学公式、本地图片与 Callout。

## 表格模块维护

`model.ts` / `parser.ts` / `ops.ts` / `serializer.ts` 提取自 Table Master 0.2.1 的 MIT 源码；原始快照和哈希在 vendor/source-lock 中。`source.ts` 约束顶层 GFM 表格、解析作用范围与标记、拒绝无效合并几何；`modal.ts` 只负责尺寸选择；`actions.ts` 定义范围与纯表格操作，`interaction.ts` 将原生单元格右键和 Shift 选择接入文稿撤销历史；`display.ts` 在 Obsidian 已渲染的单元格上应用合并关系，保留原生公式、链接、图片和脚注。

只对带 `<!-- notes-workbench:table -->` 标记的表格启用扩展语法，避免把旧表格里的空格子、`<` 和 `^^` 误作合并。菜单打开时捕获精确原文与文件身份，执行操作前再次核对；遇到并发改动停止写入。普通表格使用结构操作后才成为工坊管理的表格。正文仍交给 Obsidian 渲染；导出用临时定位节点区分表格并移除占位单元格。嵌入笔记使用公开的 `resolveSubpath` 定位章节/块；无法对应时停止导出。

保持 CodeMirror 依赖 external，使用 Obsidian 自带实例。Editor 扩展的任务仅为标记隐藏、合并属性、单元格右键和 Shift 多格选择，不接管全局输入；仅在工坊表格内修正 Tab / Shift+Tab，以跳过合并格的占位位置。支持一个表头行、200 行 × 30 列；可视化界面不处理引用/列表中嵌套的表格。不要直接开启其他表格合并渲染器与它竞争。

表格集成检查创建并清理唯一临时目录，站点样本与结果存入 `.workbench/test-results/`。升级后检查 `表格体验样张.md` 的阅读、实时预览、导出结果；测试涵盖原生输入、撤销重做、矩形合并、直接插入、并发保护、嵌入章节/块、120 行完整性与私密嵌入拒绝。

`tables/layout.ts` 管理铺满、横向滚动与按内容适配，列宽/行高在 `visual-meta.ts` 定义的 JSON 注释中保存；增删行列会同步调整尺寸数组。拖拽只预览 DOM，松手时复核全文与文件身份并写入一次撤销事务。`figures/` 统一从完整源码计算编号、维护稳定标识、题注和同文稿引用。实时预览的引用使用 CodeMirror 装饰，图片只处理有 `src` 的实际渲染节点，不能修改 `.cm-widgetBuffer` 或向可编辑行注入文字。阅读模式的图片可能延迟加载，观察器由 MarkdownRenderChild 管理并随区块销毁。完整文稿导出通过临时定位标记对应图片与表格；打印将横向宽表收回纸张宽度。运行 `python3 scripts/figure-smoke-test.py` 验证尺寸模式、拖拽/取消/撤销、题注保存、两种图片语法、引用命令、视口外跳转和 HTML 输出。

## 设置页面维护

九个自有模块共用 `shared/settings.ts` 与 `shared/settings.css`，按一套标题、页签、分组和设置行规则呈现；设置子页沿用 Obsidian 原生导航。内置「模板」由 Obsidian 自己维护。中文文案、特殊控件和后续新增设置的约定见 [共享设置说明](shared/README.md)。安装后运行 `python3 scripts/settings-smoke-test.py` 检查主页面、子页面、实际计算样式及原有偏好。
