import { setIcon, parseYaml, App, FileSystemAdapter, Modal, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { previewPublication, type Preview } from './preview';
import { parseActions, type RepositoryAction } from './config';
import { repositoryDirectory, runSteps, stepName, type PublicationBridge } from './runner';
import { showProgress } from './progress';

const ACTIONS_FILE = '.workbench/actions.json';

function renderPreview(panel: HTMLElement, result: Preview): void {
  panel.empty();
  panel.createDiv({ cls: 'nw-change-base', text: '对比本机记录的 origin/main · ' + result.revision.slice(0, 8) });
  const { articles, code, hints } = result;
  panel.createEl('strong', { text: articles.length ? `稿件变化 · ${articles.length} 篇` : '稿件无变化' });
  for (const { action, title, area, details } of articles) {
    const row = panel.createDiv({ cls: 'nw-change-row' });
    const badge = row.createSpan({ text: action });
    badge.dataset.action = action;
    const info = row.createDiv();
    info.createDiv({ text: title });
    info.createEl('small', { text: [area, details].filter(Boolean).join(' · ') });
  }
  if (code.length) {
    const files = panel.createEl('details');
    files.createEl('summary', { text: `同时推送博客代码 · ${code.length} 个文件` });
    for (const change of code) {
      const action = change.status === 'D' ? '撤下' : change.status === 'A' ? '新增' : '修改';
      const row = files.createDiv({ cls: 'nw-change-row' });
      row.createSpan({ text: action }).dataset.action = action;
      row.createEl('code', { text: change.file.replace(/^\.blog\//, '') });
    }
  }
  for (const text of hints) panel.createDiv({ cls: 'nw-change-hint', text });
}

class ActionsModal extends Modal {
  running = false;

  constructor(app: App, private plugin: RepositoryActions, private initial?: RepositoryAction) {
    super(app);
    this.modalEl.addClass('nw-actions-modal');
  }

  onOpen(): void {
    // A dismissed run can be reopened without starting it a second time.
    if (this.contentEl.childElementCount) return;
    if (this.initial) this.select(this.initial);
    else this.list();
  }

  onClose(): void {
    if (this.running) return;
    this.contentEl.empty();
    this.plugin.release(this);
  }

  private reset(title: string): void {
    this.setTitle(title);
    this.contentEl.empty();
    this.contentEl.scrollTop = 0;
  }

  private list(): void {
    this.reset('仓库动作');
    for (const action of this.plugin.actions) {
      const item = this.contentEl.createEl('button', { cls: 'nw-action-option', type: 'button' });
      const copy = item.createSpan();
      copy.createEl('strong', { text: action.name });
      if (action.description) copy.createEl('small', { text: action.description });
      setIcon(item.createSpan({ cls: 'nw-action-icon' }), action.confirm ? 'chevron-right' : 'play');
      item.onclick = () => this.select(action);
    }
    if (!this.plugin.actions.length) this.contentEl.createEl('p', { text: '没有可用动作，请检查 .workbench/actions.json。' });
  }

  private footer(): HTMLElement {
    return this.contentEl.createDiv({ cls: 'nw-action-footer' });
  }

  private back(footer: HTMLElement): void {
    footer.createEl('button', { text: '返回动作列表' }).onclick = () => this.list();
  }

  private select(action: RepositoryAction): void {
    if (this.running) return;
    this.reset(action.name);
    const bridge = (this.app as App & { plugins?: { plugins?: Record<string, { suiteApi?: PublicationBridge }> } })
      .plugins?.plugins?.['notes-workbench']?.suiteApi;
    if (!action.confirm) {
      void this.execute(action, '', bridge);
      return;
    }

    const first = action.steps[0];
    const preview = bridge && first.kind === 'publication' && (first.phase === 'source' || first.phase === 'prepare')
      ? () => previewPublication(this.plugin.vaultRoot(), first.phase === 'source', bridge, parseYaml) : undefined;
    const panel = preview ? this.contentEl.createDiv({ cls: 'nw-changes', text: '正在与上次推送的稿件比较…' }) : null;
    const steps = this.contentEl.createEl('details', { cls: 'nw-action-steps' });
    steps.open = !preview;
    steps.createEl('summary', { text: '执行步骤 · ' + action.steps.length });
    steps.createDiv({ text: '目录 · ' + action.cwd });
    const plan = steps.createEl('ol');
    for (const step of action.steps) {
      const row = plan.createEl('li');
      if (step.kind === 'process') {
        if (step.label) row.createSpan({ text: step.label + ' · ' });
        row.createEl('code', { text: [step.program, ...step.args].join(' ') });
      } else {
        row.setText(step.kind === 'obsidian' ? 'Obsidian 命令 · ' + step.commandId : {
          source: '上传新图片并导出授权原稿（含彩蛋）', local: '生成本地文章（不上传）',
          prepare: '准备图片并生成待发布文章（上传、验证）', complete: stepName(step)
        }[step.phase]);
      }
    }
    let input: HTMLInputElement | undefined;
    if (action.input) {
      const label = this.contentEl.createEl('label', { cls: 'nw-action-input', text: action.input.label });
      input = label.createEl('input', { type: 'text', value: action.input.initial, attr: { required: '' } });
      input.oninput = () => input?.setCustomValidity('');
    }
    const footer = this.footer();
    this.back(footer);
    const confirm = footer.createEl('button', { cls: 'mod-cta', text: '确认执行' });
    confirm.onclick = () => {
      if (confirm.disabled || this.running) return;
      if (input && !input.value.trim()) {
        input.setCustomValidity('请填写' + action.input!.label);
        input.reportValidity();
        return;
      }
      confirm.disabled = true;
      void this.execute(action, input?.value.trim() || '', bridge, panel);
    };
    if (panel && preview) {
      confirm.disabled = true;
      void preview().then(result => {
        if (this.contentEl.contains(panel)) renderPreview(panel, result);
      }).catch(error => {
        if (!this.contentEl.contains(panel)) return;
        panel.setText('无法预览变更。' + String(error));
        panel.addClass('nw-change-warning');
      }).finally(() => { confirm.disabled = false; });
    }
  }

  private async execute(action: RepositoryAction, input: string, bridge?: PublicationBridge, preview?: HTMLElement | null): Promise<void> {
    this.running = true;
    this.reset(action.name);
    const view = showProgress(this.contentEl, action.steps);
    if (preview) {
      const details = this.contentEl.createEl('details', { cls: 'nw-action-steps' });
      details.createEl('summary', { text: '执行前的变更预览' });
      details.append(preview);
    }
    const footer = this.footer();
    const hide = footer.createEl('button', { text: '后台运行', title: '重新打开仓库动作即可查看进度和结果' });
    hide.onclick = () => this.close();
    let failure: string | undefined;
    try {
      const cwd = await repositoryDirectory(this.plugin.vaultRoot(), action.cwd);
      const step = action.steps[0];
      if (step.kind === 'obsidian') {
        view.report({ type: 'start', index: 0 });
        const app = this.app as App & { commands?: { executeCommandById(id: string): boolean } };
        if (!app.commands?.executeCommandById(step.commandId)) throw new Error('找不到或无法运行 Obsidian 命令：' + step.commandId);
        view.report({ type: 'done', index: 0, output: '完成结果请查看对应插件的提示。' });
      } else {
        await runSteps(action.steps, input, cwd, bridge, view.report);
      }
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
    } finally {
      this.running = false;
      view.finish(failure);
      footer.empty();
      this.back(footer);
      footer.createEl('button', { text: '关闭', cls: 'mod-cta' }).onclick = () => this.close();
    }
  }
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
  private panel?: ActionsModal;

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

  vaultRoot(): string {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) throw new Error('仓库动作仅支持本地桌面仓库。');
    return adapter.getBasePath();
  }

  openActions(): void {
    this.panel ??= new ActionsModal(this.app, this);
    if (!this.panel.containerEl.isConnected) this.panel.open();
  }

  release(panel: ActionsModal): void {
    if (this.panel === panel) this.panel = undefined;
  }

  runAction(id: string): void {
    if (this.panel?.running || this.panel?.containerEl.isConnected) return this.openActions();
    const action = this.actions.find(item => item.id === id);
    if (!action) { new Notice('找不到动作：' + id); return; }
    this.panel = new ActionsModal(this.app, this, action);
    this.openActions();
  }

  onunload(): void {
    this.panel?.close();
    this.panel = undefined;
  }
}
