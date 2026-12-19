#!/usr/bin/env python3
"""Check Obsidian's public renderer, Live Preview, and actual PDF/HTML output."""
import importlib.util, json, os, pathlib, subprocess, sys, time, uuid
ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', ROOT / '.workbench/scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(smoke)
ev = smoke.evaluate
note = '10 Source/Workbench-page-' + uuid.uuid4().hex[:10] + '.md'
result = {}
content = '# 原生页面验收\n\n' + (ROOT / '00 Assets/03 Templates/交互·原生页面.md').read_text() + '\n\n验收结束。\n'
# Exercise foreground rendering even when the test is launched behind Codex.
background = ev('(()=>{const c=require("electron").remote.getCurrentWebContents();const previous=c.getBackgroundThrottling();c.setBackgroundThrottling(false);return previous})()')
try:
    ev(f'(async()=>{{await app.vault.create({json.dumps(note)},{json.dumps(content)});const snapshot=await app.plugins.plugins["notes-workbench"].renderFile({json.dumps(note)});const root=document.body.createDiv({{cls:"markdown-preview-view markdown-rendered"}});root.style.cssText="position:fixed;left:-10000px;top:0;width:740px";const doc=new DOMParser().parseFromString(snapshot.articleHtml,"text/html");root.append(document.importNode(doc.querySelector(".nw-document"),true));window.__nwPageSmoke={{root}};return true}})()')
    for _ in range(60):
        status = ev('(()=>{const root=window.__nwPageSmoke.root.querySelector(".nw-page");return {status:root?.dataset.nwPageStatus,height:root?.querySelector("iframe")?.getBoundingClientRect().height}})()')
        if status.get('status') == 'ready' and status.get('height', 0) > 160: break
        time.sleep(.2)
    assert status.get('status') == 'ready' and status['height'] > 160, status
    result['markdownRenderer'] = status
    ev(f'(async()=>{{const state=window.__nwPageSmoke;state.leaf=app.workspace.getLeaf("tab");await state.leaf.openFile(app.vault.getAbstractFileByPath({json.dumps(note)}));await state.leaf.view.setState({{...state.leaf.view.getState(),mode:"source",source:false}},{{}});app.workspace.setActiveLeaf(state.leaf,{{focus:true}});state.leaf.view.editor.setCursor({{line:{len(content.splitlines())-1},ch:0}});return true}})()')
    for _ in range(60):
        status = ev('(()=>{const roots=[...window.__nwPageSmoke.leaf.view.contentEl.querySelectorAll(".cm-content .nw-page")];const root=roots.find(el=>el.getClientRects().length)||roots[0];return {status:root?.dataset.nwPageStatus,height:root?.querySelector("iframe")?.getBoundingClientRect().height,live:!!root?.closest(".cm-preview-code-block")}})()')
        if status.get('status') == 'ready' and status.get('height', 0) > 160: break
        time.sleep(.2)
    assert status.get('status') == 'ready' and status['height'] > 160 and status['live'], status
    result['livePreview'] = status
    result['export'] = ev(f'(async()=>{{const p=app.plugins.plugins["notes-workbench"];const s=await p.renderFile({json.dumps(note)});await require("node:fs/promises").writeFile({json.dumps(str(ROOT / ".workbench/test-results/pages/obsidian.html"))},s.html);return {{warnings:s.warnings,pdf:await p.exportFile({json.dumps(note)},"pdf")}}}})()', timeout=60)
    assert not result['export']['warnings'], result
    pdf = ROOT / '.workbench/test-results/pages/obsidian.pdf'
    pathlib.Path(result['export']['pdf']).replace(pdf)
    text = subprocess.check_output([os.environ.get('PDF_PYTHON', sys.executable), '-c', 'import sys; from pypdf import PdfReader; print("\\n".join(p.extract_text() or "" for p in PdfReader(sys.argv[1]).pages))', str(pdf)], text=True)
    assert '波形实验' in text and '频率' in text, 'PDF omitted the native page'
    result['export']['pdf'] = 'test-results/pages/obsidian.pdf'
    (ROOT / '.workbench/test-results/pages/obsidian-report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
    print(json.dumps(result,ensure_ascii=False,indent=2))
finally:
    ev(f'(()=>{{require("electron").remote.getCurrentWebContents().setBackgroundThrottling({json.dumps(background)});return true}})()')
    ev(f'(async()=>{{const s=window.__nwPageSmoke;s?.component?.unload();s?.root?.remove();s?.leaf?.detach();delete window.__nwPageSmoke;const f=app.vault.getAbstractFileByPath({json.dumps(note)});if(f)await app.vault.delete(f,true);return true}})()')
