export type ActionStep =
  | { kind: 'process'; program: string; args: string[]; label?: string }
  | { kind: 'publication'; phase: 'source' | 'local' | 'prepare' | 'complete' }
  | { kind: 'obsidian'; commandId: string };

export interface RepositoryAction {
  id: string;
  name: string;
  description: string;
  cwd: string;
  steps: ActionStep[];
  confirm: boolean;
  input?: { label: string; initial: string };
}

const INPUT = '{{input}}';

export function actionArgs(args: string[], input: string): string[] {
  return args.map(arg => arg.replaceAll(INPUT, input));
}

export function parseActions(value: unknown): RepositoryAction[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('动作配置必须是 JSON 对象。');
  const config = value as Record<string, unknown>;
  if (![1, 2].includes(config.version as number) || !Array.isArray(config.actions)) throw new Error('动作配置需要 version: 2 和 actions 数组。');
  const ids = new Set<string>();
  return config.actions.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`第 ${index + 1} 个动作不是对象。`);
    const action = entry as Record<string, unknown>;
    const id = action.id;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) || ids.has(id)) throw new Error(`第 ${index + 1} 个动作的 id 无效或重复。`);
    ids.add(id);
    if (typeof action.name !== 'string' || !action.name.trim()) throw new Error(`${id} 缺少名称。`);
    if (action.description !== undefined && typeof action.description !== 'string') throw new Error(`${id} 的 description 必须是文字。`);
    if (typeof action.cwd !== 'string' || !action.cwd.trim() || action.cwd.startsWith('/') || action.cwd.split(/[\\/]/).some(part => part === '..')) throw new Error(`${id} 的 cwd 必须是仓库内目录。`);
    if (action.confirm !== undefined && typeof action.confirm !== 'boolean') throw new Error(`${id} 的 confirm 必须是布尔值。`);
    // Version 1 remains readable so personal actions do not need immediate migration.
    const rawSteps = config.version === 1 ? [{ kind: 'process', program: action.program, args: action.args }] : action.steps;
    if (!Array.isArray(rawSteps) || !rawSteps.length) throw new Error(`${id} 至少需要一个步骤。`);
    const steps: ActionStep[] = rawSteps.map((value, stepIndex) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${id} 的第 ${stepIndex + 1} 步无效。`);
      const step = value as Record<string, unknown>;
      if (step.kind === 'publication') {
        if (step.phase !== 'source' && step.phase !== 'local' && step.phase !== 'prepare' && step.phase !== 'complete') throw new Error(`${id} 的发布步骤无效。`);
        return { kind: 'publication', phase: step.phase };
      }
      if (step.kind === 'obsidian') {
        if (typeof step.commandId !== 'string' || !step.commandId.trim()) throw new Error(`${id} 缺少 Obsidian 命令 ID。`);
        return { kind: 'obsidian', commandId: step.commandId.trim() };
      }
      if (step.kind !== 'process' || typeof step.program !== 'string' || !step.program.trim()) throw new Error(`${id} 缺少要运行的程序。`);
      if (!Array.isArray(step.args) || !step.args.every(arg => typeof arg === 'string')) throw new Error(`${id} 的 args 必须是字符串数组。`);
      const label = typeof step.label === 'string' ? step.label.trim() : '';
      return { kind: 'process', program: step.program.trim(), args: step.args, ...(label ? { label } : {}) };
    });
    if (steps.some(step => step.kind === 'obsidian') && steps.length !== 1) throw new Error(`${id} 的 Obsidian 命令必须单独作为一个动作；命令面板不会等待异步插件命令完成。`);
    const publication = steps.filter(step => step.kind === 'publication');
    const local = publication.length === 1 && steps[0].kind === 'publication' && ['local', 'source'].includes(steps[0].phase);
    if (!local && publication.length && (publication.length !== 2 || steps[0].kind !== 'publication' || steps[0].phase !== 'prepare' ||
        steps.at(-1)?.kind !== 'publication' || (steps.at(-1) as { phase: string }).phase !== 'complete')) {
      throw new Error(`${id} 必须以准备发布开始、以完成发布结束。`);
    }
    let input: RepositoryAction['input'];
    if (action.input !== undefined) {
      if (!action.input || typeof action.input !== 'object' || Array.isArray(action.input)) throw new Error(`${id} 的 input 必须是对象。`);
      const value = action.input as Record<string, unknown>;
      if (typeof value.label !== 'string' || !value.label.trim() || (value.initial !== undefined && typeof value.initial !== 'string')) throw new Error(`${id} 的 input 需要 label 和可选 initial。`);
      input = { label: value.label.trim(), initial: (value.initial as string | undefined) ?? '' };
    }
    if (steps.some(step => step.kind === 'process' && step.args.some(arg => arg.includes(INPUT))) && !input) throw new Error(`${id} 使用了 ${INPUT}，但没有定义 input。`);
    if (input && steps[0].kind === 'obsidian') throw new Error(`${id} 的 Obsidian 命令不接受动作输入。`);
    return {
      id,
      name: action.name.trim(),
      description: action.description ?? '',
      cwd: action.cwd,
      steps,
      confirm: action.confirm !== false || Boolean(input) || publication.some(step => step.phase !== 'local'),
      input,
    };
  });
}
