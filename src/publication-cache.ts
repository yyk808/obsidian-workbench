import type { App, TFile } from 'obsidian';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sha256 } from './archives/model';
import { assertPublicDocument, isPrivatePath } from './private/policy';
import type { WorkbenchSettings } from './settings';

type Body = { html: string; math: boolean };
type State = { bodies: Record<string, Body>; mathRules: string[] };
const empty = (): State => ({ bodies: {}, mathRules: [] });

/** Only cache the settled Markdown DOM. Links, images, archive permissions and
 * the final shell are resolved again, even between local generation and upload. */
export class PublicationCache {
  private readonly next = empty();
  private readonly sources = new Map<string, string>();
  private readonly hashes = new Map<string, string>();
  private usedMath = false;
  reused = 0;

  private constructor(private app: App, private file: string, private version: string, private previous: State) {}

  static async open(app: App, root: string, settings: WorkbenchSettings, runtime: string, force: boolean) {
    const file = path.join(root, '.workbench', '.cache', 'publication-' + sha256(settings.siteFolder) + '.json');
    const version = sha256(JSON.stringify([runtime, settings.documentWidth, settings.fontSize, settings.lineHeight, settings.centerImages]));
    let previous = empty();
    if (!force) {
      try {
        const { digest, state } = JSON.parse(await fs.readFile(file, 'utf8'));
        if (state?.bodies && Array.isArray(state.mathRules) && digest === sha256(JSON.stringify(state))) previous = state;
      } catch (error) {
        if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return new PublicationCache(app, file, version, previous);
  }

  // Resolve transclusions in the context of their own source note. The visited
  // set is per root so cycles terminate without dropping a parent's dependency.
  async article(file: TFile, included: Set<string>, publication: { date: string; category?: string }) {
    const dependencies = new Map<string, string>();
    const visit = async (note: TFile): Promise<void> => {
      if (dependencies.has(note.path)) return;
      const meta = this.app.metadataCache.getFileCache(note);
      if (!this.sources.has(note.path)) {
        const source = await this.app.vault.read(note);
        assertPublicDocument(note.path, source);
        this.sources.set(note.path, source);
        this.hashes.set(note.path, sha256(source));
      }
      const resolve = (link: string) => this.app.metadataCache.getFirstLinkpathDest(link.split('#')[0], note.path);
      const links = meta?.links?.map(({ link }) => [link, resolve(link)?.path]);
      dependencies.set(note.path, sha256(JSON.stringify([this.hashes.get(note.path), meta?.frontmatter, links])));
      for (const { link } of meta?.embeds ?? []) {
        if (/^(?:https?:|data:|blob:)/i.test(link)) continue;
        const target = resolve(link);
        if (!target) throw new Error(`${note.basename} 引用了缺失的附件或文稿：${link}`);
        if (isPrivatePath(target.path)) throw new Error(`${note.basename} 引用了私密文件，已停止发布。`);
        if (target.extension === 'md') {
          if (!included.has(target.path)) throw new Error(`${note.basename} 嵌入了未授权发布的文稿：${target.basename}。请移除嵌入，或先设置 publish: true 并取消草稿。`);
          await visit(target);
        } else dependencies.set(target.path, JSON.stringify([target.stat.mtime, target.stat.size]));
      }
    };
    await visit(file);
    const key = sha256(JSON.stringify([this.version, file.path, publication, [...dependencies]]));
    const body = this.previous.bodies[key];
    if (body && (!body.math || this.previous.mathRules.length)) {
      this.next.bodies[key] = body;
      this.usedMath ||= body.math;
      this.reused++;
      return { source: this.sources.get(file.path)!, html: body.html };
    }
    return {
      source: this.sources.get(file.path)!,
      capture: (view: HTMLElement) => {
        // Pixels and temporary object URLs cannot survive HTML serialization.
        if (view.querySelector('canvas, [src^="blob:"], [href^="blob:"], [style*="blob:"]')) return;
        this.next.bodies[key] = { html: view.innerHTML, math: Boolean(view.querySelector('mjx-container')) };
      }
    };
  }

  mathCss(live: string[]): string {
    // On a cold app start MathJax only knows the glyphs rendered this session.
    this.next.mathRules = [...new Set([...(this.usedMath ? this.previous.mathRules : []), ...live])];
    return this.next.mathRules.join('\n');
  }

  async save(): Promise<void> {
    const digest = sha256(JSON.stringify(this.next));
    if (digest === sha256(JSON.stringify(this.previous)) && Object.keys(this.next.bodies).length) return;
    const folder = path.dirname(this.file);
    await fs.mkdir(folder, { recursive: true });
    if (await fs.realpath(folder) !== folder) throw new Error('发布缓存目录不能包含符号链接。');
    const temp = this.file + '.' + randomUUID();
    try {
      await fs.writeFile(temp, JSON.stringify({ digest, state: this.next }), { flag: 'wx', mode: 0o600 });
      await fs.rename(temp, this.file);
    } finally { await fs.rm(temp, { force: true }); }
  }
}
