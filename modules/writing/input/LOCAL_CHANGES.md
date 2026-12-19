# Local maintenance: notes-input

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records upstream hashes before local changes.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 2026-12-17 · 上游 6.0.10

保留温和输入和中文设置，折叠接口不可用时交回编辑器处理。
