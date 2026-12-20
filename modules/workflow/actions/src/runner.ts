import { execFile } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { actionArgs, type ActionStep } from './config';

export interface PublicationBridge {
  previewSources?(): Promise<{ output: Map<string, string>; pending: number; remoteImages: number }>;
  exportSources?(progress: (text: string) => void): Promise<string>;
  generateLocal?(progress: (text: string) => void): Promise<string>;
  preparePublication(progress: (text: string) => void): Promise<string>;
  completePublication(ticket: string): Promise<void>;
  cancelPublication(ticket: string): void;
}

export function stepName(step: ActionStep): string {
  if (step.kind === 'obsidian') return step.commandId;
  if (step.kind === 'process') {
    if (step.label) return step.label;
    if (step.program === 'git' && step.args[0] === 'status') return '工作区变更';
    if (step.program === 'hugo') return 'Hugo 构建';
    return step.program;
  }
  return {
    source: '整理原稿和图片', local: '增量生成文章', prepare: '准备文章和图床', complete: '登记线上图片'
  }[step.phase];
}

export type StepUpdate =
  | { index: number; type: 'start' }
  | { index: number; type: 'progress'; text: string }
  | { index: number; type: 'done'; output: string };

/** Await the actual plugin promise; command-palette dispatch cannot be used as a deployment gate. */
export async function runSteps(steps: ActionStep[], input: string, cwd: string, bridge: PublicationBridge | undefined,
  report: (update: StepUpdate) => void, run = runCommand): Promise<void> {
  let ticket: string | undefined;
  try {
    for (const [index, step] of steps.entries()) {
      if (step.kind === 'obsidian') throw new Error('Obsidian 命令不能与其他步骤串联。');
      report({ index, type: 'start' });
      const progress = (text: string) => report({ index, type: 'progress', text });
      let output: string;
      if (step.kind === 'process') {
        output = await run(step.program, actionArgs(step.args, input), cwd);
      } else {
        if (!bridge) throw new Error('请启用并更新“文稿与发布”插件。');
        if (step.phase === 'local' || step.phase === 'source') {
          const task = step.phase === 'local' ? bridge.generateLocal : bridge.exportSources;
          if (!task) throw new Error('请更新“文稿与发布”插件。');
          output = await task.call(bridge, progress);
        } else if (step.phase === 'prepare') {
          ticket = await bridge.preparePublication(progress);
          output = '图片上传、验证和文章生成完成。';
        } else {
          if (!ticket) throw new Error('缺少本次发布记录。');
          await bridge.completePublication(ticket);
          ticket = undefined;
          output = '已记录本次上线的图片链接。';
        }
      }
      report({ index, type: 'done', output });
    }
  } finally {
    if (ticket) bridge?.cancelPublication(ticket);
  }
}

export async function repositoryDirectory(root: string, relative: string): Promise<string> {
  const canonicalRoot = await fs.realpath(root);
  const candidate = await fs.realpath(path.resolve(canonicalRoot, relative));
  if (candidate !== canonicalRoot && !candidate.startsWith(canonicalRoot + path.sep)) {
    throw new Error('动作目录必须位于当前仓库内。');
  }
  return candidate;
}

export function runCommand(program: string, args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const searchPath = [process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(path.delimiter);
    execFile(program, args, {
      cwd,
      timeout: 300_000,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, PATH: searchPath, GIT_TERMINAL_PROMPT: '0' },
    }, (error, stdout, stderr) => {
      const output = [stdout, stderr].filter(Boolean).join('\n').trimEnd();
      if (error) reject(new Error(`${program} 退出失败：${error.message}${output ? `\n${output}` : ''}`));
      else resolve(output);
    });
  });
}
