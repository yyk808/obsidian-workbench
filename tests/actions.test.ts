import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { actionArgs, parseActions } from '../modules/workflow/actions/src/config';
import { repositoryDirectory } from '../modules/workflow/actions/src/runner';

test('configured actions preserve command IDs and structured process arguments', () => {
  const actions = parseActions({ version: 2, actions: [
    { id: 'build', name: 'Build', cwd: '.', steps: [{ kind: 'obsidian', commandId: 'notes-workbench:build-site' }] },
    { id: 'check', name: 'Check', cwd: '.', steps: [{ kind: 'process', program: 'git', args: ['status', '--short'] }] },
  ] });
  assert.equal(actions[0].confirm, true);
  assert.deepEqual(actions[0].steps, [{ kind: 'obsidian', commandId: 'notes-workbench:build-site' }]);
  assert.deepEqual(actions[1].steps, [{ kind: 'process', program: 'git', args: ['status', '--short'] }]);
  assert.throws(() => parseActions({ version: 1, actions: [{ id: 'check', name: 'A', cwd: '.', program: 'git', args: [] }, { id: 'check', name: 'B', cwd: '.', program: 'git', args: [] }] }), /重复/);
  assert.throws(() => parseActions({ version: 1, actions: [{ id: 'escape', name: 'A', cwd: '../outside', program: 'git', args: [] }] }), /仓库内/);
  assert.throws(() => parseActions({ version: 1, actions: [{ id: 'bad', name: 'A', cwd: '.', program: 'git', args: 'status' }] }), /字符串数组/);
  assert.deepEqual(parseActions({ version: 1, actions: [{ id: 'legacy', name: 'Legacy', cwd: '.', program: 'git', args: ['status'] }] })[0].steps, [{ kind: 'process', program: 'git', args: ['status'] }]);
  assert.throws(() => parseActions({ version: 2, actions: [{ id: 'mixed', name: 'Mixed', cwd: '.', steps: [{ kind: 'obsidian', commandId: 'notes-workbench:build-site' }, { kind: 'process', program: 'hugo', args: [] }] }] }), /单独/);
  assert.throws(() => parseActions({ version: 2, actions: [{ id: 'input', name: 'Input', cwd: '.', steps: [{ kind: 'process', program: 'git', args: ['{{input}}'] }] }] }), /没有定义 input/);
  assert.deepEqual(actionArgs(['commit', '-m', '{{input}}'], 'Backup writing'), ['commit', '-m', 'Backup writing']);
});

test('action directory cannot leave the vault through a symlink', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'notes-actions-'));
  const outside = await mkdtemp(path.join(tmpdir(), 'notes-actions-outside-'));
  try {
    await mkdir(path.join(root, 'inside'));
    await symlink(outside, path.join(root, 'shortcut'));
    assert.equal(await repositoryDirectory(root, 'inside'), await realpath(path.join(root, 'inside')));
    await assert.rejects(repositoryDirectory(root, 'shortcut'), /仓库内/);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('local blog action awaits article generation and never enters the deployment lifecycle', async () => {
  const { readFile } = await import('node:fs/promises');
  const { runSteps } = await import('../modules/workflow/actions/src/runner');
  const actions = parseActions(JSON.parse(await readFile('actions.json', 'utf8')));
  const local = actions.find(action => action.id === 'generate-blog')!;
  const deploy = actions.find(action => action.id === 'deploy-blog')!;
  assert.equal(local.confirm, false);
  assert.equal(deploy.confirm, true);
  assert.equal(local.steps.length, 2);
  assert.deepEqual(local.steps[1], deploy.steps[1]);
  const events: string[] = [];
  const unexpected = () => { throw new Error('remote step'); };
  const bridge = {
    generateLocal: async () => { await Promise.resolve(); events.push('local'); return 'done'; },
    preparePublication: unexpected, completePublication: unexpected, cancelPublication: unexpected
  };
  const run = async (program: string) => { events.push(program); return ''; };
  await runSteps(local.steps, '', '.', bridge, () => {}, run);
  assert.deepEqual(events, ['local', 'node']);
  await assert.rejects(runSteps(local.steps, '', '.', { ...bridge, generateLocal: async () => { throw new Error('failed'); } }, () => {}, run), /failed/);
  assert.deepEqual(events, ['local', 'node']);
});

test('source sync requires confirmation and must finish before the private Git push', async () => {
  const { readFile } = await import('node:fs/promises');
  const { runSteps } = await import('../modules/workflow/actions/src/runner');
  const config = JSON.parse(await readFile('actions.json', 'utf8'));
  const source = config.actions.find((action: {id: string}) => action.id === 'remote-blog');
  source.confirm = false;
  const action = parseActions(config).find(a => a.id === 'remote-blog')!;
  assert.equal(action.confirm, true);
  const events: string[] = [];
  const unexpected = () => { throw new Error('unexpected deployment'); };
  const bridge = {
    exportSources: async () => { events.push('sources'); return 'prepared'; },
    preparePublication: unexpected, completePublication: unexpected, cancelPublication: unexpected
  };
  const run = async (_program: string, args: string[]) => { events.push(...args); return ''; };
  await runSteps(action.steps, '', '.', bridge, () => {}, run);
  assert.deepEqual(events, ['sources', '.workbench/scripts/push-sources.mjs']);
  await assert.rejects(runSteps(action.steps, '', '.', { ...bridge, exportSources: async () => { throw new Error('private'); } }, () => {}, run), /private/);
  assert.equal(events.length, 2);
});

test('repository actions never back up the site to a public remote', async () => {
  const { readFile } = await import('node:fs/promises');
  const actions = parseActions(JSON.parse(await readFile('actions.json', 'utf8')));
  assert.ok(!actions.some(a => a.id === 'backup-blog'));
  assert.equal(actions.find(a => a.id === 'remote-blog')?.cwd, '.');
});
