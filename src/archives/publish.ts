import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { webUrl } from '../link-cards/model';
import { archiveId, sha256, type ArchiveBundle } from './model';
import type { ArchiveStore } from './store';
import { archiveZip, viewerHtml } from './viewer';

export class ArchivePublication {
  readonly bundles = new Map<string, ArchiveBundle>();
  constructor(private store?: ArchiveStore, private hosted = false) {}
  async collect(root: HTMLElement): Promise<void> {
    root.querySelectorAll('.nw-archive-link').forEach(el => el.remove());
    if (!this.store) return;
    for (const anchor of [...root.querySelectorAll<HTMLAnchorElement>('a[href]')]) {
      const url = webUrl(anchor.getAttribute('href')); if (!url) continue;
      const id = archiveId(url); if (!this.store.index.has(id)) continue;
      let bundle = this.bundles.get(id);
      if (!bundle) bundle = await this.store.read(id);
      if (this.hosted && bundle.display?.publish === false) continue;
      this.bundles.set(id, bundle);
      const link = root.ownerDocument.createElement('a'); link.className = 'nw-archive-link';
      link.textContent = `快照 · ${bundle.manifest.finishedAt.slice(0, 10)}`;
      if (this.hosted) link.href = `/writing/archives/${id}/${sha256(bundle.manifestBytes)}/index.html`;
      else { link.href = 'data:text/html;base64,' + Buffer.from(viewerHtml(bundle, true)).toString('base64'); link.download = `archive-${id}.html`; }
      link.setAttribute('aria-label', `查看 ${bundle.manifest.title} 的网页快照`); anchor.after(link);
    }
  }
  async write(stage: string): Promise<void> {
    if (!this.bundles.size) return;
    for (const [id, bundle] of this.bundles) {
      const directory = path.join(stage, 'archives', id, sha256(bundle.manifestBytes));
      await fs.mkdir(directory, { recursive: true });
      for (const [name, bytes] of Object.entries(bundle.files)) await fs.writeFile(path.join(directory, name), bytes);
      await fs.writeFile(path.join(directory, 'manifest.json'), bundle.manifestBytes);
      if (bundle.proof) await fs.writeFile(path.join(directory, 'manifest.json.ots'), bundle.proof);
      await fs.writeFile(path.join(directory, 'archive.zip'), archiveZip(bundle));
      await fs.writeFile(path.join(directory, 'index.html'), viewerHtml(bundle));
    }
    await fs.writeFile(path.join(stage, 'archives', '.notes-archives.json'), JSON.stringify({ generator: 'notes-workbench-archives', version: 1 }));
  }
}

/** Only our marked archive payloads are pruned; article rollback copies remain intact. */
export async function pruneArchivePayload(directory: string): Promise<void> {
  const folder = path.join(directory, 'archives');
  try {
    if ((await fs.lstat(directory)).isSymbolicLink()) return;
    if ((await fs.lstat(folder)).isSymbolicLink()) return;
    const marker = JSON.parse(await fs.readFile(path.join(folder, '.notes-archives.json'), 'utf8'));
    if (marker.generator === 'notes-workbench-archives') await fs.rm(folder, { recursive: true });
  } catch (error: any) { if (error.code !== 'ENOENT') throw error; }
}
