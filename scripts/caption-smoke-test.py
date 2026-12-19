#!/usr/bin/env python3
"""Caption saves must preserve selections and scrolling in a long document."""
import importlib.util, json, pathlib, subprocess, time, uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', ROOT/'.workbench/scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(smoke)
ev = smoke.evaluate
def read(code):
    for attempt in range(3):
        try: return ev(code, timeout=5)
        except subprocess.TimeoutExpired:
            if attempt==2: raise
def wait(code):
    for _ in range(60):
        if read(code): return
        time.sleep(.1)
    raise AssertionError('Not ready: '+code)

path='10 Source/Workbench-caption-test-'+uuid.uuid4().hex[:10]+'.md'
original=read('app.workspace.activeLeaf.view.getState()')
report={}
table='| 模型 | 指标 |\n| --- | --- |\n| 基准 | 90% |\n| 改进 | 95% |'
prefix='# 题注编辑验收\n\n'+''.join('第 '+str(i)+' 段正文。\n\n' for i in range(90))
snapshot='(()=>{const e=app.workspace.activeLeaf.view.editor;return {selections:e.listSelections(),selected:e.getSelection(),line:e.getLine(e.getCursor().line),scroll:e.getScrollInfo(),source:e.getValue()}})()'
try:
    ev('(()=>{const w=require("electron").remote.getCurrentWindow();window.__nwCaptionThrottle=w.webContents.getBackgroundThrottling();w.webContents.setBackgroundThrottling(false);w.show();w.focus();return true})()')
    ev(f'(async()=>{{const f=await app.vault.create({json.dumps(path)},"# Test\\n");await app.workspace.activeLeaf.openFile(f);await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:f.path,mode:"source",source:false}}}});return true}})()')
    for entry in ['command','context-menu','double-click','caret','first-caption']:
        meta='' if entry=='first-caption' else '<!-- notes-workbench:visual {"id":"tbl-caption","caption":"原题注"} -->\n\n'
        source=prefix+meta+table+'\n\n继续编辑这一段正文。\n\n尾段。\n'
        ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.setValue('+json.dumps(source)+');const line=e.getValue().split("\\n").findIndex(s=>s.startsWith("继续编辑"));e.setSelection({line,ch:7},{line,ch:2});e.scrollIntoView({from:{line,ch:0},to:{line,ch:12}},true);return true})()')
        if entry=='caret': ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.setCursor(e.getCursor().line,4);return true})()')
        wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-source-view .nw-table-caption")')
        time.sleep(.15)
        before=read(snapshot)
        report[entry]={'before':before}
        assert before['scroll']['top']>2000, before['scroll']
        if entry=='command':
            ev('(()=>{const v=app.workspace.activeLeaf.view;app.commands.commands["notes-workbench:edit-figure-caption"].editorCallback(v.editor,v);return true})()')
            wait('!!document.querySelector(".prompt .suggestion-item")')
            ev('(()=>{document.querySelector(".prompt .suggestion-item").click();return true})()')
        elif entry=='context-menu':
            ev('(()=>{const c=app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor").rows[1].cells[0],r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.x+20,clientY:r.y+20,button:2}));const item=[...document.querySelectorAll(".menu-item-title")].find(e=>e.textContent==="添加或修改题注");item.closest(".menu-item").click();return true})()')
        else:
            ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-source-view .nw-table-caption").dispatchEvent(new MouseEvent("dblclick",{bubbles:true,cancelable:true,detail:2}));return true})()')
        wait('!!document.querySelector(".nw-caption-modal textarea")')
        ev('(()=>{const t=document.querySelector(".nw-caption-modal textarea");t.value="修改后的题注";t.dispatchEvent(new Event("input",{bubbles:true}));[...document.querySelectorAll(".nw-caption-modal button")].find(e=>e.textContent==="保存").click();return true})()')
        time.sleep(.25)
        after=read(snapshot)
        report[entry]={'before':before,'after':after}
        assert after['line']==before['line'] and after['selected']==before['selected'], (entry,report[entry])
        added=2 if entry=='first-caption' else 0
        expected=[{k:{**p,'line':p['line']+added} for k,p in s.items()} for s in before['selections']]
        assert after['selections']==expected, (entry,after['selections'],expected)
        assert abs(after['scroll']['top']-before['scroll']['top'])<1, (entry,after['scroll'],before['scroll'])
        assert table in after['source'] and '修改后的题注' in after['source']
        ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()')
        assert read('JSON.stringify(app.workspace.activeLeaf.view.editor.getValue())')==source
        print(entry+': selection, scroll and undo passed',flush=True)
    (ROOT/'.workbench/test-results/caption-position.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
finally:
    if read('app.workspace.getActiveFile()?.path')==path:
        report['debug']=read('(()=>{const v=app.workspace.activeLeaf.view;return {mode:v.getMode(),captions:[...v.containerEl.querySelectorAll(".nw-table-caption")].map(e=>({line:e.dataset.nwVisualLine,live:!!e.closest(".markdown-source-view"),editor:!!e.closest(".cm-editor"),parent:e.parentElement?.className,text:e.textContent})),modals:[...document.querySelectorAll(".modal-title")].map(e=>e.textContent)}})()')
    (ROOT/'.workbench/test-results/caption-position-debug.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    ev('(()=>{document.querySelectorAll(".nw-caption-modal .modal-close-button").forEach(e=>e.click());if(typeof window.__nwCaptionThrottle==="boolean")require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(window.__nwCaptionThrottle);delete window.__nwCaptionThrottle;return true})()')
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{json.dumps(original)}}});const f=app.vault.getFileByPath({json.dumps(path)});if(f)await app.vault.delete(f,true);return true}})()')
