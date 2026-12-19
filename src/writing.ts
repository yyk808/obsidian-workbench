import { Modal, Notice, Setting, TFile, moment, normalizePath, type App, type Plugin } from 'obsidian';
import type momentFactory from 'moment';
import { fillNewArticle, isArticleNote, readArticleTemplate, renderArticleTemplate } from './article-template';

const currentTime = (): momentFactory.Moment => (moment as unknown as typeof momentFactory)();

class NewDraftModal extends Modal {
  private title = '';
  constructor(app: App) { super(app); }
  onOpen(): void {
    this.setTitle('新建文稿');
    new Setting(this.contentEl).setName('标题').addText(input => {
      input.setPlaceholder('文章标题').onChange(value => { this.title = value.trim(); });
      input.inputEl.focus();
    });
    new Setting(this.contentEl).addButton(button => button.setButtonText('开始写作').setCta().onClick(async () => {
      if (!this.title || /[\\/:*?"<>|\n\r]/.test(this.title) || this.title.startsWith('.')) { new Notice('请填写有效的文稿标题。'); return; }
      button.setDisabled(true);
      try {
        const title = this.title;
        const source = await readArticleTemplate(this.app);
        const now = currentTime();
        const folder = '10 Source/00 Drafts';
        if (!this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
        const path = normalizePath(`${folder}/${title}.md`);
        if (this.app.vault.getAbstractFileByPath(path)) throw new Error('同名文稿已存在。');
        const file = await this.app.vault.create(path, renderArticleTemplate(source, title, format => now.format(format)));
        await this.app.workspace.getLeaf(false).openFile(file);
        this.close();
      } catch (error) { new Notice(String(error)); }
      finally { button.setDisabled(false); }
    }));
  }
  onClose(): void { this.contentEl.empty(); }
}

export function registerWriting(plugin: Plugin): void {
  let active = true;
  plugin.register(() => { active = false; });
  // Vault loading also emits create events. Subscribe only once the vault's
  // initial layout is ready, so existing empty notes are never backfilled.
  plugin.app.workspace.onLayoutReady(() => {
    if (!active) return;
    plugin.registerEvent(plugin.app.vault.on('create', file => {
      if (!(file instanceof TFile) || !isArticleNote(file)) return;
      const now = currentTime();
      void fillNewArticle(plugin.app, file, format => now.format(format), () => active)
        .catch(error => { if (active) new Notice(`自动套用文稿模板失败：${String(error)}`); });
    }));
  });
  plugin.addCommand({
    id: 'format-selection', name: '整理选中文字（手动）',
    callback: () => {
      const commands = (plugin.app as App & { commands: { executeCommandById(id: string): boolean } }).commands;
      if (!commands.executeCommandById('notes-input:easy-typing-format-selection')) new Notice('请启用 工坊输入，并选中需要整理的文字。');
    }
  });
  plugin.addCommand({ id: 'new-draft', name: '新建文稿', callback: () => new NewDraftModal(plugin.app).open() });
  plugin.addCommand({
    id: 'chinese-quotes', name: '为选中文本加中文引号',
    editorCallback: editor => {
      const selection = editor.getSelection();
      if (!selection) { new Notice('请先选中文本。'); return; }
      editor.replaceSelection(`「${selection}」`);
    }
  });
  plugin.addCommand({
    id: 'insert-callout', name: '插入提示块',
    editorCallback: editor => {
      const selection = editor.getSelection();
      editor.replaceSelection(`> [!note] 提示\n${(selection || '在这里写提示内容。').split('\n').map(line => '> ' + line).join('\n')}\n`);
    }
  });
}
