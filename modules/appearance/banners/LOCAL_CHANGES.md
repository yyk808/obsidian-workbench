# Local maintenance: notes-banners

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records the frozen import, not an update feed.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 横幅布局

- 实时预览从文档开头的 YAML 读取横幅数据，显示在标题和笔记属性上方。
- 阅读视图在正文渲染完成后把横幅插入正常文档流，避免覆盖标题或阻止正文渲染。
- 切换视图、修改横幅属性和关闭插件时，旧横幅节点会同步更新或清理。

## 可视化构图

- 编辑和阅读视图使用同一个横幅外框接收拖动，避免正文图片缩放器接管横幅。放大后按实际溢出宽高平移，裁切共享 `src/banner.ts`。
- Frontmatter 仅写入图源。构图、图标和锁定状态按笔记路径存入插件数据，跟随库内重命名和删除。旧字段在显式调整时迁移。
- `suiteApi.getBanner` 为文稿导出和博客发布副本提供构图。可在 Obsidian 前台运行 `python3 scripts/banner-smoke-test.py` 验证。
