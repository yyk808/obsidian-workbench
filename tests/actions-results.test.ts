import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActionStep } from '../modules/workflow/actions/src/config';
import { runCommand, runSteps, type StepUpdate } from '../modules/workflow/actions/src/runner';
import { summarize } from '../modules/workflow/actions/src/results';

const status: ActionStep = { kind: 'process', program: 'git', args: ['status', '--short'] };

test('short status preserves the index column and displays UTF-8, renames and conflicts', async () => {
  const output = await runCommand(process.execPath, ['-e', 'console.log(" M file.txt")'], '.');
  assert.equal(output, ' M file.txt');
  const report = summarize(status, output + '\nA  new\n?? "\\347\\254\\224\\350\\256\\260.md"\nR  a -> b\nMM both\nUU conflict');
  assert.deepEqual(report.changes, [
    { action: '修改', stage: '未暂存', path: 'file.txt' },
    { action: '新增', stage: '已暂存', path: 'new' },
    { action: '未跟踪', stage: '', path: '笔记.md' },
    { action: '重命名', stage: '已暂存', path: 'a → b' },
    { action: '修改', stage: '部分暂存', path: 'both' },
    { action: '冲突', stage: '', path: 'conflict' }
  ]);
  assert.equal(summarize(status, '').summary, '没有待提交的变更');
  assert.equal(summarize(status, 'unexpected\n M file').changes, undefined);
});

test('Hugo and publication results expose counts without losing warnings', () => {
  const hugo: ActionStep = { kind: 'process', program: 'hugo', args: [] };
  const output = 'Start building sites …\n     │ EN\n Pages │  19\n Static files  │ 31\n Cleaned │  0\nTotal in 42 ms';
  assert.deepEqual(summarize(hugo, output).metrics, [['页面', '19'], ['静态文件', '31']]);
  const local = summarize({ kind: 'publication', phase: 'local' },
    '公开 4 篇，彩蛋 1 篇。渲染 0 篇，复用 5 篇。还有 3 张图片待部署时上传。');
  assert.deepEqual(local.metrics, [['公开', '4'], ['彩蛋', '1'], ['渲染', '0'], ['复用', '5']]);
  assert.match(local.summary, /3 张图片/);
  const source = summarize({ kind: 'publication', phase: 'source' }, '已整理 5 篇授权原稿，上传 0 张图片，复用 2 张。');
  assert.deepEqual(source.metrics, [['授权原稿', '5'], ['上传图片', '0'], ['复用图片', '2']]);
  const push: ActionStep = { kind: 'process', program: 'node', args: ['.workbench/scripts/push-sources.mjs'] };
  assert.equal(summarize(push, '已推送。构建结果见 https://github.com/example/notes/actions').link, 'https://github.com/example/notes/actions');
  assert.equal(summarize(push, '已推送。构建结果见 https://example.org').link, undefined);
});

test('progress preserves completed steps on failure and stops before the next step', async () => {
  const events: StepUpdate[] = [];
  const bridge = {
    generateLocal: async (progress: (s: string) => void) => { progress('1/2 · 渲染'); return 'done'; },
    preparePublication: async () => 'unused', completePublication: async () => {}, cancelPublication: () => {}
  };
  await assert.rejects(runSteps([{ kind: 'publication', phase: 'local' }, status, status], '', '.', bridge,
    event => events.push(event), async () => { throw new Error('failed'); }), /failed/);
  assert.deepEqual(events, [
    { type: 'start', index: 0 },
    { type: 'progress', index: 0, text: '1/2 · 渲染' },
    { type: 'done', index: 0, output: 'done' },
    { type: 'start', index: 1 }
  ]);
});
