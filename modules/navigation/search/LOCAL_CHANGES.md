# Local maintenance: notes-search

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records upstream hashes before local changes.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 2026-12-17 · 上游 1.32.0

保留私密入口处理与本地插件 ID，补齐检索测试并支持 Unicode 空白分词。
