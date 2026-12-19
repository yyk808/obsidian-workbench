import test from 'node:test';
import assert from 'node:assert/strict';
import { syncer } from '../modules/storage/sync/src/sync.ts';
globalThis.window = { moment: value => ({ format: () => new Date(value).toISOString(), toISOString: () => new Date(value).toISOString() }) };
class MemoryStore {
  data = {};
  async setItem(k,v) { this.data[k] = structuredClone(v); }
  async removeItem(k) { delete this.data[k]; }
  async getItems() { return structuredClone(this.data); }
}
class MemoryFs {
  kind = 'memory'; data = new Map(); mutations = 0;
  constructor(items={}) { for (const [key,[text,mtime]] of Object.entries(items)) this.seed(key,text,mtime); }
  seed(key,text,mtime) { this.data.set(key,{text,entity:{key,keyRaw:key,keyEnc:key,mtimeCli:mtime,mtimeSvr:mtime,size:Buffer.byteLength(text),sizeRaw:Buffer.byteLength(text),sizeEnc:Buffer.byteLength(text)}}); }
  async walk() { return [...this.data.values()].map(x=>structuredClone(x.entity)); }
  async stat(key) { assert.ok(this.data.has(key),`Missing ${key}`);return structuredClone(this.data.get(key).entity); }
  async readFile(key) { const x=Buffer.from(this.data.get(key).text);return x.buffer.slice(x.byteOffset,x.byteOffset+x.byteLength); }
  async writeFile(key,content,mtime) { this.mutations++;this.seed(key,Buffer.from(content).toString(),mtime);return this.stat(key); }
  async mkdir(key,mtime) { this.mutations++;this.seed(key,'',mtime || 1000);return this.stat(key); }
  async rm(key) { this.mutations++;this.data.delete(key); }
  async isPasswordOk() { return {ok:true}; }
  async encryptEntity(entity) { return {...entity,keyEnc:entity.key,sizeEnc:entity.size}; }
  allowEmptyFile() { return true; }
  isFolderAware() { return true; }
}
const defaults={serviceType:'s3',conflictAction:'keep_newer',syncDirection:'bidirectional',syncConfigDir:false,syncUnderscoreItems:false,ignorePaths:[],onlyAllowPaths:[],howToCleanEmptyFolder:'clean_both',skipSizeLargerThan:-1,concurrency:2,protectModifyPercentage:100};
async function run(localItems,remoteItems,settings={},trigger='manual',history={}) {
 const local=new MemoryFs(localItems),remote=new MemoryFs(remoteItems); remote.innerFs=remote;
 const db={prevSyncRecordsTbl:new MemoryStore(),syncPlansTbl:new MemoryStore()};
 for(const [key,[text,time]] of Object.entries(history)){const seed=new MemoryFs({[key]:[text,time]});await db.prevSyncRecordsTbl.setItem('vault\ts3-default-1\t'+key,await seed.stat(key));}
 let error;const busy=[];
 await syncer(local,remote,remote,undefined,db,trigger,'s3-default-1','vault','.obsidian',{...defaults,...settings},'1.0.0',async()=>{},()=> 'Modification limit',x=>busy.push(x),undefined,async(_,e)=>{error=e});
 return {local,remote,db,error,busy};
}
test('sync copies new local and remote files in both directions',async()=>{const r=await run({'a.md':['local',3000]},{'b.md':['remote',2000]});assert.ifError(r.error);assert.equal(r.remote.data.get('a.md').text,'local');assert.equal(r.local.data.get('b.md').text,'remote');assert.deepEqual(r.busy,[true,false]);});
test('dry run creates a plan without changing local or remote content/history',async()=>{const r=await run({'a.md':['local',3000]},{'b.md':['remote',2000]}, {},'dry');assert.ifError(r.error);assert.equal(r.local.mutations+r.remote.mutations,0);assert.equal(Object.keys(r.db.prevSyncRecordsTbl.data).length,0);assert.equal(Object.keys(r.db.syncPlansTbl.data).length,1);});
test('keep newer and keep larger preserve the selected conflict side',async()=>{for(const [conflictAction,expected] of [['keep_newer','new'],['keep_larger','long remote']]){const r=await run({'a.md':['new',5000]},{'a.md':['long remote',3000]},{conflictAction});assert.ifError(r.error);assert.equal(r.local.data.get('a.md').text,expected);assert.equal(r.remote.data.get('a.md').text,expected);}});
test('deletion uses existing history and preserves remaining content',async()=>{const r=await run({'keep.md':['keep',3000]},{'keep.md':['keep',3000],'gone.md':['old',3000]}, {},'manual',{'keep.md':['keep',3000],'gone.md':['old',3000]});assert.ifError(r.error);assert.equal(r.remote.data.has('gone.md'),false);assert.equal(r.local.data.get('keep.md').text,'keep');});
test('modification protection rejects destructive work before writes',async()=>{const r=await run({'keep.md':['keep',3000]},{'keep.md':['keep',3000],'gone.md':['old',3000]}, {protectModifyPercentage:50},'manual',{'keep.md':['keep',3000],'gone.md':['old',3000]});assert.match(String(r.error),/Modification limit/);assert.equal(r.local.mutations+r.remote.mutations,0);assert.deepEqual(r.busy,[true,false]);});
test('hidden paths and user exclusions never enter the sync plan',async()=>{const r=await run({'.workbench/private.md':['private',3000],'_secret.md':['secret',3000],'skip.md':['skip',3000],'ok.md':['ok',3000]}, {},{ignorePaths:['^skip\\.md$']});assert.ifError(r.error);assert.deepEqual([...r.remote.data.keys()],['ok.md']);});
test('allow-list restricts both upload and download',async()=>{const r=await run({'yes.md':['yes',3000],'no.md':['no',3000]},{'other.md':['other',3000]},{onlyAllowPaths:['^yes\\.md$']});assert.ifError(r.error);assert.equal(r.remote.data.has('yes.md'),true);assert.equal(r.remote.data.has('no.md'),false);assert.equal(r.local.data.has('other.md'),false);});
test('directional mirror pushes/deletes only on remote and pulls/deletes only on local',async()=>{for(const direction of ['incremental_push_and_delete_only','incremental_pull_and_delete_only']){const r=await run({'local.md':['local',3000],'shared.md':['ours',3000]},{'remote.md':['remote',4000],'shared.md':['theirs',4000]},{syncDirection:direction});assert.ifError(r.error);const expected=direction.includes('push')?'ours':'theirs';assert.equal(r.local.data.get('shared.md').text,expected);assert.equal(r.remote.data.get('shared.md').text,expected);assert.deepEqual([...r.local.data.keys()].sort(),[...r.remote.data.keys()].sort());}});

test('binary conversion preserves offset views and encryption round-trips', async()=>{
 const {webcrypto}=await import('node:crypto');window.crypto=webcrypto;
 const {bufferToArrayBuffer}=await import('../modules/storage/sync/src/misc.ts');
 const {encryptArrayBuffer,decryptArrayBuffer}=await import('../modules/storage/sync/src/encryptOpenSSL.ts');
 const bytes=new Uint8Array([99,1,2,3,88]);const content=bufferToArrayBuffer(new DataView(bytes.buffer,1,3));
 assert.deepEqual([...new Uint8Array(content)],[1,2,3]);
 const encrypted=await encryptArrayBuffer(content,'fixture-password');
 const decrypted=await decryptArrayBuffer(encrypted,'fixture-password');
 assert.deepEqual([...new Uint8Array(decrypted)],[1,2,3]);
});
