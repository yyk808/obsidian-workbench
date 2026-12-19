import { zipSync } from 'fflate';
import { escapeHtml } from '../domain';
import { ARCHIVE_FILES, sha256, type ArchiveBundle } from './model';

export const ARCHIVE_CSS = `
.nw-archive-link{font-size:.8em;margin-inline-start:.5em;white-space:nowrap;color:var(--text-accent,#397b96)}
.nw-archive-dialog{width:min(1200px,96vw);height:92vh;max-width:none;max-height:none;padding:0;border:1px solid #bbb;border-radius:10px;background:#faf9f6;color:#292929}
.nw-archive-dialog::backdrop{background:#0008}.nw-archive-dialog header{display:flex;align-items:center;gap:1em;padding:10px 16px}.nw-archive-dialog header a{flex:1}.nw-archive-dialog iframe{width:100%;height:calc(100% - 52px);border:0}
@media(max-width:700px){.nw-archive-dialog{width:100vw;height:100dvh;max-height:100dvh;border-radius:0}}`;

export function archiveBoot(): void {
  if (document.documentElement.dataset.nwArchivesMounted) return;
  document.documentElement.dataset.nwArchivesMounted = 'true';
  document.addEventListener('click', event => {
    if (event.defaultPrevented || (event as MouseEvent).button !== 0 || (event as MouseEvent).metaKey || (event as MouseEvent).ctrlKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a.nw-archive-link');
    if (!link || !link.href || typeof HTMLDialogElement === 'undefined') return;
    event.preventDefault();
    const dialog = document.createElement('dialog'); dialog.className = 'nw-archive-dialog';
    const header = dialog.appendChild(document.createElement('header'));
    const direct = header.appendChild(document.createElement('a')); direct.href = link.href; direct.textContent = '独立打开快照'; direct.target = '_blank'; direct.rel = 'noopener noreferrer';
    if (link.download) { direct.download = link.download; direct.textContent = '下载快照查看页'; }
    const close = header.appendChild(document.createElement('button')); close.textContent = '关闭'; close.onclick = () => dialog.close();
    const frame = dialog.appendChild(document.createElement('iframe')); frame.title = '网页快照';
    // This frame contains our generated viewer. The archived page inside it gets an empty sandbox.
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-downloads allow-popups'); frame.src = link.href;
    dialog.addEventListener('close', () => { dialog.remove(); link.focus(); }, { once: true });
    document.body.append(dialog); dialog.showModal(); close.focus();
  });
}
export const archiveBootScript = (): string => `(()=>{const __name=fn=>fn;(${archiveBoot.toString()})()})()`;
export function proofLabel(bundle: ArchiveBundle): string {
  const v = bundle.verification;
  if (v?.state === 'confirmed') return `外部时间上界：${v.provenBefore}（区块 API 核验）`;
  if (bundle.proof) return v?.state === 'unverified' ? '已有凭证，外部时间尚未核验' : '时间证明待确认';
  return '尚无外部时间证明，将自动重试';
}
export function archiveZip(bundle: ArchiveBundle): Uint8Array {
  const files: Record<string, Uint8Array> = { ...bundle.files, 'manifest.json': bundle.manifestBytes };
  if (bundle.proof) files['manifest.json.ots'] = bundle.proof;
  files['README.txt'] = new TextEncoder().encode('网页快照。manifest.json 包含各文件的 SHA-256。\n使用独立 OpenTimestamps 客户端：ots verify manifest.json.ots\n本机抓取时间是记录值；外部时间戳仅证明数据在对应时间之前存在。\n网页来源未经独立见证。\n');
  return zipSync(files, { level: 6, mtime: new Date(bundle.manifest.finishedAt) });
}
export function viewerHtml(bundle: ArchiveBundle, standalone = false): string {
  const e = escapeHtml, m = bundle.manifest;
  const title = bundle.display?.title || m.title;
  const link = (name: string, type: string, data: Uint8Array) => standalone ? `data:${type};base64,${Buffer.from(data).toString('base64')}` : name;
  const page = standalone ? `srcdoc="${e(bundle.files['page.html'].toString())}"` : 'src="page.html"';
  const image = link('screenshot.webp', 'image/webp', bundle.files['screenshot.webp']);
  const manifest = link('manifest.json', 'application/json', bundle.manifestBytes);
  const ots = bundle.proof ? `<a download="manifest.json.ots" href="${e(link('manifest.json.ots', 'application/octet-stream', bundle.proof))}">时间证明</a>` : '';
  const payload = Object.fromEntries(ARCHIVE_FILES.map(name => [name, link(name, m.files.find(f => f.path === name)!.type, bundle.files[name])]));
  const runtime = `(()=>{const tabs=[...document.querySelectorAll('[data-tab]')];tabs.forEach(b=>b.onclick=()=>{tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===b)));document.querySelectorAll('[data-panel]').forEach(p=>p.hidden=p.getAttribute('data-panel')!==b.getAttribute('data-tab'))});const b=document.getElementById('verify');b.onclick=async()=>{b.disabled=true;const s=document.getElementById('integrity');try{const files=${JSON.stringify(payload).replaceAll('<','\\u003c')},records=${JSON.stringify(m.files)};for(const r of records){const data=await(await fetch(files[r.path])).arrayBuffer();const h=[...new Uint8Array(await crypto.subtle.digest('SHA-256',data))].map(x=>x.toString(16).padStart(2,'0')).join('');if(h!==r.sha256||data.byteLength!==r.bytes)throw Error(r.path)}s.textContent='当前文件与清单一致；外部时间证明请下载后独立核验。'}catch(e){s.textContent='未能完成校验：'+e.message}finally{b.disabled=false}}})()`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; frame-src 'self' data:; connect-src 'self' data:; base-uri 'none'; form-action 'none';"><title>${e(title)} · 网页快照</title><style>html,body{height:100%;margin:0;background:#faf9f6;color:#292929;font:15px/1.6 system-ui}body{display:flex;flex-direction:column}header{padding:14px 20px;border-bottom:1px solid #ddd}h1{font-size:18px;margin:0}p{margin:5px 0;overflow-wrap:anywhere}nav{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}button,a{color:#286a87}button{padding:5px 12px;background:transparent;border:1px solid #bbb;border-radius:5px;cursor:pointer}button[aria-pressed=true]{background:#e0edf3}main{flex:1;min-height:0}[data-panel]{height:100%;overflow:auto}iframe{border:0;width:100%;height:100%;background:white}img{display:block;max-width:100%;margin:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:20px}section.info{padding:16px 20px;box-sizing:border-box}a{margin-right:12px}small{color:#666}[hidden]{display:none!important}</style></head><body><header><h1>${e(title)}</h1><p><a href="${e(m.url)}" target="_blank" rel="noopener noreferrer">打开原网页</a><small>本机记录：${e(m.finishedAt)}${m.edited ? ' · 手动编辑副本' : ''}</small></p><small>${e(proofLabel(bundle))}</small><nav aria-label="快照视图"><button data-tab="page" aria-pressed="true">网页</button><button data-tab="image">截图</button><button data-tab="text">正文</button><button data-tab="info">存档信息与下载</button></nav></header><main><div data-panel="page"><iframe sandbox="" title="已保存的网页" ${page}></iframe></div><div data-panel="image" hidden><img alt="抓取时的页面截图" src="${e(image)}"></div><div data-panel="text" hidden><pre>${e(bundle.files['content.txt'].toString())}</pre></div><section class="info" data-panel="info" hidden><p>${e(bundle.display?.note || '')}</p><p id="integrity">生成此查看页时，文件与清单校验通过。</p><button id="verify">重新校验文件</button><p>${standalone ? '' : '<a download="archive.zip" href="archive.zip">完整存档包</a>'}<a download="manifest.json" href="${e(manifest)}">文件清单</a>${ots}</p><p>本机抓取时间是记录值。外部时间证明仅约束存在时间，不证明网站来源或精确抓取时刻。</p><p>清单 SHA-256：${sha256(bundle.manifestBytes)}</p><p>区块时间核验依赖 Blockstream 与 mempool.space 的 HTTPS 数据；可用独立 OpenTimestamps 客户端和自己的节点复核。</p><pre>${e(JSON.stringify(m, null, 2))}</pre></section></main><script>${runtime.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
}
