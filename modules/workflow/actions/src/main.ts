import { App, FileSystemAdapter, Modal, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { parseActions, type RepositoryAction } from './config';
import { repositoryDirectory, runSteps, type PublicationBridge } from './runner';

const ACTIONS_FILE = '.workbench/actions.json';

class DecisionModal extends Modal {
  private resolveDecision!: (value: string | null) => void;
  private settled = false;
  private inputValue: string;

  constructor(app: App, private heading: string, private details: string, private input?: RepositoryAction['input']) {
    super(app);
    this.inputValue = input?.initial ?? '';
  }

  decide(): Promise<string | null> {
    return new Promise(resolve => { this.resolveDecision = resolve; this.open(); });
  }

  private finish(value: string | null): void {
    if (this.settled) return;
    this.settled = true;
    this.resolveDecision(value);
    this.close();
  }

  onOpen(): void {
    this.contentEl.createEl('h2', { text: this.heading });
    const details = this.contentEl.createEl('pre', { text: this.details });
    details.style.whiteSpace = 'pre-wrap';
    details.style.maxHeight = '250px';
    details.style.overflow = 'auto';
    if (this.input) {
      new Setting(this.contentEl).setName(this.input.label)
        .addText(text => text.setValue(this.inputValue).onChange(value => { this.inputValue = value; }));
    }
    new Setting(this.contentEl)
      .addButton(button => button.setButtonText('取消').onClick(() => this.finish(null)))
      .addButton(button => button.setButtonText('确认执行').setCta().onClick(() => {
        if (this.input && !this.inputValue.trim()) { new Notice(`请填写${this.input.label}。`); return; }
        this.finish(this.inputValue.trim());
      }));
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.settled) { this.settled = true; this.resolveDecision(null); }
  }
}

class ResultModal extends Modal {
  constructor(app: App, private heading: string, private result: string) { super(app); }

  onOpen(): void {
    this.contentEl.createEl('h2', { text: this.heading });
    const output = this.contentEl.createEl('pre', { text: this.result || '没有输出。' });
    output.style.whiteSpace = 'pre-wrap';
    output.style.maxHeight = '60vh';
    output.style.overflow = 'auto';
    new Setting(this.contentEl).addButton(button => button.setButtonText('关闭').onClick(() => this.close()));
  }

  onClose(): void { this.contentEl.empty(); }
}

class ActionsModal extends Modal {
  constructor(app: App, private plugin: RepositoryActions) { super(app); }

  onOpen(): void {
    this.contentEl.createEl('h2', { text: '仓库动作' });
    this.contentEl.createEl('p', { text: '动作由配置文件定义，也可从命令面板或编辑工具栏调用。' });
    for (const action of this.plugin.actions) {
      new Setting(this.contentEl).setName(action.name).setDesc(action.description)
        .addButton(button => button.setButtonText('运行').onClick(() => { this.close(); void this.plugin.runAction(action.id); }));
    }
    if (!this.plugin.actions.length) this.contentEl.createEl('p', { text: '没有可用动作，请检查 .workbench/actions.json。' });
  }

  onClose(): void { this.contentEl.empty(); }
}

class ActionsSettingsTab extends PluginSettingTab {
  constructor(app: App, private plugin: RepositoryActions) { super(app, plugin); }

  display(): void {
    this.containerEl.empty();
    this.containerEl.createEl('h3', { text: '仓库动作' });
    this.containerEl.createEl('p', { text: '在 .workbench/actions.json 定义动作。一个动作可依次运行多个程序命令，或调用一个 Obsidian 命令。修改动作后重载本插件。' });
    this.containerEl.createEl('p', { text: '每个动作会成为“仓库动作：执行：动作名”命令。可在“编辑工具栏”设置中添加这些命令，也可在 Obsidian 快捷键设置中绑定。' });
    this.containerEl.createEl('p', { text: '程序直接接收参数，不经过 shell；目录只能位于当前仓库。Obsidian 命令可能异步执行，因此不能与后续程序步骤串联。' });
    new Setting(this.containerEl).setName('打开动作面板')
      .addButton(button => button.setButtonText('打开').onClick(() => this.plugin.openActions()));
  }
}

export default class RepositoryActions extends Plugin {
  actions: RepositoryAction[] = [];
  private busy = false;

  async onload(): Promise<void> {
    try {
      this.actions = parseActions(JSON.parse(await fs.readFile(path.join(this.vaultRoot(), ACTIONS_FILE), 'utf8')));
    } catch (error) {
      new Notice(`仓库动作配置未加载：${String(error)}`, 12000);
    }
    this.addRibbonIcon('terminal', '仓库动作', () => this.openActions());
    this.addCommand({ id: 'open', name: '打开仓库动作', hotkeys: [{ modifiers: ['Mod', 'Alt'], key: 'G' }], callback: () => this.openActions() });
    for (const action of this.actions) {
      this.addCommand({ id: `action-${action.id}`, name: `执行：${action.name}`, callback: () => void this.runAction(action.id) });
    }
    this.addSettingTab(new ActionsSettingsTab(this.app, this));
  }

  private vaultRoot(): string {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error('仓库动作仅支持本地桌面仓库。');
    return adapter.getBasePath();
  }

  openActions(): void { new ActionsModal(this.app, this).open(); }

  private details(action: RepositoryAction): string {
    const steps = action.steps.map((step, index) => step.kind === 'obsidian'
      ? `${index + 1}. Obsidian 命令：${step.commandId}`
      : step.kind === 'publication' ? `${index + 1}. ${step.phase === 'source' ? '上传新图片并导出授权原稿（含彩蛋）' : step.phase === 'local' ? '生成本地文章（不上传）' : step.phase === 'prepare' ? '准备图片并生成待发布文章（上传、验证）' : '记录发布成功'}`
      : `${index + 1}. ${step.label ? step.label + ' · ' : ''}${step.program} ${step.args.join(' ')}`);
    return `目录：${action.cwd}\n${steps.join('\n')}`;
  }

  async runAction(id: string): Promise<void> {
    if (this.busy) { new Notice('已有仓库动作正在运行。'); return; }
    const action = this.actions.find(item => item.id === id);
    if (!action) { new Notice(`找不到动作：${id}`); return; }
    this.busy = true;
    let notice: Notice | undefined;
    try {
      const cwd = await repositoryDirectory(this.vaultRoot(), action.cwd);
      let input = '';
      if (action.confirm) {
        const decision = await new DecisionModal(this.app, `执行：${action.name}`, this.details(action), action.input).decide();
        if (decision === null) return;
        input = decision;
      }
      const step = action.steps[0];
      if (step.kind === 'obsidian') {
        const app = this.app as App & { commands?: { executeCommandById(id: string): boolean } };
        if (!app.commands?.executeCommandById(step.commandId)) throw new Error(`找不到或无法运行 Obsidian 命令：${step.commandId}`);
        new Notice(`已触发：${action.name}。完成结果请查看对应插件的提示。`);
        return;
      }
      notice = new Notice(`正在运行：${action.name}`, 0);
      const bridge = (this.app as App & { plugins?: { plugins?: Record<string, { suiteApi?: PublicationBridge }> } }).plugins?.plugins?.['notes-workbench']?.suiteApi;
      const results = await runSteps(action.steps, input, cwd, bridge, text => notice?.setMessage(text));
      new ResultModal(this.app, `${action.name} · 完成`, results.join('\n\n')).open();
    } catch (error) {
      new ResultModal(this.app, `${action.name} · 未完成`, String(error)).open();
    } finally {
      notice?.hide();
      this.busy = false;
    }
  }
}
