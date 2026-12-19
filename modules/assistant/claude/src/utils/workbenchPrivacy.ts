import type { App } from 'obsidian';
import { TFile } from 'obsidian';

type Workbench = { suiteApi?: { version: number; isPrivatePath: (path: string) => boolean } };

/** A suite-level privacy boundary for context sent to external AI providers. */
export function isPrivateNote(app: App | null | undefined, path: string | null | undefined): boolean {
  if (!path || !app) return false;
  const plugins = (app as App & { plugins?: { plugins?: Record<string, Workbench> } }).plugins?.plugins;
  const api = plugins?.['notes-workbench']?.suiteApi;
  if (api?.version === 1 && api.isPrivatePath(path)) return true;
  const normalized = path.replace(/\\/g, '/').toLowerCase();
  if (normalized.startsWith('20 private/') || normalized.endsWith('.nsec')) return true;
  const file = app.vault?.getAbstractFileByPath?.(path);
  // During plugin startup, fail closed for marker-sized Markdown entries.
  return file instanceof TFile && file.extension === 'md' && file.stat?.size === 36;
}
