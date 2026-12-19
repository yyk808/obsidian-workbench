# 写作工坊 · 编辑工具栏

本目录是自有维护源码，版本由本仓库决定。来源仅用于署名和许可追溯，见 `ORIGIN.json` 和 `LICENSE`。

从 `.workbench` 执行 `node scripts/build-suite.mjs notes-toolbar`；安装统一使用 `npm run install:vault`。公共设置样式位于 `shared/`。本模块使用锁文件安装依赖，禁止直接恢复上游插件包覆盖本地源码。

迁移差异见 `LOCAL_CHANGES.md`。
