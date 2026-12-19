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
