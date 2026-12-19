#!/usr/bin/env python3
"""Exercise the native table context menu in Obsidian using disposable notes."""
import importlib.util,json,pathlib,subprocess,time,uuid,shutil
ROOT=pathlib.Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('smoke',ROOT/'.workbench/scripts/smoke-test.py');smoke=importlib.util.module_from_spec(spec);spec.loader.exec_module(smoke)
def ev(code):
 result=smoke.evaluate(code)
 time.sleep(.06)
 return result
identifier=uuid.uuid4().hex[:10]
folder='10 Source/Workbench-table-test-'+identifier
path=folder+'/table.md'
report={}
hidden_catalog=ROOT/'30 Release/36 Hidden Articles/catalog.json'
original_hidden=hidden_catalog.read_bytes() if hidden_catalog.exists() else None
original_view=ev('app.workspace.activeLeaf.view.getState()')
fixture='---\npublish: true\ndraft: false\nslug: table-test\n---\n\n# Table test\n\n| A | B | C |\n| --- | --- | --- |\n| 一 | 二 | 三 |\n| 四 | 五 | 六 |\n| 七 | 八 | 九 |\n\nUNCHANGED-TAIL\n'

def wait(code):
 for _ in range(80):
  try:
   if smoke.evaluate(code,timeout=5):return
  except subprocess.TimeoutExpired: pass
  time.sleep(.1)
 debug=ev('(()=>{const v=app.workspace.activeLeaf.view;return {mode:v.getMode(),state:v.getState(),source:v.editor?.getValue(),preview:v.containerEl.querySelector(".markdown-preview-view")?.outerHTML}})()')
 (ROOT/'.workbench/test-results/table-context-debug.json').write_text(json.dumps(debug,ensure_ascii=False,indent=2))
 raise AssertionError('Not ready: '+code)

def tables():
 wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view table.table-editor`)')

def menu(r,c):
 tables()
 ev(f'(()=>{{const c=app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view table.table-editor`).rows[{r}].cells[{c}],b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("contextmenu",{{bubbles:true,cancelable:true,clientX:b.x+10,clientY:b.y+10,button:2}}));return true}})()')
 wait('[...document.querySelectorAll(".menu-item-title")].some(e=>e.textContent==="下方插入行")')
 assert ev('!document.querySelector(`.nw-table-editor,.nw-table-edit-float`)')

def click(title,hover=False):
 code='''(()=>{const e=[...document.querySelectorAll('.menu-item-title')].find(e=>e.textContent===TITLE);if(!e)throw Error('Missing menu item: '+TITLE);const p=e.closest('.menu-item');if(p.classList.contains('is-disabled'))throw Error('Disabled: '+TITLE);p.dispatchEvent(new MouseEvent(EVENT,{bubbles:true}));return true})()'''
 ev(code.replace('TITLE',json.dumps(title)).replace('EVENT',json.dumps('mouseenter' if hover else 'click')))

def source():
 for attempt in range(3):
  try:return smoke.evaluate('JSON.stringify(app.workspace.activeLeaf.view.editor.getValue())',timeout=5)
  except subprocess.TimeoutExpired:
   if attempt==2:raise
def undo_to(before):
 ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()')
 actual=source()
 assert actual==before, {'expected':before,'actual':actual}

def restore():
 ev('(()=>{document.body.click();app.workspace.activeLeaf.view.editor.setValue('+json.dumps(fixture)+');return true})()')
 wait('app.workspace.activeLeaf.view.editor.getValue()==='+json.dumps(fixture))
 time.sleep(.15)
 tables()

try:
 ev('(()=>{document.querySelectorAll(".nw-table-picker .modal-header-button").forEach(e=>e.click());const w=require("electron").remote.getCurrentWindow();window.__nwTableThrottle=w.webContents.getBackgroundThrottling();w.webContents.setBackgroundThrottling(false);w.show();w.focus();return true})()')
 ev(f'(async()=>{{await app.vault.createFolder({json.dumps(folder)});const f=await app.vault.create({json.dumps(path)},{json.dumps(fixture)});await app.workspace.getLeaf(false).openFile(f);await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:f.path,mode:"source",source:false}}}});return true}})()')
 tables()
 # The context belongs to the clicked cell, regardless of the document caret.
 before=source();menu(2,1);click('下方插入行')
 wait('app.workspace.activeLeaf.view.editor.getValue().split("\\n").filter(l=>l.startsWith("|")).length===6')
 rows=[l for l in source().split('\n') if l.startswith('|')]
 assert [c.strip() for c in rows[4].split('|')[1:-1]]==['','',''],rows
 assert 'UNCHANGED-TAIL' in source();undo_to(before)
 report['right_clicked_cell_insert_and_native_undo']='passed';print('Insert and undo passed',flush=True)
 menu(1,1);click('向右合并');wait('app.workspace.activeLeaf.view.editor.getValue().includes("二 三")')
 wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view td[colspan="2"]`)')
 merged=source();menu(1,1);click('拆分单元格');wait('!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view td[colspan="2"]`)');undo_to(merged)
 report['merge_split_and_undo']='passed'
 restore();tables()
 # Native cell entry reformats Markdown; the selection anchor must survive it.
 ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view table.table-editor`).rows[1].cells[0].dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0}));return true})()')
 ev('(()=>{const e=app.workspace.activeLeaf.view.editor,lines=e.getValue().split("\\n"),start=lines.findIndex(l=>l.startsWith("|"));let end=start;while(lines[end+1]?.startsWith("|"))end++;e.replaceRange(lines.slice(start,end+1).map(l=>l.replaceAll(" |","  |")).join("\\n"),{line:start,ch:0},{line:end,ch:lines[end].length},"+input");return true})()')
 tables()
 ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view table.table-editor`).rows[2].cells[1].dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,button:0,shiftKey:true}));return true})()')
 selected=ev('document.querySelectorAll(".nw-cell-selected").length')
 assert selected==4, {'selected':selected,'source':source()}
 menu(2,1);click('合并选中单元格');wait('app.workspace.activeLeaf.view.editor.getValue().includes("一 二 四 五")')
 wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-source-view td[rowspan="2"][colspan="2"]`)')
 # Tab and Shift+Tab skip hidden placeholders, keeping native editing active.
 wait('document.activeElement?.textContent==="一 二 四 五"')
 before_tab=source()
 ev('(()=>{document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true,cancelable:true}));return true})()')
 wait('document.activeElement?.textContent==="三"')
 assert source()==before_tab
 ev('(()=>{document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",shiftKey:true,bubbles:true,cancelable:true}));return true})()')
 wait('document.activeElement?.textContent==="一 二 四 五"')
 assert source()==before_tab
 report['merged_cell_tab_and_shift_tab']='passed'
 report['shift_selection_rectangle_merge']='passed';print('Merge, split, selection passed',flush=True)
 # The source snapshot must not overwrite concurrent note changes.
 menu(1,0)
 ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.replaceRange("\\nCONCURRENT-CHANGE",{line:e.lastLine(),ch:e.getLine(e.lastLine()).length});return true})()')
 concurrent=source();click('下方插入行');assert source()==concurrent
 report['concurrent_edit_protected']='passed';print('Concurrent guard passed',flush=True)
 # Snapshot/portable publication still renders the exact same merged structure.
 ev('(async()=>{await app.workspace.activeLeaf.view.save();return true})()')
 snapshot=ev(f'(async()=>{{const s=await app.plugins.plugins["notes-workbench"].renderFile({json.dumps(path)});const d=new DOMParser().parseFromString(s.html,"text/html");return {{warnings:s.warnings,rows:d.querySelector(`td[rowspan="2"]`)?.rowSpan,cols:d.querySelector(`td[rowspan="2"]`)?.colSpan,placeholders:d.querySelectorAll(".nw-covered-cell").length}}}})()')
 assert snapshot=={'warnings':[],'rows':2,'cols':2,'placeholders':0},snapshot
 ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"preview"}}}});return true}})()')
 ev('(()=>{const v=app.workspace.activeLeaf.view;v.previewMode.rerender(true);v.containerEl.querySelector(".markdown-preview-view").scrollTop=0;return true})()')
 wait('!!app.workspace.activeLeaf.view.containerEl.querySelector(`.markdown-preview-view td[rowspan="2"][colspan="2"]`)')
 report['live_preview_reading_and_portable_html']=snapshot
 out=f'30 Release/Workbench-table-test-{identifier}'
 ev(f'(()=>{{const p=app.plugins.plugins["notes-workbench"];window.__nwTablePublisher=p.publisher;window.__nwTablePublisherState={{settings:p.publisher.settings,publishedFiles:p.publisher.publishedFiles}};window.__nwTablePublisher.settings={{...p.settings,siteFolder:{json.dumps(out)}}};const all=window.__nwTablePublisher.publishedFiles.bind(window.__nwTablePublisher);window.__nwTablePublisher.publishedFiles=()=>all().filter(f=>f.path.startsWith({json.dumps(folder+"/")}));return true}})()')
 wait(f'app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(path)}))?.frontmatter?.publish===true')
 build=ev('(async()=>await window.__nwTablePublisher.build())()');assert build['count']==1,build
 html=(ROOT/out/'table-test.html').read_text();assert 'rowspan="2" colspan="2"' in html
 ev(f'(async()=>{{await app.vault.create({json.dumps(folder+"/private.md")},"---\\npublish: false\\n---\\nPRIVATE-TABLE-SECRET");const f=app.vault.getAbstractFileByPath({json.dumps(path)});await app.vault.modify(f,(await app.vault.read(f)).replace("九","![[private]]"));return true}})()')
 wait(f'(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(path)}))?.embeds?.length??0)>0')
 error=ev('(async()=>{try{await window.__nwTablePublisher.build();return null}catch(e){return String(e)}})()');assert error and '未授权发布' in error,error
 assert (ROOT/out/'table-test.html').read_text()==html
 report['blog_and_private_table_embed_protected']='passed'
 target=ROOT/'.workbench/test-results'/f'table-site-{identifier}';shutil.move(ROOT/out,target)
 for p in (ROOT/'30 Release').glob(f'Workbench-table-test-{identifier}.previous-*'):shutil.move(p,target.parent/p.name)
 # Insertion now ends at the document; no second editor window.
 ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:{json.dumps(path)},mode:"source",source:false}}}});return true}})()')
 wait('app.workspace.activeLeaf.view.getMode()==="source"')
 ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.setCursor(e.lastLine(),0);app.commands.commands["notes-workbench:insert-table"].editorCallback(e,app.workspace.activeLeaf.view);return true})()')
 wait('document.querySelectorAll(".nw-size-grid button").length===80')
 ev('(()=>{document.querySelector(`.nw-size-grid [data-row="3"][data-col="3"]`).click();return true})()')
 wait('!document.querySelector(`.nw-table-picker`)')
 assert ev('!document.querySelector(`.nw-table-editor`)')
 assert source().count('<!-- notes-workbench:table -->')==2
 report['picker_inserts_directly']='passed'
 (ROOT/'.workbench/test-results/tables-integration.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
finally:
 if original_hidden is not None: hidden_catalog.write_bytes(original_hidden)
 elif hidden_catalog.exists(): hidden_catalog.unlink()
 ev('(()=>{if(window.__nwTablePublisherState&&window.__nwTablePublisher)Object.assign(window.__nwTablePublisher,window.__nwTablePublisherState);delete window.__nwTablePublisherState;return true})()')
 ev('(()=>{document.body.click();document.querySelectorAll(".nw-table-picker .modal-header-button").forEach(b=>b.click());delete window.__nwTablePublisher;if(typeof window.__nwTableThrottle==="boolean")require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(window.__nwTableThrottle);delete window.__nwTableThrottle;return true})()')
 ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{json.dumps(original_view)}}});const f=app.vault.getAbstractFileByPath({json.dumps(folder)});if(f)await app.vault.delete(f,true);return true}})()')
