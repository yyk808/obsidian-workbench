#!/usr/bin/env python3
"""Exercise real link menus and exports against an isolated local preview server."""
import base64
import http.server
import importlib.util
import json
import pathlib
import subprocess
import struct
import threading
import time
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', pathlib.Path(__file__).with_name('smoke-test.py'))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
ev = smoke.evaluate

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/missing':
            self.send_error(404)
            return
        if self.path == '/site-icon.svg':
            self.send_response(200)
            self.send_header('Content-Type', 'image/svg+xml')
            self.end_headers()
            self.wfile.write(b'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#6554c0"/><path d="M9 23V9l14 14V9" fill="none" stroke="white" stroke-width="3" stroke-linejoin="round"/></svg>')
            return
        if self.path == '/favicon.ico':
            png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=')
            self.send_response(200)
            self.send_header('Content-Type', 'image/x-icon')
            self.end_headers()
            self.wfile.write(struct.pack('<HHHBBBBHHII', 0, 1, 1, 1, 1, 0, 0, 1, 32, len(png), 22) + png)
            return
        if self.path == '/cover.png':
            self.send_response(200)
            self.send_header('Content-Type', 'image/png')
            self.end_headers()
            self.wfile.write(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII='))
            return
        if self.path == '/slow':
            time.sleep(1)
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write('<!doctype html><title>Fallback</title><link rel="icon" href="/site-icon.svg"><meta property="og:title" content="链接卡片 · 预览验收"><meta name="description" content="保存网页标题、摘要与封面，点击卡片跳转。"><meta property="og:image" content="/cover.png">'.encode())
    def log_message(self, *_args):
        pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/article'
path = '00 Assets/04 Writing Workbench/Link-card-test-' + uuid.uuid4().hex[:10] + '.md'
fixture = '# 链接卡片验收\n\n' + url + '\n\n[另一个相同链接](' + url + ')\n\n末尾正文。\n'
report = {}


def wait(code):
    for _ in range(45):
        result = ev(code, timeout=10)
        if result:
            return result
        time.sleep(.1)
    raise AssertionError('Timed out: ' + code)


def act(code):
    return ev('(()=>{' + code + ';return true})()')


def mode(value):
    ev('(async()=>{const t=window.__nwLinkCardSmoke;await t.leaf.setViewState({type:"markdown",state:{file:t.path,mode:' + json.dumps(value) + ',source:false},active:true});return true})()')


def menu(selector, index=0):
    act('document.body.click()')
    wait('window.__nwLinkCardSmoke.leaf.view.containerEl.querySelectorAll(' + json.dumps(selector) + ').length>' + str(index))
    act('const e=window.__nwLinkCardSmoke.leaf.view.containerEl.querySelectorAll(' + json.dumps(selector) + ')[' + str(index) + '],r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,button:2,clientX:r.x+Math.min(15,r.width/2),clientY:r.y+Math.min(10,r.height/2)}))')
    return ev('JSON.stringify([...document.querySelectorAll(".menu-item-title")].map(e=>e.textContent))')


def click(text):
    wait('[...document.querySelectorAll(".menu-item-title")].some(e=>e.textContent===' + json.dumps(text) + ')')
    act('[...document.querySelectorAll(".menu-item-title")].find(e=>e.textContent===' + json.dumps(text) + ').closest(".menu-item").click()')


def source():
    return ev('JSON.stringify(window.__nwLinkCardSmoke.leaf.view.getViewData())')

try:
    ev('(async()=>{window.__nwLinkCardSmoke={original:app.workspace.activeLeaf,path:' + json.dumps(path) + '};const t=window.__nwLinkCardSmoke;const f=await app.vault.create(t.path,' + json.dumps(fixture) + ');t.leaf=app.workspace.getLeaf("tab");await t.leaf.openFile(f);const w=require("electron").remote.getCurrentWindow();t.throttle=w.webContents.getBackgroundThrottling();w.webContents.setBackgroundThrottling(false);return true})()')
    mode('preview')
    items = menu('.markdown-preview-view a.external-link', 1)
    report['reading_menu'] = items
    assert items.count('转为链接卡片') == 1, items
    click('转为链接卡片')
    wait('window.__nwLinkCardSmoke.leaf.view.getViewData().includes("```link-card")')
    converted = source()
    assert converted.startswith('# 链接卡片验收\n\n' + url + '\n\n'), converted
    assert '链接卡片 · 预览验收' in converted and '"image"' in converted, converted
    assert converted.count('```link-card') == 1
    assert '"icon"' in converted and '/site-icon.svg' in converted
    report['clicked_duplicate_only'] = True
    wait('!!window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-preview-view .nw-link-card")')
    report['card_geometry'] = ev('(()=>{const e=window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".nw-link-card"),r=e.getBoundingClientRect();return {height:r.height,width:r.width,display:getComputedStyle(e).display,href:e.href,image:!!e.querySelector("img")}})()')
    wait('!!window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-preview-view .nw-link-card-icon.has-icon")')
    report['favicon_geometry'] = ev('(()=>{const e=window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-preview-view .nw-link-card-favicon"),r=e.getBoundingClientRect();return {width:r.width,height:r.height,visible:getComputedStyle(e).visibility,url:e.src}})()')
    assert report['favicon_geometry']['width'] == 18 and report['favicon_geometry']['height'] == 18 and report['favicon_geometry']['visible'] == 'visible', report['favicon_geometry']
    assert report['card_geometry']['height'] >= 126, report
    items = menu('.markdown-preview-view .nw-link-card')
    assert '编辑链接卡片' in items and '还原为普通链接' in items, items
    click('编辑链接卡片')
    wait('!!document.querySelector(".nw-link-card-modal")')
    act('const e=document.querySelectorAll(".nw-link-card-modal input")[1];e.value="手动修改的标题";e.dispatchEvent(new Event("input",{bubbles:true}));[...document.querySelectorAll(".nw-link-card-modal button")].find(e=>e.textContent==="保存").click()')
    wait('window.__nwLinkCardSmoke.leaf.view.getViewData().includes("手动修改的标题")')
    report['manual_edit'] = True
    menu('.markdown-preview-view .nw-link-card'); click('还原为普通链接')
    wait('!window.__nwLinkCardSmoke.leaf.view.getViewData().includes("```link-card")')
    report['restore'] = True
    mode('source')
    # Restore known source, then exercise the actual Live Preview URL menu.
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(' + json.dumps(fixture) + ');window.__nwLinkCardSmoke.leaf.view.editor.setCursor(6,0)')
    items = menu('.cm-url', 0)
    report['live_menu'] = items
    assert items.count('转为链接卡片') == 1, items
    click('转为链接卡片')
    wait('window.__nwLinkCardSmoke.leaf.view.getViewData().includes("```link-card")')
    converted = source()
    act('window.__nwLinkCardSmoke.leaf.view.editor.setCursor(window.__nwLinkCardSmoke.leaf.view.editor.lastLine(),0)')
    wait('!!window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-source-view .nw-link-card")')
    report['live_card'] = True
    menu('.markdown-source-view .nw-link-card')
    assert ev('[...document.querySelectorAll(".menu-item-title")].some(e=>e.textContent==="编辑链接卡片")')
    act('document.body.click();window.__nwLinkCardSmoke.leaf.view.editor.undo()')
    assert source() == fixture, source()
    report['undo_single_step'] = True
    act('window.__nwLinkCardSmoke.leaf.view.editor.redo()')
    assert source() == converted
    ev('(async()=>{await window.__nwLinkCardSmoke.leaf.view.save();return true})()')
    report['export'] = ev('(async()=>{const s=await app.plugins.plugins["notes-workbench"].renderFile(window.__nwLinkCardSmoke.path),d=new DOMParser().parseFromString(s.html,"text/html"),c=d.querySelector(".nw-link-card");return {warnings:s.warnings,count:d.querySelectorAll(".nw-link-card").length,title:c?.querySelector(".nw-link-card-title")?.textContent,image:c?.querySelector(".nw-link-card-image")?.getAttribute("src")?.startsWith("data:"),icon:c?.querySelector(".nw-link-card-icon.has-icon img")?.getAttribute("src")?.startsWith("data:image/png"),href:c?.getAttribute("href"),css:s.html.includes("a.nw-link-card")}})()')
    assert report['export']['warnings'] == [] and report['export']['count'] == 1 and report['export']['image'] and report['export']['css'], report['export']
    assert report['export']['icon'], report['export']
    # Missing images must not break offline HTML/PDF/blog output.
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(window.__nwLinkCardSmoke.leaf.view.getViewData().replace("/cover.png","/missing"))')
    ev('(async()=>{await window.__nwLinkCardSmoke.leaf.view.save();return true})()')
    report['missing_cover'] = ev('(async()=>{const s=await app.plugins.plugins["notes-workbench"].renderFile(window.__nwLinkCardSmoke.path),d=new DOMParser().parseFromString(s.html,"text/html");return {warnings:s.warnings,card:!!d.querySelector(".nw-link-card"),image:!!d.querySelector(".nw-link-card-image")}})()')
    assert report['missing_cover'] == {'warnings': [], 'card': True, 'image': False}, report['missing_cover']
    mode('preview')
    subprocess.run(['obsidian','vault=Notes','dev:screenshot','path='+str(ROOT/'.workbench/test-results/link-card-preview.png')],capture_output=True,check=True)
    # Previously saved cards gain the declared icon without changing their source.
    mode('source')
    legacy = '# Existing card\n\n```link-card\n' + json.dumps({'url':url+'?legacy', 'title':'保留原来的标题'}, ensure_ascii=False) + '\n```\n\nEnd\n'
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(' + json.dumps(legacy) + ');window.__nwLinkCardSmoke.leaf.view.editor.setCursor(window.__nwLinkCardSmoke.leaf.view.editor.lastLine(),0)')
    wait('window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-source-view .nw-link-card-icon.has-icon img")?.src.endsWith("/site-icon.svg")')
    assert source() == legacy
    report['legacy_icon_without_rewrite'] = True
    # A broken custom icon falls back to ICO and remains portable as PNG.
    ico_source = '# ICO fallback\n\n```link-card\n' + json.dumps({'url':url, 'icon':url.replace('/article','/missing')}) + '\n```\n\nEnd\n'
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(' + json.dumps(ico_source) + ');window.__nwLinkCardSmoke.leaf.view.editor.setCursor(window.__nwLinkCardSmoke.leaf.view.editor.lastLine(),0)')
    wait('window.__nwLinkCardSmoke.leaf.view.containerEl.querySelector(".markdown-source-view .nw-link-card-icon.has-icon img")?.src.endsWith("/favicon.ico")')
    ev('(async()=>{await window.__nwLinkCardSmoke.leaf.view.save();return true})()')
    report['ico_export'] = ev('(async()=>{const s=await app.plugins.plugins["notes-workbench"].renderFile(window.__nwLinkCardSmoke.path),d=new DOMParser().parseFromString(s.html,"text/html");return {warnings:s.warnings,icon:d.querySelector(".nw-link-card-icon.has-icon img")?.getAttribute("src")?.startsWith("data:image/png")}})()')
    assert report['ico_export'] == {'warnings':[], 'icon':True}, report['ico_export']
    # An in-flight fetch must not overwrite subsequent typing.
    mode('source')
    slow = url.replace('/article', '/slow')
    pending_source = '# Fetch conflict\n\n' + slow + '\n\nEnd\n'
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(' + json.dumps(pending_source) + ');window.__nwLinkCardSmoke.leaf.view.editor.setCursor(4,0)')
    menu('.cm-url'); click('转为链接卡片')
    act('const e=window.__nwLinkCardSmoke.leaf.view.editor;e.replaceRange("KEEP",{line:4,ch:3})')
    time.sleep(1.4)
    assert source() == pending_source.replace('End','EndKEEP'), source()
    report['concurrent_edit_preserved'] = True
    # Metadata failure still creates a functional card.
    missing = url.replace('/article', '/missing')
    act('window.__nwLinkCardSmoke.leaf.view.editor.setValue(' + json.dumps('# Unavailable\n\n' + missing + '\n\nEnd\n') + ');window.__nwLinkCardSmoke.leaf.view.editor.setCursor(4,0)')
    menu('.cm-url'); click('转为链接卡片')
    wait('window.__nwLinkCardSmoke.leaf.view.getViewData().includes("```link-card")')
    assert missing in source() and '"title"' not in source(), source()
    report['metadata_failure_fallback'] = True
    # Source inside a card remains tied to its original editor/file.
    act('window.__nwLinkCardSmoke.leaf.view.editor.setCursor(window.__nwLinkCardSmoke.leaf.view.editor.lastLine(),0)')
    menu('.markdown-source-view .nw-link-card'); click('编辑链接卡片')
    wait('!!document.querySelector(".nw-link-card-modal")')
    before_conflict = source()
    act('const e=window.__nwLinkCardSmoke.leaf.view.editor;e.replaceRange("TAIL",{line:e.lastLine(),ch:0});[...document.querySelectorAll(".nw-link-card-modal button")].find(e=>e.textContent==="保存").click()')
    wait('document.querySelector(".nw-link-card-status")?.textContent.includes("文稿已变化")')
    assert source() == before_conflict + 'TAIL', source()
    report['stale_modal_preserved'] = True
    (ROOT/'.workbench/test-results/link-card-integration.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
finally:
    try:
        (ROOT/'.workbench/test-results/link-card-debug.json').write_text(json.dumps(ev('(()=>{const t=window.__nwLinkCardSmoke;return {source:t?.leaf?.view?.editor?.getValue(),html:t?.leaf?.view?.containerEl.innerHTML,menus:[...document.querySelectorAll(".menu-item-title")].map(e=>e.textContent)}})()'),ensure_ascii=False,indent=2))
        ev('(async()=>{document.body.click();document.querySelectorAll(".nw-link-card-modal").forEach(e=>e.closest(".modal")?.querySelector(".modal-close-button, .modal-header-button:has(.lucide-x)")?.click());const t=window.__nwLinkCardSmoke;if(t){if(t.leaf){await t.leaf.setViewState({type:"empty"});t.leaf.detach();}if(t.original)app.workspace.setActiveLeaf(t.original,{focus:true});const f=app.vault.getAbstractFileByPath(t.path);if(f)await app.vault.delete(f,true);require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(t.throttle);delete window.__nwLinkCardSmoke}return true})()')
    finally:
        server.shutdown()
