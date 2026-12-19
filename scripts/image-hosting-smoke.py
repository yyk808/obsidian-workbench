#!/usr/bin/env python3
"""Exercise real Obsidian rendering with isolated notes and a simulated image host.

No credentials are read, no external uploads or deployments occur, and existing
publication files/hosting records are not used as test output.
"""
import importlib.util
import hashlib
import json
import pathlib
import subprocess
import shutil
import time
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
WORKBENCH = ROOT / '.workbench'
spec = importlib.util.spec_from_file_location('smoke', WORKBENCH / 'scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
ev = smoke.evaluate
tag = uuid.uuid4().hex[:10]
folder = f'10 Source/Workbench-hosting-test-{tag}'
output = f'30 Release/Workbench-hosting-test-{tag}'
bundle = WORKBENCH / 'test-results' / f'hosting-service-{tag}.cjs'
bundle.parent.mkdir(exist_ok=True)
subprocess.run(['node_modules/.bin/esbuild', 'shared/image-hosting/service.ts', '--bundle', '--platform=node', '--format=cjs', f'--outfile={bundle}'], cwd=WORKBENCH, check=True, capture_output=True)
report = {}
try:
    ev(f'(async()=>{{await app.vault.createFolder({json.dumps(folder)});return true}})()')
    for name, color in [('first.svg', '#d13f4a'), ('second.svg', '#2859aa'), ('third.svg', '#10aa56')]:
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="{color}"/></svg>'
        ev(f'(async()=>{{await app.vault.create({json.dumps(folder + "/" + name)}, {json.dumps(svg)});return true}})()')
    article = '''---
publish: true
draft: false
slug: hosting-fixture
banner: "![[first.svg]]"
---
# 托管图片验收

![[first.svg|160]]

![第二张](second.svg)

![[embedded]]

```nw-page
<section><h2>交互图片</h2><img src="third.svg" alt="第三张"><div style="background-image:url(second.svg)">背景</div></section>
```

[下载图片](first.svg)
'''
    embedded = '---\npublish: true\ndraft: false\nslug: hosting-embedded\n---\n# 嵌入正文\n\n![[third.svg]]\n'
    for name, body in [('article.md', article), ('embedded.md', embedded)]:
        ev(f'(async()=>{{await app.vault.create({json.dumps(folder + "/" + name)}, {json.dumps(body)});return true}})()')
    for _ in range(50):
        if ev(f'!!app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(folder + "/article.md")}))?.embeds?.length'):
            break
        time.sleep(.1)
    setup = '''(()=>{
const images=app.plugins.plugins['notes-images'];
const workbench=app.plugins.plugins['notes-workbench'];
const {HostingService}=require(BUNDLE);
const cache=new Map(),uploads=[];
const state={version:1,hosts:['imgbb','freeimage'].map(provider=>({id:provider,provider,name:provider,enabled:true,verifiedAt:1})),assets:{},published:{},prepared:{}};
const service=new HostingService(state,{
save:async()=>{},cache:async(id,bytes)=>cache.set(id,bytes),read:async id=>cache.get(id),hasKey:()=>true,
upload:async(host,bytes)=>{const id=require('crypto').createHash('sha256').update(bytes).digest('hex');uploads.push(host.id);return `https://${host.id==='imgbb'?'i.ibb.co':'iili.io'}/${id}.png`;},
check:async()=>({health:'ok'})});
window.__nwHostingSmoke={images,service,uploads,originalApi:Object.getOwnPropertyDescriptor(images,'hostingApi')};
Object.defineProperty(images,'hostingApi',{configurable:true,value:{version:1,resolve:(...args)=>service.resolve(...args),prepare:(...args)=>service.prepare(...args),complete:(...args)=>service.complete(...args)}});
const publisher=workbench.publisher;
publisher.settings={...workbench.settings,siteFolder:OUTPUT};publisher.hiddenFolder=OUTPUT+'-hidden';
publisher.publishedFiles=()=>app.vault.getMarkdownFiles().filter(file=>file.path.startsWith(FOLDER+'/'));
window.__nwHostingSmoke.publisher=publisher;
return true;
})()'''.replace('BUNDLE', json.dumps(str(bundle))).replace('OUTPUT', json.dumps(output)).replace('FOLDER', json.dumps(folder))
    ev(setup)
    local = ev('(async()=>{const t=window.__nwHostingSmoke,r=await t.publisher.build();return {pending:r.pendingImages,uploads:t.uploads.length,count:r.count}})()')
    assert local['pending'] == 3 and local['uploads'] == 0 and local['count'] == 2, local
    report['local_generation_without_upload'] = local
    published = ev('(async()=>{const t=window.__nwHostingSmoke,r=await t.publisher.build(()=>{},true);t.result=r;return {pending:r.pendingImages,uploads:t.uploads,usages:r.usages.length,reused:r.reused}})()')
    assert published['reused'] == 2 and published['pending'] == 0 and len(published['uploads']) == 3 and len(set(published['uploads'])) == 2, published
    contents = '\n'.join(p.read_text() for p in (ROOT / output).glob('*') if p.suffix in ['.json', '.html'])
    assert 'data:image/' not in contents and 'nw-images.invalid' not in contents
    assert 'https://i.ibb.co/' in contents and 'https://iili.io/' in contents
    assert 'data-nw-page-source' in contents and '交互图片' in contents and '嵌入正文' in contents
    report['hosted_full_article_and_nested_page'] = published
    again = ev('(async()=>{const t=window.__nwHostingSmoke;await t.publisher.build(()=>{},true);return t.uploads.length})()')
    assert again == 3, again
    report['repeat_build_reuses_uploads'] = True
    off = ev(f'(async()=>{{const r=await app.plugins.plugins["notes-workbench"].renderFile({json.dumps(folder + "/article.md")});return {{embedded:r.html.includes("data:image/"),warnings:r.warnings}}}})()')
    assert off['embedded'], off
    report['standalone_export_retains_local_images'] = off
    before = (ROOT / output / 'hosting-fixture.html').read_text()
    bad = article + '\n![[20 Private/missing.png]]\n'
    ev(f'(async()=>{{await app.vault.modify(app.vault.getAbstractFileByPath({json.dumps(folder + "/article.md")}),{json.dumps(bad)});return true}})()')
    time.sleep(.5)
    error = ev('(async()=>{try{await window.__nwHostingSmoke.publisher.build(()=>{},true);return null}catch(e){return String(e)}})()')
    assert error and ('私密' in error or '缺失' in error), error
    assert (ROOT / output / 'hosting-fixture.html').read_text() == before
    assert ev('window.__nwHostingSmoke.uploads.length') == 3
    report['private_reference_stops_before_upload_and_preserves_output'] = True
    # Inspect the actual new settings page without reading keys or changing any preference.
    ui = ev('''(async()=>{app.setting.open();app.setting.openTabById('notes-images');const t=app.setting.activeTab;await new Promise(resolve=>setTimeout(resolve,500));const r=t.containerEl;return {title:r.querySelector('.nw-suite-settings-header h2')?.textContent,headers:r.querySelectorAll('.nw-suite-settings-header').length,connected:r.isConnected,width:r.clientWidth,overflow:r.scrollWidth>r.clientWidth+2,providers:[...r.querySelectorAll('.nw-host-section')].length,buttons:[...r.querySelectorAll('button')].map(x=>x.textContent).filter(x=>x.includes('验证'))}})()''')
    assert ui['headers'] == 1 and not ui['overflow'] and ui['providers'] == 2 and ui['connected'] and ui['width'] > 0, ui
    report['settings_reuses_suite_components'] = ui
    print(json.dumps(report, ensure_ascii=False, indent=2))
    (WORKBENCH / 'test-results/image-hosting-integration.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
finally:
    ev('''(()=>{if(app.setting.activeTab?.id==='notes-images')app.setting.close();const t=window.__nwHostingSmoke;if(t){if(t.originalApi)Object.defineProperty(t.images,'hostingApi',t.originalApi);else delete t.images.hostingApi;delete window.__nwHostingSmoke;}return true})()''')
    ev(f'(async()=>{{const f=app.vault.getAbstractFileByPath({json.dumps(folder)});if(f)await app.vault.delete(f,true);return true}})()')
    bundle.unlink(missing_ok=True)
    (WORKBENCH / '.cache' / ('publication-' + hashlib.sha256(output.encode()).hexdigest() + '.json')).unlink(missing_ok=True)
    for directory in (ROOT / '30 Release').glob(pathlib.Path(output).name + '*'):
        if directory.name in [pathlib.Path(output).name, pathlib.Path(output).name + '-hidden'] or directory.name.startswith(pathlib.Path(output).name + '.previous-'):
            shutil.rmtree(directory)
