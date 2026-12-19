import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ARCHIVE_FILES, MAX_ARCHIVE_BYTES, archiveId, sha256, validateBundle, type ArchiveBundle, type ArchiveManifest, type DisplayInfo, type Verification } from './model';
import { readProof } from './proof';

const ID = /^[a-f0-9]{32}$/;
export class ArchiveStore {
  readonly index = new Map<string, ArchiveManifest>();
  private queues = new Map<string, Promise<unknown>>();
  constructor(readonly root: string) {}
  async init(): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    if ((await fs.lstat(this.root)).isSymbolicLink()) throw new Error('快照目录不能是符号链接。');
    for (const name of await fs.readdir(this.root)) {
      const recovery = /^\.([a-f0-9]{32})\.old$/.exec(name);
      if (recovery) {
        const current = this.folder(recovery[1]);
        try { await fs.access(current); await fs.rm(path.join(this.root, name), { recursive: true }); }
        catch (error: any) { if (error.code === 'ENOENT') await fs.rename(path.join(this.root, name), current); else throw error; }
      }
      if (/^\.[a-f0-9]{32}\.stage-/.test(name)) await fs.rm(path.join(this.root, name), { recursive: true, force: true });
    }
    await this.reload();
  }
  async reload(): Promise<void> {
    this.index.clear();
    for (const id of await fs.readdir(this.root)) if (ID.test(id)) {
      try { const m = JSON.parse((await this.file(id, 'manifest.json')).toString()); if (m.id === id && archiveId(m.url) === id) this.index.set(id, m); }
      catch { /* A damaged entry remains on disk for repair, never guessed as valid. */ }
    }
  }
  folder(id: string): string { if (!ID.test(id)) throw new Error('无效的快照编号。'); return path.join(this.root, id); }
  async currentHash(id: string): Promise<string | undefined> {
    try { return sha256(await this.file(id, 'manifest.json')); }
    catch (error: any) { if (error.code === 'ENOENT') return undefined; throw error; }
  }
  private async file(id: string, name: string): Promise<Buffer> {
    const folder = this.folder(id);
    if ((await fs.lstat(folder)).isSymbolicLink()) throw new Error('快照不能通过符号链接读取。');
    const file = path.join(folder, name), stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_ARCHIVE_BYTES) throw new Error('无效的快照文件。');
    return fs.readFile(file);
  }
  private locked<T>(id: string, action: () => Promise<T>): Promise<T> {
    const work = (this.queues.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
    this.queues.set(id, work);
    void work.finally(() => { if (this.queues.get(id) === work) this.queues.delete(id); }).catch(() => {});
    return work;
  }
  async read(id: string): Promise<ArchiveBundle> {
    const manifestBytes = await this.file(id, 'manifest.json');
    const manifest = JSON.parse(manifestBytes.toString('utf8')) as ArchiveManifest;
    const files = Object.fromEntries(await Promise.all(ARCHIVE_FILES.map(async name => [name, await this.file(id, name)]))) as ArchiveBundle['files'];
    const bundle: ArchiveBundle = { manifest, manifestBytes, files };
    validateBundle(bundle);
    if (manifest.id !== id) throw new Error('快照编号与清单不一致。');
    const optional = async (name: string) => this.file(id, name).catch((error: any) => { if (error.code === 'ENOENT') return undefined; throw error; });
    bundle.proof = await optional('manifest.json.ots');
    if (bundle.proof) readProof(bundle.proof, manifestBytes);
    const status = await optional('verification.json');
    if (status) {
      const cached = JSON.parse(status.toString()) as Verification;
      if (cached.manifestHash === sha256(manifestBytes) && cached.proofHash === (bundle.proof ? sha256(bundle.proof) : undefined)) bundle.verification = cached;
    }
    const display = await optional('display.json');
    if (display) {
      const value = JSON.parse(display.toString());
      bundle.display = { title: String(value.title ?? '').slice(0, 300), note: String(value.note ?? '').slice(0, 5000), publish: value.publish === true };
    }
    return bundle;
  }
  async replace(bundle: ArchiveBundle, expected?: string): Promise<void> {
    validateBundle(bundle);
    if (bundle.proof) readProof(bundle.proof, bundle.manifestBytes);
    const id = bundle.manifest.id;
    return this.locked(id, async () => {
      const previousHash = await this.currentHash(id);
      const previous = await this.read(id).catch(() => undefined);
      if (previousHash !== expected) throw new Error('快照已在其他操作中改变，请重新打开后替换。');
      const folder = this.folder(id), old = path.join(this.root, `.${id}.old`);
      const stage = await fs.mkdtemp(path.join(this.root, `.${id}.stage-`));
      let moved = false;
      try {
        for (const name of ARCHIVE_FILES) await fs.writeFile(path.join(stage, name), bundle.files[name]);
        await fs.writeFile(path.join(stage, 'manifest.json'), bundle.manifestBytes);
        await fs.writeFile(path.join(stage, 'display.json'), JSON.stringify(bundle.display ?? previous?.display ?? { title: '', note: '', publish: !previousHash }));
        if (bundle.proof) await fs.writeFile(path.join(stage, 'manifest.json.ots'), bundle.proof);
        if (bundle.verification) await fs.writeFile(path.join(stage, 'verification.json'), JSON.stringify(bundle.verification));
        if (previousHash) { await fs.rename(folder, old); moved = true; }
        try { await fs.rename(stage, folder); }
        catch (error) { if (moved) await fs.rename(old, folder); throw error; }
        this.index.set(id, bundle.manifest);
        if (moved) await fs.rm(old, { recursive: true });
      } finally { await fs.rm(stage, { recursive: true, force: true }); }
    });
  }
  async updateProof(id: string, expected: string, proof: Buffer | undefined, verification: Verification): Promise<boolean> {
    return this.locked(id, async () => {
      const current = await this.read(id).catch(() => undefined);
      if (!current || sha256(current.manifestBytes) !== expected) return false;
      if (proof) { readProof(proof, current.manifestBytes); await this.atomic(id, 'manifest.json.ots', proof); }
      await this.atomic(id, 'verification.json', JSON.stringify(verification)); return true;
    });
  }
  async updateDisplay(id: string, display: DisplayInfo): Promise<void> {
    return this.locked(id, async () => { await this.read(id); await this.atomic(id, 'display.json', JSON.stringify(display)); });
  }
  private async atomic(id: string, name: string, data: string | Buffer): Promise<void> {
    const destination = path.join(this.folder(id), name), temp = destination + '.tmp';
    await fs.writeFile(temp, data); await fs.rename(temp, destination);
  }
  async remove(id: string, expected: string): Promise<void> {
    return this.locked(id, async () => {
      if (await this.currentHash(id) !== expected) throw new Error('快照已改变，请刷新后再删除。');
      await fs.rm(this.folder(id), { recursive: true }); this.index.delete(id);
    });
  }
}
