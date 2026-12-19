import { randomUUID } from 'node:crypto';
import { assetId, imageMime, providers, validImageUrl, type Host, type Provider } from './model';

export interface HttpRequest { url: string; method: string; headers?: Record<string, string>; body?: ArrayBuffer }
export interface HttpResponse { status: number; headers: Record<string, string>; arrayBuffer: ArrayBuffer; text: string }
export type Transport = (request: HttpRequest) => Promise<HttpResponse>;
export interface Check { health: 'ok' | 'suspect' | 'unreachable'; error?: string }

export function uploadRequest(provider: Provider, key: string, bytes: Uint8Array, mime: string): HttpRequest {
  if (!key.trim()) throw new Error('请先配置图床 API 密钥。');
  if (bytes.byteLength > providers[provider].maxBytes) throw new Error('图片超过图床的单张大小限制。');
  const boundary = `nw-${randomUUID()}`;
  const fields = provider === 'imgbb' ? { key } : { key, action: 'upload', format: 'json' };
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`));
  }
  const ext = mime.split('/')[1].replace('jpeg', 'jpg');
  // Public filenames contain neither the vault path nor the original attachment name.
  chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${provider === 'imgbb' ? 'image' : 'source'}"; filename="image.${ext}"\r\nContent-Type: ${mime}\r\n\r\n`));
  chunks.push(Buffer.from(bytes), Buffer.from(`\r\n--${boundary}--\r\n`));
  const body = Uint8Array.from(Buffer.concat(chunks)).buffer;
  return { url: provider === 'imgbb' ? 'https://api.imgbb.com/1/upload' : 'https://freeimage.host/api/1/upload',
    method: 'POST', headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body };
}

export function uploadedUrl(provider: Provider, response: HttpResponse): string {
  if (response.status < 200 || response.status >= 300) throw new Error(`上传失败（HTTP ${response.status}），请检查密钥、额度或稍后重试。`);
  let value: any;
  try { value = JSON.parse(response.text); } catch { throw new Error('图床返回了无法识别的上传结果。'); }
  // Never include a provider response or credential-bearing request in errors/logs.
  const succeeded = provider === 'imgbb' ? value.success === true : value.status_code === 200;
  if (!succeeded) throw new Error('图床拒绝了上传，请检查密钥、文件格式和额度。');
  return validImageUrl(provider === 'imgbb' ? value.data?.image?.url ?? value.data?.url : value.image?.url, provider);
}

export async function uploadImage(transport: Transport, host: Host, key: string, bytes: Uint8Array, mime: string): Promise<string> {
  return uploadedUrl(host.provider, await transport(uploadRequest(host.provider, key, bytes, mime)));
}

/** GET checks actual image bytes, including hosts which reject HEAD. Recheck transient failures. */
export async function checkImage(transport: Transport, url: string, provider: Provider,
  decode?: (bytes: ArrayBuffer, mime: string) => Promise<void>, expectedHDR?: string): Promise<Check> {
  validImageUrl(url, provider);
  let permanent = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await transport({ url, method: 'GET', headers: { 'Cache-Control': 'no-cache' } });
      permanent = response.status === 404 || response.status === 410;
      if (response.status !== 200) continue;
      const bytes = new Uint8Array(response.arrayBuffer);
      if (expectedHDR && assetId(bytes) !== expectedHDR) {
        return { health: 'suspect', error: '图床返回的文件与上传的 HDR 副本不一致，无法确认高光信息完整。' };
      }
      const mime = imageMime(bytes);
      if (!mime) { permanent = true; continue; }
      if (decode) await decode(response.arrayBuffer, mime);
      return { health: 'ok' };
    } catch { permanent = false; }
  }
  return permanent ? { health: 'unreachable', error: '图片已失效或返回的不是图片。' }
    : { health: 'suspect', error: '两次读取均未成功，可能是网络、限流或访问限制；可重查或切换图床。' };
}
