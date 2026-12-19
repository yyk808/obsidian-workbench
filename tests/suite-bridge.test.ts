import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { App } from 'obsidian';
import { prepareWorkbenchSync } from '../modules/storage/sync/src/workbenchBridge.ts';

test('sync waits for encrypted workbench edits and stops on save failure', async () => {
  const calls: string[] = [];
  const app = { plugins: { plugins: { 'notes-workbench': { suiteApi: {
    version: 1,
    prepareSync: async () => { calls.push('saved'); },
  } } } } } as unknown as App;
  await prepareWorkbenchSync(app);
  assert.deepEqual(calls, ['saved']);
  (app as any).plugins.plugins['notes-workbench'].suiteApi.prepareSync = async () => { throw new Error('save failed'); };
  await assert.rejects(prepareWorkbenchSync(app), /save failed/);
});
