#!/usr/bin/env python3
"""Check figure references, table geometry, resizing and export in disposable notes."""
import importlib.util, json, pathlib, time, uuid, subprocess
ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', ROOT/'.workbench/scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(smoke)
ev = smoke.evaluate
identifier = uuid.uuid4().hex[:10]
folder = '10 Source/Workbench-figure-test-' + identifier
path = folder + '/figures.md'
original = ev('app.workspace.activeLeaf.view.getState()')
report = {}
fixture = '''# 图表交互验收

正文引用：[表](#tbl-demo)，[图](#fig-demo)。

<!-- notes-workbench:table -->
<!-- notes-workbench:visual {"id":"tbl-demo","caption":"不同模型的结果对比"} -->

| 模型 | 参数设置与说明 | 准确率 |
| --- | --- | --- |
| 基准模型 | 较长的说明文字应自动换行，表格默认铺满正文编辑区域。 | 92% |
| 优化模型 | 单元格保留 **加粗** 和其他原生 Markdown。 | 96% |

<!-- notes-workbench:visual {"id":"fig-demo","caption":"示意图"} -->

![[diagram.svg]]

文末。
'''
def wait(code):
    for _ in range(65):
        try:
            if smoke.evaluate(code, timeout=5): return
        except subprocess.TimeoutExpired: pass
        time.sleep(.12)
    raise AssertionError('Not ready: ' + code)
def source():
    for attempt in range(3):
        try: return smoke.evaluate('JSON.stringify(app.workspace.activeLeaf.view.editor.getValue())', timeout=5)
        except subprocess.TimeoutExpired:
            if attempt == 2: raise
def menu():
    geometry()
    ev('(()=>{const c=app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor").rows[1].cells[0],r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:r.x+15,clientY:r.y+15,button:2}));return true})()')
def click(title, hover=False):
    wait('[...document.querySelectorAll(".menu-item-title")].some(e=>e.textContent==='+json.dumps(title)+')')
    ev('(()=>{const e=[...document.querySelectorAll(".menu-item-title")].find(e=>e.textContent==='+json.dumps(title)+');if(!e)throw Error("Missing menu");e.closest(".menu-item").dispatchEvent(new MouseEvent('+json.dumps('mouseenter' if hover else 'click')+',{bubbles:true}));return true})()')
def geometry():
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor.nw-layout-table caption")')
    return ev('(()=>{const v=app.workspace.activeLeaf.view,t=v.containerEl.querySelector("table.table-editor"),w=t.parentElement;return {mode:t.dataset.nwTableMode,table:t.getBoundingClientRect().width,wrapper:w.getBoundingClientRect().width,scroll:w.scrollWidth,caption:t.caption?.textContent,image:[...v.containerEl.querySelectorAll(".nw-numbered-image .nw-visual-caption")].map(e=>e.textContent),columns:[...t.rows[0].cells].map(c=>c.getBoundingClientRect().width)}})()')
def drag(axis, delta, cancel=False):
    ev('(()=>{const t=app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor"),c=t.rows[1].cells[0],r=c.getBoundingClientRect(),x='+('r.right-2' if axis == 'column' else 'r.x+20')+',y='+('r.y+20' if axis == 'column' else 'r.bottom-2')+';c.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,pointerId:41,button:0,clientX:x,clientY:y}));window.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,cancelable:true,pointerId:41,clientX:x+'+str(delta if axis == 'column' else 0)+',clientY:y+'+str(delta if axis == 'row' else 0)+'}));window.dispatchEvent(new '+('KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true})' if cancel else 'PointerEvent("pointerup",{bubbles:true,pointerId:41})')+');return true})()')
try:
    ev('(()=>{const w=require("electron").remote.getCurrentWindow();window.__nwFigureThrottle=w.webContents.getBackgroundThrottling();w.webContents.setBackgroundThrottling(false);return true})()')
    ev(f'(async()=>{{await app.vault.createFolder({json.dumps(folder)});await app.vault.create({json.dumps(folder+"/diagram.svg")},\'<svg xmlns="http://www.w3.org/2000/svg" width="560" height="120"><rect width="560" height="120" rx="12" fill="#dbeafe"/><text x="180" y="68" font-size="24" fill="#1e40af">Figure reference</text></svg>\');const f=await app.vault.create({json.dumps(path)},{json.dumps(fixture)});await app.workspace.activeLeaf.openFile(f);await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:f.path,mode:"source",source:false}}}});return true}})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor.nw-layout-table caption")')
    time.sleep(.4)
    report['fit'] = geometry(); print(json.dumps(report['fit'],ensure_ascii=False),flush=True)
    assert source()==fixture, 'Rendering must never write captions into the Markdown document'
    assert abs(report['fit']['table']-report['fit']['wrapper']) < 6, report['fit']
    assert report['fit']['caption'] == '表 1　不同模型的结果对比'
    assert report['fit']['image'] == ['图 1　示意图']
    report['live_refs']=ev('[...app.workspace.activeLeaf.view.containerEl.querySelectorAll(".markdown-source-view a.nw-visual-reference")].map(e=>e.textContent)')
    assert report['live_refs']==['表 1','图 1'],report['live_refs']
    # Resize affordances work from both sides of a boundary, even over the
    # native wrapper that normally forces a text cursor.
    for axis,r,c,x,y in [('column',1,0,'b.right-9','b.y+20'),('column',1,1,'b.left+9','b.y+20'),('row',1,0,'b.x+25','b.bottom-9'),('row',2,0,'b.x+25','b.top+9')]:
        cursor=ev('(()=>{const t=app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor"),c=t.rows['+str(r)+'].cells['+str(c)+'],b=c.getBoundingClientRect(),e=c.querySelector(".table-cell-wrapper");e.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:'+x+',clientY:'+y+'}));return {cursor:getComputedStyle(e).cursor,guide:!!document.querySelector(".nw-table-resize-guide")}})()')
        assert cursor=={'cursor':'col-resize' if axis=='column' else 'row-resize','guide':True},cursor
    ev('(()=>{const v=app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-source-view .cm-editor");v.dispatchEvent(new PointerEvent("pointerleave"));return true})()')
    assert ev('!document.querySelector(".nw-table-resize-guide")')
    assert source()==fixture
    report['resize_cursor_both_sides']='passed'
    markdown_fixture=fixture.replace('![[diagram.svg]]','![Markdown 图片](diagram.svg)')
    ev('(()=>{app.workspace.activeLeaf.view.editor.setValue('+json.dumps(markdown_fixture)+');return true})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-source-view .nw-numbered-image .nw-visual-caption")')
    time.sleep(.2)
    assert source()==markdown_fixture, 'Markdown image captions must not enter the source'
    ev('(()=>{app.workspace.activeLeaf.view.editor.setValue('+json.dumps(fixture)+');return true})()');geometry()
    report['wiki_and_markdown_images']='passed'
    before=source(); drag('column',60)
    wait('app.workspace.activeLeaf.view.editor.getValue().includes("widths")')
    report['resized_fit']=geometry()
    assert report['resized_fit']['columns'][0]>report['fit']['columns'][0]+40, report
    ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()'); assert source()==before
    drag('column',40,True); assert source()==before
    report['resize_undo_cancel']='passed'
    drag('row',35);wait('app.workspace.activeLeaf.view.editor.getValue().includes("heights")')
    ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()');assert source()==before
    menu();click('横向滚动（宽列）')
    wait('app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor")?.dataset.nwTableMode==="scroll"')
    drag('column',420)
    wait('app.workspace.activeLeaf.view.editor.getValue().includes("widths")')
    report['scroll']=geometry();assert report['scroll']['scroll']>report['scroll']['wrapper']+150, report['scroll']
    report['fixed_caption']=ev('(()=>{const t=app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor"),w=t.parentElement,c=w.nextElementSibling,b=c.getBoundingClientRect(),before=b.x+b.width/2;w.scrollLeft=150;const after=c.getBoundingClientRect(),r=w.getBoundingClientRect();return {moved:Math.abs(before-after.x-after.width/2),centered:Math.abs(after.x+after.width/2-r.x-r.width/2),outside:!w.contains(c),scrollLeft:w.scrollLeft,overflowY:getComputedStyle(w).overflowY,noVerticalOverflow:w.scrollHeight<=w.clientHeight+1,caption:c.textContent}})()')
    assert report['fixed_caption']['moved']<1 and report['fixed_caption']['centered']<1 and report['fixed_caption']['outside'],report['fixed_caption']
    assert report['fixed_caption']['scrollLeft']>100 and report['fixed_caption']['noVerticalOverflow'],report['fixed_caption']
    menu();click('添加或修改题注')
    wait('!!document.querySelector(".nw-caption-modal textarea")')
    ev('(()=>{const e=document.querySelector(".nw-caption-modal textarea");e.value="修改后的题注";e.dispatchEvent(new Event("input",{bubbles:true}));[...document.querySelectorAll(".nw-caption-modal button")].find(e=>e.textContent==="保存").click();return true})()')
    wait('app.workspace.activeLeaf.view.editor.getValue().includes("修改后的题注")')
    ev('(async()=>{await app.workspace.activeLeaf.view.save();return true})()')
    report['export']=ev(f'(async()=>{{const s=await app.plugins.plugins["notes-workbench"].renderFile({json.dumps(path)}),d=new DOMParser().parseFromString(s.html,"text/html");return {{warnings:s.warnings,caption:d.querySelector("#tbl-demo caption")?.textContent,image:d.querySelector("#fig-demo")?.parentElement?.textContent,refs:[...d.querySelectorAll("a.nw-visual-reference")].map(e=>[e.textContent,e.getAttribute("href")]),mode:d.querySelector("#tbl-demo")?.dataset.nwTableMode}}}})()')
    assert report['export']['warnings']==[],report['export']
    assert report['export']['refs']==[['表 1','#tbl-demo'],['图 1','#fig-demo']],report['export']
    assert report['export']['caption']=='表 1　修改后的题注',report['export']
    menu()
    assert ev('(()=>{const e=[...document.querySelectorAll(".menu-item-title")].find(e=>e.textContent==="重置列宽与行高");return !!e?.closest(".menu-item")?.querySelector(".menu-item-icon svg")})()')
    ev('(()=>{document.body.click();return true})()')
    report['reset_menu_icon']='passed'
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"preview"}}}});app.workspace.activeLeaf.view.previewMode.rerender(true);return true}})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view #tbl-demo caption")')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view #fig-demo")')
    report['reading']=ev('(()=>{const v=app.workspace.activeLeaf.view.containerEl;return {caption:v.querySelector(".markdown-preview-view #tbl-demo caption")?.textContent,refs:[...v.querySelectorAll(".markdown-preview-view a.nw-visual-reference")].map(e=>e.textContent)}})()')
    assert report['reading']['refs']==['表 1','图 1'],report['reading']
    # Reorder source and place the figure well beyond the virtualized viewport.
    long_source=fixture.replace('<!-- notes-workbench:visual {"id":"fig-demo"', ('正文段落。\n\n'*100)+'<!-- notes-workbench:visual {"id":"fig-demo"')
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"source",source:false}}}});app.workspace.activeLeaf.view.editor.setValue({json.dumps(long_source)});app.workspace.activeLeaf.view.editor.setCursor(0,0);return true}})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view a[href="#fig-demo"]`)')
    ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view a[href="#fig-demo"]`).click();return true})()')
    wait('app.workspace.activeLeaf.view.editor.getCursor().line>100')
    assert ev('app.workspace.activeLeaf.view.editor.getLine(app.workspace.activeLeaf.view.editor.getCursor().line)')=='![[diagram.svg]]'
    report['live_jump_beyond_viewport']='passed'
    ev('(async()=>{await app.workspace.activeLeaf.view.save();return true})()')
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"preview"}}}});const v=app.workspace.activeLeaf.view;v.previewMode.rerender(true);v.setEphemeralState({{line:0}});return true}})()')
    time.sleep(.4)
    ev('(()=>{const e=app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view");e.scrollTop=0;e.dispatchEvent(new Event("scroll"));return true})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-preview-view a[href="#fig-demo"]`)')
    ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-preview-view a[href="#fig-demo"]`).click();return true})()')
    wait('app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view")?.scrollTop>1000')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(".markdown-preview-view #fig-demo")')
    report['reading_jump_beyond_viewport']='passed'
    # The reference command assigns an id and inserts a link in one undo step.
    command_source='# 命令验收\n\n引用：\n\n![Markdown 图片](diagram.svg)\n'
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"source",source:false}}}});const v=app.workspace.activeLeaf.view;v.editor.setValue({json.dumps(command_source)});v.editor.setCursor(2,3);app.commands.commands["notes-workbench:insert-figure-reference"].editorCallback(v.editor,v);return true}})()')
    wait('!!document.querySelector(".prompt .suggestion-item")')
    ev('(()=>{document.querySelector(".prompt .suggestion-item").click();return true})()')
    wait('app.workspace.activeLeaf.view.editor.getValue().includes("[图](#fig-")')
    report['reference_command']='passed'
    ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()');assert source()==command_source
    (ROOT/'.workbench/test-results/figures-integration.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps(report,ensure_ascii=False,indent=2))
finally:
    # Keep a diagnostic snapshot of our fixture only, never other open documents.
    if ev('app.workspace.getActiveFile()?.path')==path:
        (ROOT/'.workbench/test-results/figures-debug.json').write_text(json.dumps(ev('(()=>{const v=app.workspace.activeLeaf.view;return {source:v.editor.getValue(),dom:v.containerEl.innerHTML}})()'),ensure_ascii=False,indent=2))
    ev('(()=>{document.body.click();document.querySelectorAll(".nw-caption-modal .modal-close-button").forEach(e=>e.click());if(typeof window.__nwFigureThrottle==="boolean")require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(window.__nwFigureThrottle);delete window.__nwFigureThrottle;return true})()')
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{json.dumps(original)}}});const f=app.vault.getAbstractFileByPath({json.dumps(folder)});if(f)await app.vault.delete(f,true);return true}})()')
