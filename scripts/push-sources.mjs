import { execFileSync } from 'node:child_process';
import { checkNotes } from '../src/remote-notes.ts';
import { checkPendingHistory } from './notes-history.mjs';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const repo = JSON.parse(readFileSync('.blog/package.json', 'utf8')).privateRepository;
if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('请配置私有博客仓库。');
const origin = 'git@github.com:' + repo + '.git';
const run = (program, ...args) => execFileSync(program, args, { encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }).trim();
const git = (...args) => run('git', ...args);
if (git('rev-parse', '--show-toplevel') !== resolve('.') || git('branch', '--show-current') !== 'main' ||
    git('remote', 'get-url', '--push', '--all', 'origin') !== origin) throw new Error('远端或分支不匹配，已停止推送。');
if (git('diff', '--cached', '--name-only')) throw new Error('远程构建仓库存在已暂存的修改，请先处理。');
if (git('ls-files', '--', '.blog/notes/.managed') !== '.blog/notes/.managed') throw new Error('私有仓库未跟踪稿件标记。');
await checkNotes('.blog/notes');
const changed = git('status', '--porcelain', '--untracked-files=all', '--', '.blog/notes');
if (!changed && git('rev-parse', 'HEAD') === git('rev-parse', 'origin/main')) {
  console.log('原稿没有变化，未推送或触发新构建。');
  process.exit(0);
}
const remote = JSON.parse(run('gh', 'api', 'repos/' + repo));
if (remote.full_name !== repo || remote.visibility !== 'private' || !remote.private) throw new Error('未确认仓库为私有，未推送。');
const head = remote.default_branch;
if (head !== 'main') throw new Error('远端默认分支不匹配。');
const ref = run('gh', 'api', 'repos/' + repo + '/git/ref/heads/main', '--jq', '.object.sha');
const before = git('rev-parse', 'HEAD');
if (before !== ref) checkPendingHistory(git, ref, before);
if (changed) {
  git('add', '-A', '--', '.blog/notes');
  git('commit', '-m', 'Sync authorized Markdown sources', '--', '.blog/notes');
}
const commit = git('rev-parse', 'HEAD');
if (commit === ref) {
  console.log('原稿没有变化，未推送或触发新构建。');
} else {
  if (before !== commit) checkPendingHistory(git, before, commit);
  git('push', 'origin', commit + ':refs/heads/main');
  console.log('已推送。构建结果见 https://github.com/' + repo + '/actions');
}
