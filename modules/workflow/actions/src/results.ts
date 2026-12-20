import type { ActionStep } from './config';

type Change = { action: string; path: string; stage: string };
type Result = {
  summary: string;
  metrics?: [string, string][];
  changes?: Change[];
  link?: string;
};

const gitLabels: Record<string, string> = {
  M: '修改', A: '新增', D: '删除', R: '重命名', C: '复制', T: '类型变化', '?': '未跟踪', '!': '忽略'
};

function gitPath(value: string): string {
  // Git quotes non-ASCII paths as octal UTF-8, including each side of a rename.
  if (!value.startsWith('"') || !value.endsWith('"')) return value;
  return value.slice(1, -1).replace(/(?:\\[0-7]{3})+|\\./g, part => {
    if (part.length === 2) return part[1] === '"' || part[1] === '\\' ? part[1] : part;
    return Buffer.from(part.split('\\').slice(1).map(octal => parseInt(octal, 8))).toString();
  });
}

function gitChange(line: string): Change | undefined {
  const match = /^([ MADRCTU?!])([ MADRCTU?!]) (.+)$/.exec(line);
  if (!match) return;
  const [, index, tree, file] = match;
  const conflict = index === 'U' || tree === 'U' || index + tree === 'AA' || index + tree === 'DD';
  const action = conflict ? '冲突' : gitLabels[tree] || gitLabels[index];
  if (!action) return;
  const stage = conflict || index === '?' || index === '!' ? '' : index === ' ' ? '未暂存' :
    tree === ' ' ? '已暂存' : '部分暂存';
  const path = /[RC]/.test(index + tree) ? file.split(' -> ').map(gitPath).join(' → ') : gitPath(file);
  return { action, stage, path };
}

const hugoStats: Record<string, string> = {
  Pages: '页面', 'Paginator pages': '分页', 'Non-page files': '其他文件',
  'Static files': '静态文件', 'Processed images': '处理图片', Aliases: '别名', Cleaned: '清理'
};

export function summarize(step: ActionStep, output: string): Result {
  const text = output.replace(/\x1b\[[0-9;]*m/g, '').trimEnd();
  const lines = text.split(/\r?\n/);
  if (step.kind === 'process' && step.program === 'git' && step.args[0] === 'status' && step.args.includes('--short')) {
    if (!text) return { summary: '没有待提交的变更' };
    const changes = lines.map(gitChange).filter((item): item is Change => !!item);
    if (changes.length === lines.length) return { summary: changes.length + ' 项变更', changes };
  }
  if (step.kind === 'publication') {
    const source = /^已整理 (\d+) 篇授权原稿，上传 (\d+) 张图片，复用 (\d+) 张。$/.exec(text);
    if (source) return { summary: '', metrics: [['授权原稿', source[1]], ['上传图片', source[2]], ['复用图片', source[3]]] };
    const local = /^公开 (\d+) 篇，彩蛋 (\d+) 篇。渲染 (\d+) 篇，复用 (\d+) 篇。(.*)$/.exec(text);
    if (local) return { summary: local[5], metrics: [
      ['公开', local[1]], ['彩蛋', local[2]], ['渲染', local[3]], ['复用', local[4]]
    ] };
  }
  if (step.kind === 'process' && (step.program === 'hugo' || step.args.some(arg => arg.endsWith('/build-blog.mjs')))) {
    const metrics: [string, string][] = [];
    for (const line of lines) {
      const [name, count] = line.split(/[│|]/).map(part => part.trim());
      if (Object.hasOwn(hugoStats, name) && /^\d+$/.test(count) && (name === 'Pages' || count !== '0')) {
        metrics.push([hugoStats[name], count]);
      }
    }
    if (metrics.length) return { summary: '', metrics };
  }
  if (step.kind === 'process' && step.args.some(arg => arg.endsWith('/push-sources.mjs'))) {
    const push = /^已推送。构建结果见 (https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions)$/m.exec(text);
    if (push) return { summary: '已推送，远程构建结果请在 GitHub 查看。', link: push[1] };
  }
  if (step.kind === 'process' && step.args.some(arg => arg.endsWith('/deploy-blog.mjs')) && !text.includes('已跳过')) {
    if (step.args.at(-1) === 'catalog') return { summary: '已同步彩蛋目录' };
    if (step.args.at(-1) === 'worker') {
      const version = /^Current Version ID:\s*([\da-f-]+)/im.exec(text);
      return { summary: '已部署 Worker 与公开站点' + (version ? ' · ' + version[1].slice(0, 8) : '') };
    }
  }
  if (!text) return { summary: '' };
  if (lines.length === 1 && text.length < 180) return { summary: text.trim() };
  return { summary: '共 ' + lines.length + ' 行输出' };
}

export function renderResult(parent: HTMLElement, step: ActionStep, output: string, failed = false): void {
  const result: Result = failed ? { summary: output.match(/^Error: (.+)$/m)?.[1] || output.split('\n')[0] } : summarize(step, output);
  if (result.summary) parent.createDiv({ cls: 'nw-action-summary', text: result.summary });
  if (result.link) parent.createEl('a', { href: result.link, text: '查看 GitHub Actions ↗', attr: { target: '_blank', rel: 'noopener' } });
  if (result.metrics) {
    const stats = parent.createDiv({ cls: 'nw-action-metrics' });
    for (const [label, value] of result.metrics) {
      const stat = stats.createDiv();
      stat.createEl('strong', { text: value });
      stat.createSpan({ text: label });
    }
  }
  if (result.changes) {
    const list = parent.createDiv({ cls: 'nw-action-files' });
    for (const { action, path, stage } of result.changes) {
      const row = list.createDiv({ cls: 'nw-change-row' });
      row.createSpan({ text: action }).dataset.action = action;
      row.createDiv({ text: path });
      if (stage) row.createEl('small', { text: stage });
    }
  }
  if (output && output !== result.summary) {
    const log = parent.createEl('details', { cls: 'nw-action-log' });
    log.createEl('summary', { text: failed ? '错误详情' : '原始输出' });
    log.createEl('pre', { text: output });
  }
}
