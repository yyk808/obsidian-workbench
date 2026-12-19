# Local maintenance: notes-sync

- Independent manifest ID and version; built from editable local source.
- Common settings chrome from `.workbench/shared/`; generated assets installed by one suite installer.
- Original copyright and license retained. `ORIGIN.json` records the frozen import, not an update feed.
- Existing data and storage namespaces preserved; command routes migrated to owned IDs.
- Uses Apache-2.0 engine `src/sync.ts` from commit `adacda7ee5cf95cfaeb646bb4a0862925e9a4d02`, with locally implemented allow-list and mirror modes. The proprietary `pro/` directory is excluded. Subscription services and smart-conflict merging are not included; this vault used neither.
- S3/WebDAV/Dropbox/OneDrive/Webdis adapters retained. Existing S3 settings, manual trigger, database name, vault ID and sync history retained. OAuth providers need a valid client registration in settings when reauthorizing; no subscription service is contacted.
- Binary conversion updated for explicit ArrayBuffer ownership. Safety and sync behavior covered by root integration tests.

## 1.1.0 · 统一中文设置

接入公共设置页与原生子页样式；补齐本模块中文设置文案，保留持久化字段、用户自定义值与功能行为。共享约定见 `.workbench/shared/README.md`。

## 1.1.1 · 私密文档联动

每次同步生成计划前调用文稿核心的 `suiteApi.prepareSync`，等待加密容器写入完成；保存失败则停止本次同步。不读取明文，不改变现有同步目标和冲突策略。
