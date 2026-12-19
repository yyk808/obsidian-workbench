import { App, TFile } from 'obsidian';
import { createPrivate, openPrivate, PRIVATE_PATH, sealPrivate, type PrivateDocument, type UnlockedPrivate } from './crypto';
import { PRIVATE_PLACEHOLDER, isPrivatePlaceholder, registerPrivateAlias } from './policy';

const SECRET_ID = 'notes-workbench-private';

function sameBytes(left: ArrayBuffer, right: ArrayBuffer): boolean {
  const a = new Uint8Array(left), b = new Uint8Array(right);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export class PrivateStore {
  private unlocked: UnlockedPrivate | null = null;
  private lastCipher: ArrayBuffer | null = null;
  private saveQueue: Promise<void> = Promise.resolve();
  private dirty = false;
  constructor(private app: App) {}

  get documents(): PrivateDocument[] { return this.unlocked?.documents ?? []; }
  get isOpen(): boolean { return this.unlocked !== null; }
  get isDirty(): boolean { return this.dirty; }
  markDirty(): void { this.dirty = true; }
  documentAt(path: string): PrivateDocument | undefined { return this.unlocked?.documents.find(doc => doc.path === path); }

  async open(): Promise<void> {
    if (this.unlocked) return;
    const file = this.app.vault.getAbstractFileByPath(PRIVATE_PATH);
    let secret = this.app.secretStorage.getSecret(SECRET_ID);
    if (file && !(file instanceof TFile)) throw new Error('私密文件路径被文件夹占用。');
    if (file && !secret) throw new Error('找不到本机解锁密钥。请先从 Obsidian 密钥管理恢复 notes-workbench-private，原密文未改动。');
    if (!file) {
      if (secret) throw new Error('私密文件缺失。为避免覆盖同步副本，没有创建空容器。');
      secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64');
      this.app.secretStorage.setSecret(SECRET_ID, secret);
      const created = await createPrivate(secret);
      if (!this.app.vault.getAbstractFileByPath('20 Private')) await this.app.vault.createFolder('20 Private');
      await this.app.vault.createBinary(PRIVATE_PATH, created.data);
      this.unlocked = created.unlocked;
      this.lastCipher = created.data;
    } else {
      const data = await this.app.vault.readBinary(file);
      this.unlocked = await openPrivate(data, secret!);
      this.lastCipher = data;
    }
  }

  async save(): Promise<void> {
    const next = this.saveQueue.then(() => this.writeCipher());
    this.saveQueue = next.catch(() => {});
    return next;
  }

  /** Wait for encrypted writes before another module snapshots the vault. */
  async flush(): Promise<void> {
    await this.saveQueue;
    if (this.dirty) await this.save();
  }

  private async writeCipher(): Promise<void> {
    if (!this.unlocked || !this.lastCipher) throw new Error('私密文档尚未解锁。');
    const file = this.app.vault.getAbstractFileByPath(PRIVATE_PATH);
    if (!(file instanceof TFile)) throw new Error('私密文件丢失；修改未写入。');
    const disk = await this.app.vault.readBinary(file);
    if (!sameBytes(disk, this.lastCipher)) throw new Error('私密文件已被其他设备或进程修改；为了避免覆盖，当前修改没有写入。');
    const encrypted = await sealPrivate(this.unlocked);
    await this.app.vault.modifyBinary(file, encrypted);
    this.lastCipher = encrypted;
    this.dirty = false;
  }

  async import(file: TFile): Promise<PrivateDocument> {
    if (file.extension !== 'md' || file.path.startsWith('20 Private/') || !this.unlocked) throw new Error('只能导入已打开的 Markdown 文稿。');
    const body = await this.app.vault.read(file);
    const doc: PrivateDocument = { id: crypto.randomUUID(), title: file.basename, body, path: file.path, updatedAt: new Date().toISOString() };
    this.unlocked.documents.push(doc);
    try {
      await this.save();
      const encrypted = this.lastCipher!;
      const secret = this.app.secretStorage.getSecret(SECRET_ID);
      if (!secret || !(await openPrivate(encrypted, secret)).documents.some(item => item.id === doc.id && item.body === body)) throw new Error('密文校验失败，未删除原文。');
      await this.app.vault.delete(file, true);
      await this.app.vault.create(doc.path!, PRIVATE_PLACEHOLDER);
      registerPrivateAlias(doc.path!);
      return doc;
    } catch (error) {
      // Keep the imported draft available in memory if removal fails; ciphertext may
      // already contain it, so a later retry must not silently duplicate it.
      throw error;
    }
  }

  async requireEntry(file: TFile): Promise<PrivateDocument> {
    if (!isPrivatePlaceholder(await this.app.vault.cachedRead(file))) throw new Error('私密文档入口标记缺失，未读取正文。');
    await this.open();
    const doc = this.documentAt(file.path);
    if (!doc) throw new Error('此入口在加密容器中没有对应文档。');
    return doc;
  }

  async createEntry(path: string): Promise<PrivateDocument> {
    await this.open();
    if (this.app.vault.getAbstractFileByPath(path)) throw new Error('此路径已有文件。');
    const title = path.split('/').pop()!.replace(/\.md$/, '');
    const doc: PrivateDocument = { id: crypto.randomUUID(), title, body: '', path, updatedAt: new Date().toISOString() };
    this.unlocked!.documents.push(doc);
    try {
      await this.save();
      await this.app.vault.create(path, PRIVATE_PLACEHOLDER);
      registerPrivateAlias(path);
      return doc;
    } catch (error) {
      this.unlocked!.documents = this.unlocked!.documents.filter(item => item.id !== doc.id);
      await this.save().catch(() => {});
      throw error;
    }
  }

  async relinkEntry(previous: string, current: string): Promise<void> {
    await this.open();
    const doc = this.documentAt(previous);
    if (!doc) throw new Error('移动后的私密文档在加密容器中没有对应内容。');
    const oldTitle = doc.title;
    doc.path = current;
    doc.title = current.split('/').pop()!.replace(/\.md$/, '');
    try { await this.save(); }
    catch (error) { doc.path = previous; doc.title = oldTitle; throw error; }
  }

  lock(): void {
    if (this.dirty) return;
    this.unlocked = null;
    this.lastCipher = null;
  }
}
