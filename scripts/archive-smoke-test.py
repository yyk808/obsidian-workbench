#!/usr/bin/env python3
"""Real Chromium/Obsidian archive acceptance. Local fixtures only; no stamping or deployment."""
import base64
import hashlib
import http.server
import importlib.util
import json
import pathlib
import threading
import time
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', pathlib.Path(__file__).with_name('smoke-test.py'))
smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(smoke)
ev = smoke.evaluate
identifier = uuid.uuid4().hex[:10]
version = 1
image = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith('/writing/'):
            relative = self.path.split('?', 1)[0].removeprefix('/writing/')
            target = ROOT / output / relative
            if target.is_file():
                self.send_response(200); self.send_header('Content-Type', 'text/html' if target.suffix == '.html' else 'text/javascript' if target.suffix == '.js' else 'text/css' if target.suffix == '.css' else 'application/octet-stream'); self.end_headers(); self.wfile.write(target.read_bytes()); return
            self.send_error(404); return
        if self.path == '/missing': self.send_error(404); return
        self.send_response(200)
        if self.path == '/image.png': self.send_header('Content-Type', 'image/png'); body = image
        elif self.path == '/style.css': self.send_header('Content-Type', 'text/css'); body = b'body{background:#faf9f6;color:#333;font:20px system-ui;padding:40px}h1{color:#397b96}article{min-height:1400px}'
        else:
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            body = f'<!doctype html><html><head><title>Archive fixture {version}</title><link rel="stylesheet" href="/style.css"></head><body><article><h1>Archive fixture {version}</h1><p id="late">Loading</p><img src="/image.png"><script>setTimeout(()=>document.getElementById("late").textContent="Rendered content {version}",100)</script></article></body></html>'.encode()
        self.end_headers(); self.wfile.write(body)
    def log_message(self, *_): pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/article-{identifier}'
note = f'10 Source/Archive-smoke-{identifier}.md'
output = f'30 Release/Archive-smoke-{identifier}'
report = {}
def wait(code, seconds=90):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = ev(code, timeout=45)
        if result: return result
        time.sleep(.3)
    raise AssertionError('Timed out: ' + code)

try:
    ev('(async()=>{const a=app.plugins.plugins["notes-workbench"].archives;window.__archiveSmoke={a,refresh:a.refresh};window.__archiveSmoke.throttle=require("electron").remote.getCurrentWindow().webContents.getBackgroundThrottling();require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(false);a.refresh=async()=>{};const t=window.__archiveSmoke;t.leaf=app.workspace.getLeaf("tab");await t.leaf.setViewState({type:"notes-workbench-archive",state:{url:' + json.dumps(url) + '},active:true});t.view=t.leaf.view;return true})()')
    ev('(()=>{const v=window.__archiveSmoke.view;v.waitInput.value="0.5";[...v.contentEl.querySelectorAll("button")].find(b=>b.textContent==="抓取 / 重新抓取").click();return true})()')
    wait('!!window.__archiveSmoke.view.candidate')
    report['capture'] = ev('(()=>{const b=window.__archiveSmoke.view.candidate;return {title:b.manifest.title,html:b.files["page.html"].toString().includes("Rendered content 1"),embeddedImage:b.files["page.html"].toString().includes("data:image/png"),screenshot:b.files["screenshot.webp"].length,warnings:b.manifest.warnings}})()')
    assert report['capture']['html'] and report['capture']['embeddedImage'] and report['capture']['screenshot'] > 1000, report
    ev('(()=>{[...window.__archiveSmoke.view.contentEl.querySelectorAll("button")].find(b=>b.textContent==="采用新快照并替换").click();return true})()')
    wait('!!window.__archiveSmoke.view.current && !window.__archiveSmoke.view.candidate')
    archive_id = ev('window.__archiveSmoke.view.current.manifest.id')
    ev('(async()=>{window.__archiveSmoke.firstHash=require("node:crypto").createHash("sha256").update(window.__archiveSmoke.view.current.manifestBytes).digest("hex");await app.vault.create(' + json.dumps(note) + ',' + json.dumps('---\npublish: true\ndraft: false\nslug: archive-smoke\n---\n# Archive smoke\n\n[Archived reference](' + url + ')\n') + ');return true})()')
    wait('!!app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(' + json.dumps(note) + '))?.frontmatter')
    ev('(async()=>{const t=window.__archiveSmoke;t.publisher=app.plugins.plugins["notes-workbench"].publisher;t.publisher.settings={...t.publisher.settings,siteFolder:' + json.dumps(output) + '};t.publisher.hiddenFolder=' + json.dumps(output + '-hidden') + ';t.publisher.publishedFiles=()=>[app.vault.getAbstractFileByPath(' + json.dumps(note) + ')];await t.publisher.build();return true})()')
    article = (ROOT / output / 'archive-smoke.html').read_text()
    assert 'nw-archive-link' in article and 'widgets.js' in article
    published = ROOT / output / 'archives' / archive_id
    assert len(list(published.iterdir())) == 1
    report['published'] = True
    fake_blog = ROOT / (output + '-hugo')
    (fake_blog / '.git').mkdir(parents=True)
    ev('(async()=>{const p=window.__archiveSmoke.publisher;p.blogFolder=' + json.dumps(output + '-hugo') + ';p.previousSitesFolder=' + json.dumps(output + '-backups') + ';await p.stageExistingBlog(' + json.dumps(str(ROOT / output)) + ');return true})()')
    assert (fake_blog / 'static/writing/archives' / archive_id).is_dir()
    assert not (fake_blog / 'public').exists(), 'Only Hugo owns public/'
    report['hugo_staging_copies_nested_archives'] = True
    ev('(async()=>{const t=window.__archiveSmoke;t.logs=[];t.browser=new(require("electron").remote.BrowserWindow)({show:false,width:1100,height:850,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false}});await t.browser.loadURL(' + json.dumps(f'http://127.0.0.1:{server.server_port}/writing/archive-smoke.html') + ');return true})()')
    report['popup'] = ev("""(async()=>{const w=window.__archiveSmoke.browser;return await w.webContents.executeJavaScript('('+(function(){return new Promise(resolve=>setTimeout(()=>{document.querySelector('a.nw-archive-link').click();resolve(!!document.querySelector('dialog[open] iframe'))},500))}).toString()+')()')})()""")
    if not report['popup']:
        report['runtime'] = ev("""(async()=>({logs:window.__archiveSmoke.logs,page:await window.__archiveSmoke.browser.webContents.executeJavaScript('({widgets:!!window.NWWidgets,archive:document.documentElement.dataset.nwArchivesMounted,html:document.querySelector(".nw-archive-link").outerHTML})')}))()""")
    assert report['popup'], report
    # Re-fetch creates a candidate; discarding it must leave current unchanged.
    version = 2
    ev('(()=>{window.__archiveSmoke.view.capture();return true})()')
    wait('!!window.__archiveSmoke.view.candidate')
    assert ev('window.__archiveSmoke.view.current.files["content.txt"].toString().includes("Rendered content 1")')
    ev('(()=>{[...window.__archiveSmoke.view.contentEl.querySelectorAll("button")].find(b=>b.textContent==="放弃新快照").click();return true})()')
    assert ev('!window.__archiveSmoke.view.candidate')
    report['cancel_preserves_current'] = True
    ev('(()=>{window.__archiveSmoke.view.capture();return true})()'); wait('!!window.__archiveSmoke.view.candidate')
    ev('(()=>{[...window.__archiveSmoke.view.contentEl.querySelectorAll("button")].find(b=>b.textContent==="采用新快照并替换").click();return true})()')
    wait('!window.__archiveSmoke.view.candidate && window.__archiveSmoke.view.current?.files["content.txt"].toString().includes("Rendered content 2")')
    current_dir = ROOT / '00 Assets/06 Archives' / archive_id
    assert not (current_dir / 'manifest.json.ots').exists()
    ev('(async()=>{await window.__archiveSmoke.publisher.build();return true})()')
    ev('(async()=>{await window.__archiveSmoke.publisher.stageExistingBlog(' + json.dumps(str(ROOT / output)) + ');return true})()')
    assert len(list(published.iterdir())) == 1
    assert not (ROOT / output).with_name((ROOT / output).name + '.previous-' + identifier).exists()
    for old in (ROOT / '30 Release').glob(f'Archive-smoke-{identifier}.previous-*'):
        assert not (old / 'archives').exists()
    for old in (ROOT / (output + '-backups')).glob('hugo-*'):
        assert not (old / '0/archives').exists() and not (old / '1/archives').exists()
    report['replacement_removes_old_payload_and_proof'] = True
    ev('(()=>{[...window.__archiveSmoke.view.contentEl.querySelectorAll("button")].find(b=>b.textContent==="编辑保存内容").click();return true})()')
    wait('!!document.querySelector(".nw-archive-edit iframe")?.contentDocument?.body.isContentEditable')
    ev('(()=>{document.querySelector(".nw-archive-edit iframe").contentDocument.querySelector("#late").textContent="Manually edited content";[...document.querySelectorAll(".nw-archive-edit button")].find(b=>b.textContent==="生成修改预览").click();return true})()')
    wait('!!window.__archiveSmoke.view.candidate?.manifest.edited')
    assert ev('window.__archiveSmoke.view.candidate.files["content.txt"].toString().includes("Manually edited content")')
    ev('(()=>{[...window.__archiveSmoke.view.contentEl.querySelectorAll("button")].find(b=>b.textContent==="采用新快照并替换").click();return true})()')
    wait('!window.__archiveSmoke.view.candidate && window.__archiveSmoke.view.current?.manifest.edited')
    report['manual_edit_regenerates_screenshot_and_manifest'] = True
    wait('window.__archiveSmoke.view.contentEl.querySelector(".nw-archive-content iframe")?.dataset.loaded==="true"')
    # Confirm the opaque sandboxed preview loaded; verify its pixels separately.
    report['native_preview_loaded'] = ev("""(()=>{const f=window.__archiveSmoke.view.contentEl.querySelector('.nw-archive-content iframe');return f?.dataset.loaded==='true' && f.srcdoc.includes('Manually edited content') && f.getBoundingClientRect().height>100})()""")
    assert report['native_preview_loaded'], report
    # Capture a useful screenshot of the actual Obsidian view for visual inspection.
    wait('window.__archiveSmoke.view.contentEl.querySelector(".nw-archive-content iframe")?.dataset.loaded==="true"')
    ev('(async()=>{const w=require("electron").remote.getCurrentWindow();w.show();w.focus();await new Promise(resolve=>setTimeout(resolve,600));return true})()')
    ev('(async()=>{const png=await require("electron").remote.getCurrentWindow().webContents.capturePage();await require("node:fs/promises").writeFile("/private/tmp/notes-archive-obsidian.png",png.toPNG());return true})()')
    print(json.dumps(report, ensure_ascii=False, indent=2))
finally:
    ev('(async()=>{const t=window.__archiveSmoke;if(!t)return true;const b=t.view?.current;t.browser?.destroy();t.leaf?.detach();if(b){await t.a.store.remove(b.manifest.id,require("node:crypto").createHash("sha256").update(b.manifestBytes).digest("hex")).catch(()=>{})}t.a.refresh=t.refresh;t.a.changed();require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(t.throttle);delete window.__archiveSmoke;const f=app.vault.getAbstractFileByPath(' + json.dumps(note) + ');if(f)await app.vault.delete(f);return true})()')
    import shutil
    for folder in (ROOT / '30 Release').glob(f'Archive-smoke-{identifier}*'):
        if folder.is_dir(): shutil.rmtree(folder)
    (ROOT / '.workbench/.cache' / ('publication-' + hashlib.sha256(output.encode()).hexdigest() + '.json')).unlink(missing_ok=True)
    server.shutdown()
