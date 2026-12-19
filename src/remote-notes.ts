import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const marker = 'notes-workbench\n';
export const noteName = /^[\p{L}\p{N}][\p{L}\p{N}_-]*\.md$/u;

// The export replaces this directory as a unit, including withdrawn posts.
// Refuse foreign files before uploading media or retiring the previous copy.
export async function checkNotes(directory: string, allowEmpty = false) {
  if (await fs.realpath(directory) !== path.resolve(directory)) throw new Error('稿件目录不能使用符号链接。');
  const entries = await fs.readdir(directory, { withFileTypes: true });
  if (allowEmpty && !entries.length) return;
  if (!entries.some(e => e.name === '.managed' && e.isFile()) ||
      await fs.readFile(path.join(directory, '.managed'), 'utf8') !== marker) {
    throw new Error('稿件目录缺少有效的工坊标记。');
  }
  for (const entry of entries) {
    if (entry.name === '.managed') continue;
    if (!entry.isFile() || !noteName.test(entry.name)) throw new Error('稿件目录含非文稿文件。');
    const body = await fs.readFile(path.join(directory, entry.name), 'utf8');
    const end = body.search(/\r?\n---\r?\n/);
    const header = end < 0 ? [] : body.slice(0, end).split(/\r?\n/);
    const slug = entry.name.slice(0, -3).normalize('NFC');
    if (header[0] !== '---' || !header.includes('publish: true') || !header.includes('draft: false') ||
        !header.includes('slug: ' + JSON.stringify(slug))) {
      throw new Error('稿件目录含无法识别的 Markdown，请先检查发布副本。');
    }
  }
}
