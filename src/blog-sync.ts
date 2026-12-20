import { noteName } from './remote-notes.ts';

const notes = '.blog/notes/';
const workflow = '.github/workflows/blog.yml';

// Only deployable inputs, never the entire vault, a nested checkout or generated output.
export function blogFile(file: string): 'note' | 'code' | undefined {
  if (file.startsWith(notes)) return noteName.test(file.slice(notes.length)) ? 'note' : undefined;
  if (file === workflow) return 'code';
  if (!file.startsWith('.blog/')) return;
  const name = file.slice('.blog/'.length);
  if (name.split('/').some(part => !part || part.startsWith('.') || part === 'node_modules')) return;
  if (/^(?:build\.mjs|verify(?:-[\w-]+)?\.mjs|package(?:-lock)?\.json|hugo\.toml|wrangler\.jsonc|content\/cv\.md)$/.test(name) ||
      /^(?:src|workbench)\/.+\.(?:m?js|ts|css|html|js\.txt)$/.test(name) ||
      name === 'workbench/pages/assets/sources.json' ||
      name === 'themes/geometry-notes/static/img/ant-group.png' ||
      name === 'themes/geometry-notes/static/img/teleai.png' ||
      /^themes\/[^/]+\/(?:theme\.toml|layouts\/.+\.html|static\/.+\.(?:css|js|svg)|static\/img\/(?:home-paper|profile-steps)\.webp)$/.test(name)) return 'code';
}

export type GitRead = (...args: string[]) => string | Promise<string>;
export interface BlogChange { file: string; status: string }

// Both the confirmation and the push use the same paths and include new files.
// -z preserves non-ASCII names without interpreting Git's quoted paths.
export async function blogChanges(git: GitRead, base: string): Promise<BlogChange[]> {
  const paths = ['--', '.blog', workflow];
  const [tracked, untracked] = await Promise.all([
    git('diff', '--name-status', '--no-renames', '-z', base, ...paths),
    git('ls-files', '--others', '--exclude-standard', '-z', ...paths)
  ]);
  const changes = new Map<string, string>();
  const fields = tracked.split('\0');
  for (let i = 0; i < fields.length - 1; i += 2) changes.set(fields[i + 1], fields[i]);
  for (const file of untracked.split('\0')) if (file) changes.set(file, 'A');
  return [...changes].filter(([file]) => blogFile(file)).map(([file, status]) => ({ file, status }));
}
