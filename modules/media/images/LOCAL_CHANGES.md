# Local maintenance: notes-images

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records upstream hashes before local changes.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.

## 1.2.0 · 图床与发布

接入 ImgBB 与 Freeimage.host。配置使用 Obsidian SecretStorage；本地附件和用于发布的不可变副本始终保留。新图片按打乱顺序的轮转分配图床，内容哈希复用已有上传，重命名更新关联。图床设置沿用共享设置组件；维护面板支持文章、发布状态和图床筛选，按需检查、选择图片跨图床补传和重新发布。

文稿生成只收集图片与准备链接；部署通过可等待的 suite API 先上传并验证，再执行既有构建与部署步骤，成功后记录线上引用。失败保留成功上传及旧发布记录。网络请求不在 URL 中携带密钥，不记录服务端响应正文；不自动删除本地或远程文件。官方接口说明见 https://api.imgbb.com/ 与 https://freeimage.host/api。

验证：`npm run check:hosting`、`npm test`、`python3 scripts/image-hosting-smoke.py`。真实图床上传需用户在设置中保存密钥并运行明确标记的上传验证。

## 1.1.1 · 文稿显示联动

通过版本化 `suiteApi` 暴露图片对齐、环绕、尺寸和图注设置，供文稿预览、HTML、PDF 与博客共用；不复制图片缓存，也不改变原有图片编辑流程。

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 2026-12-17 · 上游 1.5.19

图床设置和发布接口接入新版分组设置，保留对齐与图注接口。上游标签为 1.5.19，源码内 manifest 版本仍为 1.5.9。

## 2026-12-19 · HDR 与博客副本

图片设置的发布选择引用已有格式转换卡片。旧配置首次加载时新增可编辑的「博客配图」卡片，保留原有拖放预设。发布时复用尺寸、质量、跳过规则和最小节省空间，命中缓存时读取托管目录内已有的发布字节。改动编码策略时同步更新 publication.ts 里的缓存版本。

macOS 构建时 build-suite.mjs 调用 xcrun swiftc 编译 native/HDR.swift，install-suite.mjs 把 notes-hdr 和插件一同安装。原生程序依赖 macOS 15 及以上的 Core Image，输入与输出经管道传输。生成的 JPEG 重新解码校验增益图和高光余量。没有可用编码器时保留 HDR 原件，图床不支持该原格式时停止发布。
