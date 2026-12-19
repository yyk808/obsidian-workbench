# Local maintenance: notes-assistant

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records the frozen import, not an update feed.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.
- Kept provider SDKs, authentication, session storage (`.claudian`) and execution boundaries unchanged. Production build no longer copies automatically into any external vault.
- Existing dependency lockfiles and build safeguards remain in use.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 1.1.1 · 私密文档联动

通过文稿核心的 `suiteApi.isPrivatePath` 识别私密入口；自动当前文稿、选区、文件提及和行内改写均不把私密正文交给 AI，会话提交前再次清理相关上下文。其他笔记保持原有流程。
