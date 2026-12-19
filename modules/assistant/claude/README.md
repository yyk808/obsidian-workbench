# 写作工坊 · AI 助手

本目录是 AI 功能的自有维护源码。保留原有提供商接口、会话、上下文、工具与协作结构；账号与历史数据继续使用原来的 `.claudian` 和提供商本机配置。

构建与安装入口位于 `.workbench`：`npm run bootstrap` 准备锁定依赖与 Node 24.16.0，`npm run install:vault` 统一构建并安装。此处的构建脚本只生成本地文件，不再读取外部仓库地址自动安装。

来源与许可见 `ORIGIN.json`、`LICENSE`；本地改动见 `LOCAL_CHANGES.md`。维护前阅读 `AGENTS.md` 及改动范围内的嵌套约束。独立提供商 SDK 和协议库按锁文件维护，不下载或覆盖上游插件包。

运行要求：

- Obsidian v1.13.0+
- Node.js 24.16.0（构建时使用工坊提供的本地运行时）
