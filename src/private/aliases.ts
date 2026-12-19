import { App, TFile } from 'obsidian';
import { isPrivatePlaceholder, PRIVATE_PLACEHOLDER, registerPrivateAlias } from './policy';

export async function refreshPrivateAlias(app: App, file: TFile): Promise<boolean> {
  if (file.extension !== 'md' || file.stat.size !== PRIVATE_PLACEHOLDER.length) {
    return false;
  }
  const marked = isPrivatePlaceholder(await app.vault.cachedRead(file));
  if (marked) registerPrivateAlias(file.path);
  return marked;
}

export async function scanPrivateAliases(app: App): Promise<void> {
  await Promise.all(app.vault.getMarkdownFiles()
    .filter(file => file.stat.size === PRIVATE_PLACEHOLDER.length)
    .map(file => refreshPrivateAlias(app, file)));
}
