#!/usr/bin/env python3
"""Track painted frames while resizing and changing native tables."""
import importlib.util, json, pathlib, subprocess, time, uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', ROOT/'.workbench/scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec); spec.loader.exec_module(smoke)
ev = smoke.evaluate
path = '10 Source/Workbench-resize-test-' + uuid.uuid4().hex[:10] + '.md'
original = ev('app.workspace.activeLeaf.view.getState()')
report = {}

def wait(code):
    for _ in range(60):
        try:
            if smoke.evaluate(code, timeout=5): return
        except subprocess.TimeoutExpired: pass
        time.sleep(.1)
    raise AssertionError('Not ready: ' + code)

try:
    ev('(()=>{const w=require("electron").remote.getCurrentWindow();window.__nwResizeThrottle=w.webContents.getBackgroundThrottling();w.webContents.setBackgroundThrottling(false);return true})()')
    ev(f'(async()=>{{const f=await app.vault.create({json.dumps(path)},"# Resize test\\n");await app.workspace.activeLeaf.openFile(f);await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{{file:f.path,mode:"source",source:false}}}});return true}})()')
    for mode in ['fit', 'scroll', 'plain']:
        table = '| Model  | Description | Score |\n| :--- | --- | ---: |\n| First | A longer description that wraps onto multiple lines. | 90 |\n| Second | Keep **formatting** and [links](#heading). | 95 |'
        meta = '<!-- notes-workbench:table -->\n<!-- notes-workbench:visual ' + json.dumps({'id':'tbl-resize', 'caption':'Resize test', 'mode': mode, 'widths': [320,320,320]}) + ' -->\n\n'
        source = '# Resize test\n\nA paragraph.\n\n' + (meta if mode != 'plain' else '') + table + '\n\nAfter the table.\n'
        ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.setValue('+json.dumps(source)+');e.setCursor(0,0);return true})()')
        wait('!!app.workspace.activeLeaf.view.containerEl.querySelector("table.table-editor.nw-layout-table caption")')
        time.sleep(.2)
        report[mode] = ev('''(async()=>{
          const v=app.workspace.activeLeaf.view, root=v.containerEl;
          const t=root.querySelector('table.table-editor'), w=t.parentElement;
          w.scrollLeft=t.dataset.nwTableMode==='scroll'?100:0;
          const c=t.rows[1].cells[0], b=c.getBoundingClientRect(), x=b.right-3, y=b.y+22;
          c.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:73,button:0,clientX:x,clientY:y}));
          window.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,cancelable:true,pointerId:73,clientX:x+65,clientY:y}));
          const preview=root.querySelector('table.table-editor');
          function snapshot(){const table=root.querySelector('table.table-editor'), p=table?.parentElement, r=table?.getBoundingClientRect();return {same:table===preview,width:r?.width,x:r?.x,y:r?.y,columns:table?[...table.rows[0].cells].map(c=>c.getBoundingClientRect().width):[],scrollLeft:p?.scrollLeft,caption:!!p?.nextElementSibling?.matches('.nw-table-caption'),editorTop:v.editor.getScrollInfo().top};}
          const before=snapshot();
          window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:73}));
          const frames=[snapshot()];
          await new Promise(resolve=>{const start=performance.now();function frame(){frames.push(snapshot());if(performance.now()-start>220)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);});
          return {before,frames,source:v.editor.getValue()};
        })()''')
        print(mode + ': sampled ' + str(len(report[mode]['frames'])) + ' frames',flush=True)
        result=report[mode]; before=result['before']
        assert table in result['source'], 'Resizing must preserve the exact table Markdown'
        assert all(frame['caption'] for frame in result['frames']), 'Caption disappeared on release'
        for frame in result['frames']:
            assert max(abs(a-b) for a,b in zip(before['columns'],frame['columns'])) < 1, result
            assert abs(before['width']-frame['width']) < 1, result
            assert abs(before['y']-frame['y']) < 1, result
            assert abs(before['scrollLeft']-frame['scrollLeft']) < 1, result
        ev('(()=>{app.workspace.activeLeaf.view.editor.undo();return true})()')
        assert ev('JSON.stringify(app.workspace.activeLeaf.view.editor.getValue())')==source
    # Structural operations still rebuild native widgets. Their first painted
    # frame must already contain final geometry, caption and scroll position.
    meta = '<!-- notes-workbench:table -->\n<!-- notes-workbench:visual ' + json.dumps({'id':'tbl-actions', 'caption':'Action test', 'mode':'scroll', 'widths':[360,300,300]}) + ' -->\n\n'
    ev('(()=>{const e=app.workspace.activeLeaf.view.editor;e.setValue('+json.dumps('# Actions\n\n' + meta + table + '\n\nAfter.\n')+');e.setCursor(0,0);return true})()')
    wait('!!app.workspace.activeLeaf.view.containerEl.querySelector("#tbl-actions.nw-layout-table")')
    ev('(()=>{app.workspace.activeLeaf.view.containerEl.querySelector("#tbl-actions").parentElement.scrollLeft=100;return true})()')
    actions=['下方插入行','undo','向右合并','拆分单元格','右侧插入列','重置列宽与行高','铺满正文（默认）','按内容适配','横向滚动（宽列）']
    report['actions']={}
    for action in actions:
        result=ev('''(async()=>{
          const v=app.workspace.activeLeaf.view,root=v.containerEl;
          function snapshot(){const t=root.querySelector('table.table-editor'),w=t?.parentElement,r=t?.getBoundingClientRect();return {width:r?.width,x:r?.x,y:r?.y,columns:t?[...t.rows[0].cells].map(c=>c.getBoundingClientRect().width):[],rows:t?.rows.length,caption:!!w?.nextElementSibling?.matches('.nw-table-caption'),scrollLeft:w?.scrollLeft,mode:t?.dataset.nwTableMode};}
          const before=snapshot(),action=ACTION;
          if(action==='undo')v.editor.undo();
          else {const c=root.querySelector('table.table-editor').rows[1].cells[0],r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+15,clientY:r.y+15,button:2}));const item=[...document.querySelectorAll('.menu-item-title')].find(e=>e.textContent===action);if(!item)throw Error('Missing menu item '+action);item.closest('.menu-item').dispatchEvent(new MouseEvent('click',{bubbles:true}));}
          const frames=[];
          await new Promise(resolve=>{const start=performance.now();function frame(){frames.push(snapshot());if(performance.now()-start>220)resolve();else requestAnimationFrame(frame);}requestAnimationFrame(frame);});
          return {before,frames};
        })()'''.replace('ACTION',json.dumps(action)))
        report['actions'][action]=result
        final=result['frames'][-1]
        for frame in result['frames']:
            assert frame['caption'] and frame['mode']==final['mode'], (action,frame,final)
            assert len(frame['columns'])==len(final['columns']), (action,frame,final)
            assert max(abs(a-b) for a,b in zip(frame['columns'],final['columns'])) < 1, (action,frame,final)
            assert abs(frame['width']-final['width']) < 1 and abs(frame['y']-final['y']) < 1, (action,frame,final)
            assert frame['scrollLeft']==final['scrollLeft'], (action,frame,final)
        if action in ['下方插入行','undo','向右合并','拆分单元格','右侧插入列','重置列宽与行高']:
            assert final['scrollLeft']==result['before']['scrollLeft'], (action,result)
        print(action + ': stable through ' + str(len(result['frames'])) + ' frames',flush=True)
    (ROOT/'.workbench/test-results/table-resize-stability.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
finally:
    ev('(()=>{if(typeof window.__nwResizeThrottle==="boolean")require("electron").remote.getCurrentWindow().webContents.setBackgroundThrottling(window.__nwResizeThrottle);delete window.__nwResizeThrottle;return true})()')
    ev(f'(async()=>{{await app.workspace.activeLeaf.setViewState({{type:"markdown",state:{json.dumps(original)}}});const f=app.vault.getFileByPath({json.dumps(path)});if(f)await app.vault.delete(f,true);return true}})()')
