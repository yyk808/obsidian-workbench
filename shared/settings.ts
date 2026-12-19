import { Plugin, PluginSettingTab, type SettingDefinitionItem } from 'obsidian';

const DESCRIPTIONS: Record<string, string> = {
  'notes-input': '控制补全、删除、光标移动和输入规则，让编辑更顺手。',
  'notes-toolbar': '安排常用编辑命令，调整工具栏的显示方式。',
  'notes-images': '统一图片的存放、命名、编辑，以及图床发布与维护。',
  'notes-search': '设置索引范围、搜索行为和结果排序。',
  'notes-banners': '调整笔记横幅、图标和图片选择方式。',
  'notes-style': '集中调整主题的颜色、文字与界面布局。',
  'notes-assistant': '配置 AI 服务、对话习惯与协作功能。',
  'notes-sync': '管理远程存储、同步规则与本地诊断。',
  'notes-workbench': '统一 Obsidian、PDF 与博客的文稿排版和输出。',
  'notes-actions': '定义动作并从编辑工具栏、命令面板或快捷键调用。',
};

/** Keep native settings controls and their lifecycle; only own the shared page chrome. */
export function workbenchModule<T extends new (...args: any[]) => Plugin>(Base: T): T {
  return class extends Base {
    addSettingTab(tab: PluginSettingTab): void {
      // Native subpages have separate roots, so apply the same scope through their definitions.
      const definitions = tab.getSettingDefinitions?.bind(tab);
      if (definitions) {
        const styled = new WeakSet<object>();
        const decoratePages = (items: SettingDefinitionItem[]): void => {
          for (const item of items) {
            if ('items' in item && Array.isArray(item.items)) decoratePages(item.items);
            if (!('type' in item) || item.type !== 'page' || styled.has(item)) continue;
            styled.add(item);
            if (item.items) {
              item.items.unshift({
                name: '本页样式', searchable: false,
                render: setting => {
                  setting.settingEl.addClass('nw-suite-page-marker');
                  const apply = () => {
                    const page = setting.settingEl.closest<HTMLElement>('.setting-page');
                    if (!page) return;
                    page.classList.add('nw-suite-settings');
                    page.dataset.nwModule = this.manifest.id;
                  };
                  apply(); queueMicrotask(apply);
                },
              });
            } else if (item.page) {
              const factory = item.page;
              item.page = () => {
                const page = factory();
                const displayPage = page.display.bind(page);
                page.display = () => {
                  page.rootEl.addClass('nw-suite-settings');
                  page.rootEl.dataset.nwModule = this.manifest.id;
                  displayPage();
                };
                return page;
              };
            }
          }
        };
        tab.getSettingDefinitions = () => {
          const items = definitions();
          decoratePages(items);
          return items;
        };
      }
      const root = tab.containerEl;
      const decorate = () => {
        root.addClass('nw-suite-settings');
        root.dataset.nwModule = this.manifest.id;
        const headers = Array.from(root.querySelectorAll<HTMLElement>(':scope > .nw-suite-settings-header'));
        for (const duplicate of headers.slice(1)) duplicate.remove();
        let header = headers[0];
        if (!header) {
          header = root.createDiv({ cls: 'nw-suite-settings-header' });
          header.createDiv({ cls: 'nw-suite-settings-brand', text: '写作工坊' });
          header.createEl('h2', { text: this.manifest.name.replace(/^写作工坊\s*·\s*/, '') });
          header.createEl('p', { text: DESCRIPTIONS[this.manifest.id] ?? '本仓库统一维护的功能模块。' });
        }
        if (root.firstElementChild !== header) root.prepend(header);
        // The toolbar's native settings definition creates a standalone repair
        // row. Keep its existing action, but place it in the shared header.
        if (this.manifest.id === 'notes-toolbar') {
          const repair = root.querySelector<HTMLElement>('.editing-toolbar-settings-root .editing-toolbar-fix-button');
          if (repair) {
            repair.classList.add('nw-suite-settings-header-action');
            header.append(repair);
          }
        }
      };
      const display = tab.display.bind(tab);
      tab.display = () => { display(); decorate(); };
      // Native declarative subpages and dynamic theme settings can replace the root.
      const observer = new MutationObserver(decorate);
      observer.observe(root, { childList: true });
      this.register(() => observer.disconnect());
      super.addSettingTab(tab);
    }
  };
}
