import { blogFile } from '../src/blog-sync.ts';

// An end-to-end diff misses files added and removed between failed pushes.
export function checkPendingHistory(git, base, head) {
  git('merge-base', '--is-ancestor', base, head);
  for (const line of git('rev-list', '--parents', base + '..' + head).split('\n').filter(Boolean)) {
    const [commit, parent, merge] = line.split(' ');
    if (!parent || merge) throw new Error('待推送历史含非线性提交，请先检查。');
    const fields = git('diff-tree', '--no-renames', '-r', '--raw', '-z', parent, commit).split('\0');
    for (let i = 0; i < fields.length - 1; i += 2) {
      const [, mode] = fields[i].split(' ');
      const file = fields[i + 1];
      if (!['100644', '000000'].includes(mode) || !blogFile(file)) {
        throw new Error('待推送提交包含博客代码和授权原稿以外的变更，或文件类型异常，请先检查。');
      }
    }
  }
}
