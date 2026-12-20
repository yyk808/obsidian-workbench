import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { blogChanges, blogFile, type BlogChange } from '../../../../src/blog-sync';
import { noteName } from '../../../../src/remote-notes';
import type { PublicationBridge } from './runner';

type Metadata = Record<string, unknown>;
type Parse = (yaml: string) => Metadata;
type ArticleChange = { action: string; title: string; area: string; details: string };
export interface Preview {
  revision: string;
  articles: ArticleChange[];
  code: BlogChange[];
  hints: string[];
}

const fields: Record<string, string> = {
  title: '标题', description: '摘要', date: '日期', channel: '栏目', category: '分类',
  banner: '封面', banner_x: '封面位置', banner_y: '封面位置', banner_zoom: '封面缩放', banner_icon: '图标',
  layout: '排版', captions: '图注', protect: '正文保护'
};
const area = (meta: Metadata) => meta.channel === 'hidden' ? '彩蛋' : meta.channel === 'essay' ? '随笔' : meta.channel === 'tech' ? '技术' : '文稿';

function article(source: string, parse: Parse) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (!match) throw new Error('无法读取发布副本的文稿属性。');
  return { meta: parse(match[1]), body: source.slice(match[0].length) };
}

export function compareNotes(before: Map<string, string>, after: Map<string, string>, parse: Parse): ArticleChange[] {
  const changes: ArticleChange[] = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(name) === after.get(name)) continue;
    const old = before.has(name) ? article(before.get(name)!, parse) : null;
    const next = after.has(name) ? article(after.get(name)!, parse) : null;
    const target = (next ?? old)!.meta;
    const action = !next ? '撤下' : !old ? '新增' : '修改';
    const details = new Set<string>();
    if (old && next) {
      if (old.body !== next.body) details.add('正文或图片');
      for (const key of Object.keys(fields)) {
        if (JSON.stringify(old.meta[key]) !== JSON.stringify(next.meta[key])) details.add(fields[key]);
      }
      if (!details.size) details.add('发布副本格式');
    }
    if (Array.isArray(target.protect) && target.protect.length && (!old || details.has('正文保护'))) {
      details.add(target.protect.join('、'));
    }
    const moved = old && next && area(old.meta) !== area(next.meta);
    changes.push({
      action, title: String(target.title || name),
      area: moved ? area(old.meta) + ' → ' + area(next.meta) : area(target),
      details: [...details].join('、')
    });
  }
  return changes;
}

export async function previewPublication(root: string, remote: boolean, bridge: PublicationBridge, parse: Parse): Promise<Preview> {
  if (!bridge.previewSources) throw new Error('请更新文稿与发布插件。');
  const git = async (...args: string[]) => (await promisify(execFile)('git', args, {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
  })).stdout;
  // Pin the local tracking ref once. Opening the dialog never fetches or stages.
  const revision = (await git('rev-parse', '--verify', 'refs/remotes/origin/main^{commit}')).trim();
  const { output, pending, remoteImages } = await bridge.previewSources();
  const before = new Map<string, string>();
  const tree = await git('ls-tree', '-z', revision + ':.blog/notes');
  for (const record of tree.split('\0')) {
    const [mode, path] = record.split('\t');
    if (!path || !noteName.test(path)) continue;
    const id = mode.split(' ')[2];
    const name = path.normalize('NFC');
    const source = output.get(name);
    // Identical copies need no extra Git subprocess or YAML parsing.
    const hash = source && createHash(id.length === 64 ? 'sha256' : 'sha1')
      .update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');
    before.set(name, source && hash === id ? source : await git('show', revision + ':.blog/notes/' + path));
  }
  const code = remote ? (await blogChanges(git, revision)).filter(c => blogFile(c.file) === 'code') : [];
  const articles = compareNotes(before, output, parse);
  const hints: string[] = [];
  if (code.some(c => c.file === '.github/workflows/blog.yml')) hints.push('本次会更新 GitHub Actions 发布工作流。');
  if (pending) hints.push(`${pending} 张图片尚无可复用的图床链接。`);
  if (remoteImages) hints.push(`${remoteImages} 处外链图片待执行时检查。`);
  if (!remote) hints.push('本机直部署仅对比稿件，未比较线上版本或本地主题。');
  if (remote && (await git('diff', '--cached', '--name-only')).trim()) hints.push('仓库已有暂存变更，推送脚本会停止。');
  if (remote && (await git('rev-parse', 'HEAD')).trim() !== revision) hints.push('本地与上次记录的远端提交不同，推送前将检查提交历史。');
  return { revision, articles, code, hints };
}
