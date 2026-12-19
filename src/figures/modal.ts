import { App, Modal, Setting, SuggestModal } from 'obsidian';
import { visualLabel, type VisualBlock } from './source';

export class CaptionModal extends Modal {
  constructor(app: App, private caption: string, private save: (caption: string) => void) { super(app); }
  onOpen(): void {
    this.setTitle('图表题注');
    this.modalEl.addClass('nw-caption-modal');
    new Setting(this.contentEl).setName('题注文字').setDesc('可留空；编号会随文稿中的顺序自动更新。').addTextArea(t => {
      t.setValue(this.caption).onChange(v => { this.caption = v; });
      t.inputEl.maxLength = 2000; t.inputEl.rows = 3; t.inputEl.focus();
    });
    new Setting(this.contentEl).addButton(b => b.setButtonText('保存').setCta().onClick(() => { this.close(); this.save(this.caption.trim()); }));
  }
  onClose(): void { this.contentEl.empty(); }
}

export class VisualPicker extends SuggestModal<VisualBlock> {
  constructor(app: App, private blocks: VisualBlock[], private choose: (block: VisualBlock) => void, title: string) { super(app); this.setPlaceholder(title); }
  getSuggestions(query: string): VisualBlock[] { return this.blocks.filter(b => `${visualLabel(b)} ${b.meta.caption ?? ''} ${b.meta.id ?? ''}`.toLowerCase().includes(query.toLowerCase())); }
  renderSuggestion(block: VisualBlock, el: HTMLElement): void {
    el.createDiv({ text: visualLabel(block) + (block.meta.caption ? ` · ${block.meta.caption}` : '') });
    el.createEl('small', { text: `第 ${block.line + 1} 行${block.duplicate ? ' · 标识重复，选择后会重新分配' : ''}` });
  }
  onChooseSuggestion(block: VisualBlock): void { this.choose(block); }
}
