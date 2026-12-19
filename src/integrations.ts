/** Adapters between independently enabled workbench modules. */
import { Notice, Setting, type App } from 'obsidian';

interface SettingsPlugin {
  settings: Record<string, unknown>;
  saveSettings?: () => Promise<void>;
}

function dependency(app: App, id: string): SettingsPlugin | undefined {
  return (app as App & { plugins: { plugins: Record<string, SettingsPlugin> } }).plugins.plugins[id];
}

export function integrationSettings(app: App, container: HTMLElement): void {
  container.createEl('h3', { text: '输入与图片' });
  container.createEl('p', { cls: 'nw-settings-note', text: '这里统一调整工坊输入与图片模块。输入规则只在你改变开关时更新。' });
  const choices = [
    ['notes-input', 'AutoFormat', '输入时自动整理格式'],
    ['notes-input', 'ChineseEnglishSpace', '中英文空格规则（手动整理时仍可使用）'],
    ['notes-input', 'AutoCapital', '自动英文首字母大写'],
    ['notes-input', 'PuncRectify', '自动纠正标点'],
    ['notes-input', 'FW2HWEnhance', '自动替换全角与半角字符'],
    ['notes-input', 'IntrinsicSymbolPairs', '自动补全成对符号'],
    ['notes-input', 'Tabout', '用 Tab 跳出括号与引号'],
    ['notes-images', 'isImageAlignmentEnabled', '图片对齐菜单'],
    ['notes-images', 'isDragResizeEnabled', '拖拽调整图片显示宽度'],
    ['notes-images', 'enableImageCaptions', '自动显示图片说明']
  ];
  for (const [id, key, label] of choices) {
    const plugin = dependency(app, id);
    if (!plugin || typeof plugin.settings[key] !== 'boolean' || !plugin.saveSettings) continue;
    new Setting(container).setName(label).addToggle(toggle => toggle.setValue(plugin.settings[key] as boolean).onChange(async value => {
      const previous = plugin.settings[key];
      try { plugin.settings[key] = value; await plugin.saveSettings!(); }
      catch (error) { plugin.settings[key] = previous; toggle.setValue(previous as boolean); new Notice(`设置未保存：${String(error)}`); }
    }));
  }
}
