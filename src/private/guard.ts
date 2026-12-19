import type { App } from 'obsidian';
import { isPrivateAlias, PRIVATE_PLACEHOLDER } from './policy';

function assertMarkerWrite(path: string, data: string): void {
  if (isPrivateAlias(path) && data !== PRIVATE_PLACEHOLDER) {
    throw new Error('私密文档入口只能保存识别标记；已阻止明文写入。');
  }
}

function assertMarkerBinaryWrite(path: string, data: ArrayBuffer): void {
  if (!isPrivateAlias(path)) return;
  let text = '';
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); }
  catch { /* Invalid text is not an allowed placeholder. */ }
  assertMarkerWrite(path, text);
}

/** Guard direct writes by other editor modules as well as the native view. */
export function installPrivateWriteGuard(app: App): () => void {
  const vault = app.vault;
  const adapter = vault.adapter;
  const originalModify = vault.modify;
  const originalModifyBinary = vault.modifyBinary;
  const originalAppend = vault.append;
  const originalProcess = vault.process;
  const originalWrite = adapter.write;
  const originalWriteBinary = adapter.writeBinary;

  const modify: typeof vault.modify = async (file, data, options) => {
    assertMarkerWrite(file.path, data);
    return originalModify.call(vault, file, data, options);
  };
  const modifyBinary: typeof vault.modifyBinary = async (file, data, options) => {
    assertMarkerBinaryWrite(file.path, data);
    return originalModifyBinary.call(vault, file, data, options);
  };
  const append: typeof vault.append = async (file, data, options) => {
    if (isPrivateAlias(file.path)) throw new Error('私密文档入口不可追加内容。');
    return originalAppend.call(vault, file, data, options);
  };
  const process: typeof vault.process = async (file, fn, options) =>
    originalProcess.call(vault, file, current => {
      const result = fn(current);
      assertMarkerWrite(file.path, result);
      return result;
    }, options);
  const write: typeof adapter.write = async (path, data, options) => {
    assertMarkerWrite(path, data);
    return originalWrite.call(adapter, path, data, options);
  };
  const writeBinary: typeof adapter.writeBinary = async (path, data, options) => {
    assertMarkerBinaryWrite(path, data);
    return originalWriteBinary.call(adapter, path, data, options);
  };

  vault.modify = modify;
  vault.modifyBinary = modifyBinary;
  vault.append = append;
  vault.process = process;
  adapter.write = write;
  adapter.writeBinary = writeBinary;
  return () => {
    if (vault.modify === modify) vault.modify = originalModify;
    if (vault.modifyBinary === modifyBinary) vault.modifyBinary = originalModifyBinary;
    if (vault.append === append) vault.append = originalAppend;
    if (vault.process === process) vault.process = originalProcess;
    if (adapter.write === write) adapter.write = originalWrite;
    if (adapter.writeBinary === writeBinary) adapter.writeBinary = originalWriteBinary;
  };
}
