import { setIcon } from 'obsidian';
import type { ActionStep } from './config';
import { stepName, type StepUpdate } from './runner';
import { renderResult } from './results';

function elapsed(since: number): string {
  const ms = performance.now() - since;
  return ms < 1000 ? Math.round(ms) + ' 毫秒' : (ms / 1000).toFixed(1) + ' 秒';
}

function createStep(list: HTMLElement, track: HTMLElement, step: ActionStep) {
  const segment = track.createDiv();
  const row = list.createDiv({ cls: 'nw-action-step' });
  const icon = row.createSpan({ cls: 'nw-action-icon' });
  row.createEl('strong', { text: stepName(step) });
  const status = row.createEl('small');
  const detail = row.createDiv({ cls: 'nw-action-detail' });
  const state = (name: string, symbol: string, label: string) => {
    row.dataset.state = segment.dataset.state = name;
    setIcon(icon, symbol);
    status.setText(label);
  };
  state('waiting', 'circle', '等待中');
  return { state, detail, status, step };
}

/** Keep each row in place as work finishes, even if a later step fails. */
export function showProgress(parent: HTMLElement, steps: ActionStep[]) {
  const header = parent.createDiv({ cls: 'nw-action-status' });
  const label = header.createEl('strong', { text: '准备执行', attr: { role: 'status' } });
  const timing = header.createSpan();
  const track = parent.createDiv({ cls: 'nw-action-track', attr: { role: 'progressbar',
    'aria-label': '已完成步骤', 'aria-valuemin': '0', 'aria-valuemax': String(steps.length), 'aria-valuenow': '0' } });
  const list = parent.createDiv({ cls: 'nw-action-list' });
  const rows = steps.map(step => createStep(list, track, step));
  const started = performance.now();
  const updateTime = () => timing.setText('用时 ' + ((performance.now() - started) / 1000).toFixed(1) + ' 秒');
  updateTime();
  const timer = window.setInterval(updateTime, 200);
  let active = -1;
  let stepStart = started;

  function report(event: StepUpdate) {
    const { index } = event;
    const row = rows[index];
    if (event.type === 'start') {
      active = index;
      stepStart = performance.now();
      label.setText('正在执行 · 第 ' + (index + 1) + ' / ' + rows.length + ' 步');
      row.state('running', 'loader-circle', '进行中');
    } else if (event.type === 'progress') {
      if (index === active) row.detail.setText(event.text);
    } else {
      active = -1;
      row.state('done', 'circle-check', elapsed(stepStart));
      track.setAttribute('aria-valuenow', String(index + 1));
      row.detail.empty();
      renderResult(row.detail, row.step, event.output);
    }
  }

  function finish(error?: string) {
    window.clearInterval(timer);
    timing.setText('用时 ' + elapsed(started));
    if (error !== undefined) {
      header.dataset.state = 'failed';
      label.setText(active < 0 ? '未完成' : '第 ' + (active + 1) + ' 步未完成');
      if (active >= 0) {
        const row = rows[active];
        row.state('failed', 'circle-alert', '失败 · ' + elapsed(stepStart));
        row.detail.empty();
        renderResult(row.detail, row.step, error, true);
      } else {
        header.createDiv({ cls: 'nw-action-summary', text: error });
      }
      for (const row of rows.slice(active + 1)) row.status.setText('未执行');
    } else {
      header.dataset.state = 'done';
      label.setText(steps[0].kind === 'obsidian' ? '命令已触发' : '已完成 · ' + rows.length + ' / ' + rows.length + ' 步');
    }
  }

  return { report, finish };
}
