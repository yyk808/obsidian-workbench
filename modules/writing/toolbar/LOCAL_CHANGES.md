# Local maintenance: notes-toolbar

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records upstream hashes before local changes.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.
- Removed the duplicate toolbar AI commands, runtime initialization and account settings. The AI settings entry opens the owned assistant module. Removed upstream version onboarding.
- Table creation routes to the workbench table editor. Fullscreen no longer assigns to an ESM global export.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 2026-12-17 · 上游 4.1.16

沿用工坊命令与表格入口，禁用重复 AI 初始化，修复视图设置与子页跳转。
