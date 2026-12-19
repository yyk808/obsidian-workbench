import { App, Modal, Notice, Setting } from 'obsidian';
import { emptyModel, type TableModel } from './model';

export class TableSizeModal extends Modal {
  constructor(app: App, private submit: (model: TableModel) => void) { super(app); }
  onOpen(): void {
    this.setTitle('插入表格'); this.modalEl.addClass('nw-table-picker');
    const status = this.contentEl.createDiv({ cls: 'nw-table-size', text: '移动到格子上选择行列数' });
    const grid = this.contentEl.createDiv({ cls: 'nw-size-grid', attr: { role: 'group', 'aria-label': '选择表格尺寸' } });
    const highlight = (r: number, c: number) => {
      status.setText(`${r} 行 × ${c} 列（第一行为表头）`);
      grid.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.classList.toggle('is-selected', Number(b.dataset.row) <= r && Number(b.dataset.col) <= c));
    };
    for (let r = 1; r <= 8; r++) for (let c = 1; c <= 10; c++) {
      const b = grid.createEl('button', { attr: { 'aria-label': `${r} 行 ${c} 列`, title: `${r} 行 × ${c} 列`, 'data-row': String(r), 'data-col': String(c) } });
      b.addEventListener('pointerenter', () => highlight(r, c));
      b.addEventListener('focus', () => highlight(r, c));
      b.addEventListener('click', () => { this.close(); this.submit(emptyModel(r, c)); });
      b.addEventListener('keydown', e => {
        const dr = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        const dc = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (dr || dc) { e.preventDefault(); grid.querySelector<HTMLButtonElement>(`[data-row="${Math.max(1, Math.min(8, r + dr))}"][data-col="${Math.max(1, Math.min(10, c + dc))}"]`)?.focus(); }
      });
    }
    let rows = 4, cols = 3;
    new Setting(this.contentEl).setName('自定尺寸（行 × 列）').addText(t => {
      t.inputEl.type = 'number'; t.inputEl.min = '1'; t.inputEl.max = '200'; t.inputEl.setAttribute('aria-label', '行数');
      t.setValue('4').onChange(v => { rows = Number(v); });
    }).addText(t => {
      t.inputEl.type = 'number'; t.inputEl.min = '1'; t.inputEl.max = '30'; t.inputEl.setAttribute('aria-label', '列数');
      t.setValue('3').onChange(v => { cols = Number(v); });
    });
    new Setting(this.contentEl).addButton(b => b.setButtonText('插入表格').setCta().onClick(() => {
      if (!Number.isInteger(rows) || rows < 1 || rows > 200 || !Number.isInteger(cols) || cols < 1 || cols > 30) { new Notice('请输入 1–200 行、1–30 列。'); return; }
      this.close(); this.submit(emptyModel(rows, cols));
    }));
  }
  onClose(): void { this.contentEl.empty(); }
}
