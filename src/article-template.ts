import type { App, MarkdownView, TFile } from 'obsidian';
import { isPrivatePath } from './private/policy';

export const ARTICLE_TEMPLATE = '00 Assets/03 Templates/Article.md';
type DateFormatter = (format: string) => string;

export function renderArticleTemplate(source: string, title: string, formatDate: DateFormatter): string {
  const expand = (text: string): string => text.replace(/{{(title|date|time)(?::([^}\r\n]+))?}}/g, (token, kind: string, format?: string) => {
    if (kind === 'title') return format ? token : title;
    return formatDate(format || (kind === 'date' ? 'YYYY-MM-DD' : 'HH:mm'));
  });
  // Quote a title occupying an entire YAML scalar before expanding the other
  // placeholders. Filenames may contain YAML punctuation and quotation marks.
  const titleToken = /^([ \t]*[^\s:#][^:\r\n]*:[ \t]*)(?:"{{title}}"|'{{title}}'|{{title}})([ \t]*(?:#.*)?\r?)$/;
  const frontmatter = /^(\uFEFF?---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/;
  const header = frontmatter.exec(source);
  if (!header) return expand(source);
  const yaml = header[2].split('\n').map(line => {
    const scalar = titleToken.exec(line);
    return scalar ? scalar[1] + JSON.stringify(title) + expand(scalar[2]) : expand(line);
  }).join('\n');
  return header[1] + yaml + header[3] + expand(source.slice(header[0].length));
}

export async function readArticleTemplate(app: App): Promise<string> {
  const file = app.vault.getFileByPath(ARTICLE_TEMPLATE);
  if (!file) throw new Error(`找不到文稿模板：${ARTICLE_TEMPLATE}`);
  const source = await app.vault.read(file);
  if (!source.trim()) throw new Error(`文稿模板为空：${ARTICLE_TEMPLATE}`);
  return source;
}

export function isArticleNote(file: Pick<TFile, 'path' | 'extension'>): boolean {
  return file.path.startsWith('10 Source/') && file.extension.toLowerCase() === 'md' && !isPrivatePath(file.path);
}

function hasEditorContent(app: App, file: TFile): boolean {
  let found = false;
  app.workspace.iterateAllLeaves(leaf => {
    const view = leaf.view as Partial<MarkdownView>;
    if (view.file === file && view.editor?.getValue().trim()) found = true;
  });
  return found;
}

export async function fillNewArticle(app: App, file: TFile, formatDate: DateFormatter, active = () => true): Promise<boolean> {
  if (!active() || !isArticleNote(file) || (await app.vault.read(file)).trim()) return false;
  const source = await readArticleTemplate(app);
  if (!active() || app.vault.getFileByPath(file.path) !== file || !isArticleNote(file)) return false;
  let applied = false;
  await app.vault.process(file, current => {
    // process checks the latest disk contents; also protect unsaved editor input.
    if (!active() || !isArticleNote(file) || current.trim() || hasEditorContent(app, file)) return current;
    const rendered = renderArticleTemplate(source, file.basename, formatDate);
    applied = true;
    return rendered;
  });
  return applied;
}
