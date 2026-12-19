import type { App } from 'obsidian';

type Workbench = { suiteApi?: { version: number; prepareSync: () => Promise<void> } };

/** Synchronize encrypted edits before enumerating files for upload. */
export async function prepareWorkbenchSync(app: App): Promise<void> {
  const plugins = (app as App & { plugins?: { plugins?: Record<string, Workbench> } }).plugins?.plugins;
  const api = plugins?.['notes-workbench']?.suiteApi;
  if (api?.version === 1) await api.prepareSync();
}
