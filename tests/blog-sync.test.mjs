import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { blogChanges, blogFile } from '../src/blog-sync.ts';
import { checkPendingHistory } from '../scripts/notes-history.mjs';
import { compareNotes } from '../modules/workflow/actions/src/preview.ts';

test('publication preview shows additions, edits, withdrawals and visibility changes', () => {
  const note = (title, channel = 'tech', text = 'old') => '---\n' + JSON.stringify({title,channel}) + '\n---\n' + text;
  const old = new Map([['post',note('A')],['removed',note('B')],['stable',note('C')]]);
  const next = new Map([['post',note('A','hidden','new')],['new',note('D')],['stable',note('C')]]);
  const result = compareNotes(old,next,JSON.parse);
  assert.deepEqual(result.map(r=>r.action), ['修改','撤下','新增']);
  assert.equal(result[0].area, '技术 → 彩蛋');
  assert.match(result[0].details, /正文或图片、栏目/);
});

test('only publication inputs are eligible for a blog push', () => {
  for (const path of ['.github/workflows/blog.yml','.blog/verify-protections.mjs','.blog/workbench/font-shuffle.ts',
    '.blog/themes/geometry-notes/static/img/ant-group.png','.blog/themes/geometry-notes/static/img/teleai.png',
    '.blog/package-lock.json','.blog/themes/site/static/css/site.css','.blog/src/worker.mjs']) assert.equal(blogFile(path), 'code');
  for (const path of ['.blog/.env','.blog/workbench/.secret.ts','.blog/.hidden/catalog.json','.blog/node_modules/x/index.js',
    '.blog/public/writing/article.html','.blog/notes/secret.key','.blog/notes/.managed','.blog/content/writing/page.md',
    '.blog/static/writing/article.json','10 Source/draft.md','20 Private/test.md','.workbench/src/main.ts',
    '.blog/themes/geometry-notes/static/img/another.png','.github/workflows/other.yml']) assert.equal(blogFile(path), undefined);
});

test('the real push script submits code and notes together, supports code alone and leaves unrelated files untouched', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(),'blog-sync-')));
  t.after(() => rm(root, {recursive:true, force:true}));
  const write = async (file, text, mode=0o644) => {
    const dest=join(root,file);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,text,{mode});
  };
  const gitPath = execFileSync('which',['git'],{encoding:'utf8'}).trim();
  // Redirect the push to a bare local repository. Never permit network transports.
  const env = {...process.env, PATH:join(root,'bin')+':'+process.env.PATH, GIT_ALLOW_PROTOCOL:'file',
    GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null', GIT_BIN:gitPath, LOCAL_REMOTE:join(root,'bare')};
  const git = (...args) => execFileSync(gitPath,args,{cwd:root,encoding:'utf8',env}).trim();
  const push = () => execFileSync(process.execPath,[resolve('scripts/push-sources.mjs')],{cwd:root,encoding:'utf8',env,stdio:'pipe'});
  await write('bin/git', `#!/bin/sh
if [ "$1" = push ]; then exec "$GIT_BIN" push "$LOCAL_REMOTE" "$3"; fi
exec "$GIT_BIN" "$@"
`,0o755);
  await write('bin/gh', `#!/bin/sh
case "$2" in
  */git/ref/heads/main) exec "$GIT_BIN" --git-dir="$LOCAL_REMOTE" rev-parse refs/heads/main ;;
  *) echo '{"full_name":"example/fixture","visibility":"private","private":true,"default_branch":"main"}' ;;
esac
`,0o755);
  git('init','-q','-b','main');
  git('config','user.name','Test');
  git('config','user.email','test@example.org');
  git('remote','add','origin','git@github.com:example/fixture.git');
  await write('.blog/notes/.managed','notes-workbench\n');
  await write('.blog/package.json','{"privateRepository":"example/fixture"}');
  await write('.blog/build.mjs','// initial');
  git('add','.blog');git('commit','-qm','base');
  const base=git('rev-parse','HEAD');
  git('update-ref','refs/remotes/origin/main',base);
  git('clone','-q','--bare','.',env.LOCAL_REMOTE);
  await write('.blog/notes/post.md','---\npublish: true\ndraft: false\nslug: "post"\n---\nBody');
  await write('.blog/workbench/post.ts','// runtime');
  await write('.blog/build.mjs','// build');
  await write('.blog/public/index.html','output');
  await write('draft.md','unrelated');
  const eligible = (await blogChanges(git, base)).map(r=>r.file).sort();
  assert.deepEqual(eligible,['.blog/build.mjs','.blog/notes/post.md','.blog/workbench/post.ts']);
  assert.match(push(),/已推送/);
  const first=git('rev-parse','HEAD');
  assert.equal(first,git('--git-dir='+env.LOCAL_REMOTE,'rev-parse','main'));
  assert.deepEqual(git('diff','--name-only',base,first).split('\n'),eligible);
  checkPendingHistory(git,base,first);
  git('update-ref','refs/remotes/origin/main',first);
  assert.match(push(),/均无变化/);
  await rm(join(root,'.blog/workbench/post.ts'));
  assert.match(push(),/已推送/);
  assert.equal(git('diff','--name-status',first,'HEAD'),'D\t.blog/workbench/post.ts');
  git('add','draft.md');
  await write('.blog/build.mjs','// unrelated staging');
  assert.throws(push,/已暂存/);
  assert.equal(git('diff','--cached','--name-only'),'draft.md');
});
