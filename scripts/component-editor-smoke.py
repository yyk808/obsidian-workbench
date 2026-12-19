#!/usr/bin/env python3
"""Check inline source editing, layout, and the sandbox message bridge in Obsidian."""
import importlib.util
import json
import pathlib
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('smoke', ROOT / '.workbench/scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
ev = smoke.evaluate
note = '10 Source/Workbench-component-' + uuid.uuid4().hex[:10] + '.md'
page = (ROOT / '00 Assets/03 Templates/交互·原生页面.md').read_text().replace('wave-demo', 'nw-component-smoke')
raw = (ROOT / '00 Assets/03 Templates/交互·参数滑杆.md').read_text()
content = '# Component check\n\nBefore\n\n```nw-viz\n<h3>Static label</h3>\n<p>Component text</p>\n```\n\nBetween\n\n' + page + '\n\n' + raw + '\n\nAfter\n'
try:
    ev(f'''(async()=>{{
      const wc=require('electron').remote.getCurrentWebContents();
      const s=window.__nwComponentSmoke={{previous:app.workspace.getMostRecentLeaf(),background:wc.getBackgroundThrottling()}};
      wc.setBackgroundThrottling(false);
      require('electron').remote.getCurrentWindow().focus();wc.focus();
      const file=await app.vault.create({json.dumps(note)},{json.dumps(content)});
      s.leaf=app.workspace.getLeaf('tab'); await s.leaf.openFile(file);
      await s.leaf.view.setState({{...s.leaf.view.getState(),mode:'source',source:false}},{{}});
      app.workspace.setActiveLeaf(s.leaf,{{focus:true}}); s.leaf.view.editor.setCursor(0,0);
      return true;
    }})()''')
    result = ev(r'''(async()=>{
      const s=window.__nwComponentSmoke, editor=s.leaf.view.editor, cm=editor.cm;
      const wc=require('electron').remote.getCurrentWebContents();
      const wait=ms=>new Promise(r=>setTimeout(r,ms));
      const check=(value,message)=>{if(!value)throw Error(message)};
      const until=async(fn)=>{for(let i=0;i<80;i++){if(fn())return;await wait(50)}throw Error('Timed out: '+fn)};
      const click=async(el,count=1)=>{
        const r=el.getBoundingClientRect(),x=Math.round(r.x+Math.min(20,r.width/2)),y=Math.round(r.y+Math.min(8,r.height/2));
        wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:count});
        wc.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:count});await wait(80);
      };
      const box=el=>({height:el.getBoundingClientRect().height,top:el.getBoundingClientRect().top,scroll:cm.scrollDOM.scrollTop});
      let stage='static';
      const same=(a,b)=>check(Object.keys(a).every(k=>Math.abs(a[k]-b[k])<1),stage+': '+JSON.stringify({before:a,after:b}));
      const menu=async(target,title)=>{
        const r=target.getBoundingClientRect();
        target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.x+20,clientY:r.y+10}));
        await choose(title);
      };
      const choose=async title=>{
        await until(()=>[...document.querySelectorAll('.menu-item-title')].some(e=>e.textContent===title));
        await click([...document.querySelectorAll('.menu-item-title')].find(e=>e.textContent===title));
      };
      await until(()=>cm.dom.querySelector('.nw-component-preview .nw-viz'));
      let root=cm.dom.querySelector('.nw-viz');root.scrollIntoView({block:'center'});await wait(100);
      await click(root.querySelector('p'));await click(root.querySelector('p'),2);
      check(root.isConnected && root.classList.contains('nw-widget-selected'),'Click expanded native source');
      check(editor.getSelection().startsWith('```nw-viz'),'Whole component not selected');
      const before=box(root.closest('.nw-component-editor,.cm-embed-block'));
      await menu(root,'编辑组件源码');
      let input=cm.dom.querySelector('.nw-component-editor.is-source .nw-component-source');check(!!input,'Source editor missing');same(before,box(input.parentElement));
      const at=input.value.indexOf('Static label');input.setSelectionRange(at,at+12);await wc.insertText('Edited label');await wait(100);
      check(input===cm.dom.querySelector('.nw-component-editor.is-source .nw-component-source') && editor.getValue().includes('<h3>Edited label</h3>'),'Edit lost source editor or did not reach note');
      same(before,box(input.parentElement));
      // Real undo in the focused source field must restore the note too.
      wc.sendInputEvent({type:'keyDown',keyCode:'Z',modifiers:['meta']});wc.sendInputEvent({type:'keyUp',keyCode:'Z',modifiers:['meta']});await wait(100);
      check(input.value.includes('Static label') && editor.getValue().includes('<h3>Static label</h3>'),'Source undo did not reach note');
      await menu(input,'切换到组件预览');await wait(100);
      same(before,box(input.parentElement));
      check(cm.dom.querySelector('.nw-component-preview h3')?.textContent==='Static label','Preview was not refreshed');

      // Native page: context menu crosses the sandbox through the validated frame channel.
      root=cm.dom.querySelector('.nw-page');root.scrollIntoView({block:'center'});await wait(100);
      await until(()=>root.dataset.nwPageStatus==='ready');
      let frame;
      const findFrame=async()=>{
        for(const candidate of wc.mainFrame.framesInSubtree.filter(f=>f.url==='about:srcdoc')){
          if(await candidate.executeJavaScript('!!document.getElementById("nw-component-smoke")'))return candidate;
        }
        throw Error('Fixture frame missing');
      };
      frame=await findFrame();
      const nativeBefore=box(root.closest('.nw-component-editor,.cm-embed-block'));
      stage='native click';
      // Frame bridge check; verify physical iframe pointer input separately in the native UI.
      await frame.executeJavaScript('document.querySelector("h3").click()');await wait(100);
      check(root.isConnected,'Native page click expanded source');
      same(nativeBefore,box(root.closest('.nw-component-editor,.cm-embed-block')));
      await frame.executeJavaScript('document.querySelector("h3").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:20,clientY:20}))');
      stage='native source';
      await choose('编辑组件源码');input=cm.dom.querySelector('.nw-component-editor.is-source .nw-component-source');same(nativeBefore,box(input.parentElement));
      check(input.scrollHeight>input.clientHeight && getComputedStyle(input).overflowY==='auto','Source is not internally scrollable');
      input.scrollTop=150;await wait(50);same(nativeBefore,box(input.parentElement));
      // An edit before the block must move its source range, without capturing surrounding prose.
      editor.replaceRange('Prefix\n\n',{line:0,ch:0});await wait(100);
      check(input.value.startsWith('```nw-page') && !input.value.includes('Prefix'),'Source range did not map through surrounding edits');
      const shifted=box(input.parentElement);
      stage='native preview';
      await menu(input,'切换到组件预览');await until(()=>cm.dom.querySelector('.nw-component-preview .nw-page')?.dataset.nwPageStatus==='ready');await wait(100);
      same(shifted,box(input.parentElement));
      frame=await findFrame();
      root=cm.dom.querySelector('.nw-component-preview .nw-page');
      const control=await frame.executeJavaScript('(()=>{const input=document.querySelector("input"),path=document.querySelector("path"),before=path.getAttribute("d");input.value="4.1";input.dispatchEvent(new Event("input",{bubbles:true}));return {output:document.querySelector("output").value,changed:before!==path.getAttribute("d")}})()');
      check(control.output==='4.1' && control.changed,'Slider stopped updating the graph');
      // Unchanged toggles reuse the preview and keep its interactive state.
      await frame.executeJavaScript('document.querySelector("h3").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,cancelable:true,clientX:20,clientY:20}))');
      await choose('编辑组件源码');input=cm.dom.querySelector('.nw-component-editor.is-source .nw-component-source');const reopened=box(input.parentElement);
      stage='native reopened';
      await menu(input,'切换到组件预览');await wait(150);same(reopened,box(input.parentElement));
      frame=await findFrame();check(await frame.executeJavaScript('document.querySelector("output").value')==='4.1','Unchanged toggle reset page state');

      // Existing raw HTML widgets use the same bounded source editor.
      root=cm.dom.querySelector('[data-nw-widget="range"]');root.scrollIntoView({block:'center'});await wait(100);
      stage='raw source';
      const rawBefore=box(root.closest('.nw-component-editor,.cm-html-embed'));await menu(root,'编辑组件源码');input=cm.dom.querySelector('.nw-component-editor.is-source .nw-component-source');same(rawBefore,box(input.parentElement));
      check(input.value.startsWith('<div class="nw-widget"'),'Wrong raw HTML source range');
      stage='raw preview';
      await menu(input,'切换到组件预览');await wait(100);same(rawBefore,box(input.parentElement));
      return {clickAndDoubleClick:true,sourceEditingAndUndo:true,heightAndScrollStable:true,iframeContextMenu:true,sourceRangeMapping:true,slider:true,previewStatePreserved:true,rawHtml:true};
    })()''')
    print(json.dumps(result, ensure_ascii=False, indent=2))
finally:
    ev(f'''(async()=>{{
      const s=window.__nwComponentSmoke;
      if(s){{await s.leaf?.view.save?.();s.leaf?.view.requestSave?.cancel?.();s.leaf?.detach();if(s.previous)app.workspace.setActiveLeaf(s.previous,{{focus:true}});}}
      delete window.__nwComponentSmoke;
      const file=app.vault.getAbstractFileByPath({json.dumps(note)});if(file)await app.vault.delete(file,true);
      if(s)require('electron').remote.getCurrentWebContents().setBackgroundThrottling(s.background);
      return true;
    }})()''')
