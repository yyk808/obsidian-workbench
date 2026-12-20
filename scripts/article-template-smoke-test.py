#!/usr/bin/env python3
"""Exercise both real Obsidian creation commands using disposable notes only."""
import importlib.util
import json
import pathlib
import time
import uuid

spec = importlib.util.spec_from_file_location('smoke', pathlib.Path(__file__).with_name('smoke-test.py'))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
ev = smoke.evaluate
identifier = uuid.uuid4().hex[:10]
folder = f'10 Source/Template-smoke-{identifier}'
draft_title = f'Template-smoke-{identifier}'
draft = f'10 Source/00 Drafts/{draft_title}.md'
outside = f'00 Assets/Template-smoke-{identifier}.md'
report = {}


def wait(code):
    end = time.monotonic() + 20
    while time.monotonic() < end:
        result = ev(code)
        if result:
            return result
        time.sleep(.2)
    raise AssertionError('Timed out: ' + code)


try:
    ev('''(async()=>{
      const folder=''' + json.dumps(folder) + ''';
      const t=window.__templateSmoke={original:app.workspace.activeLeaf,folder,paths:[],leaves:new Set(app.workspace.getLeavesOfType('markdown'))};
      await app.vault.createFolder(folder);
      t.anchor=await app.vault.create(folder+'/Anchor.md','KEEP EXISTING CONTENT');
      t.leaf=app.workspace.getLeaf('tab');await t.leaf.openFile(t.anchor);app.workspace.setActiveLeaf(t.leaf,{focus:true});
      t.created=app.vault.on('create',file=>{if(file.path.startsWith(folder+'/'))t.paths.push(file.path)});
      return app.commands.executeCommandById('file-explorer:new-file');
    })()''')
    native = wait('''(async()=>{const t=window.__templateSmoke;for(const path of t.paths){const file=app.vault.getFileByPath(path);if(file&&(await app.vault.read(file)).includes('draft: true'))return path}return false})()''')
    report['native_new_note'] = ev('''(async()=>{const file=app.vault.getFileByPath(''' + json.dumps(native) + ''');const text=await app.vault.read(file);return text.includes('title: '+JSON.stringify(file.basename))&&!text.includes('{{')&&text.split('publish: false').length===2})()''')
    assert report['native_new_note'], report
    report['protection_off_by_default'] = ev('''(async()=>{const file=app.vault.getFileByPath(''' + json.dumps(native) + ''');const text=await app.vault.read(file);return text.split('protect: []').length===2})()''')
    assert report['protection_off_by_default'], report

    ev('app.commands.executeCommandById("notes-workbench:new-draft")')
    ev('''(()=>{const modal=[...document.querySelectorAll('.modal')].find(m=>m.querySelector('.modal-title')?.textContent==='新建文稿');window.__templateSmoke.modal=modal;const input=modal.querySelector('input');input.value=''' + json.dumps(draft_title) + ''';input.dispatchEvent(new Event('input',{bubbles:true}));[...modal.querySelectorAll('button')].find(b=>b.textContent==='开始写作').click();return true})()''')
    wait('!!app.vault.getFileByPath(' + json.dumps(draft) + ')')
    wait('!window.__templateSmoke.modal.isConnected')
    report['new_draft_uses_same_template'] = ev('''(async()=>{const a=await app.vault.read(app.vault.getFileByPath(''' + json.dumps(native) + '''));const b=await app.vault.read(app.vault.getFileByPath(''' + json.dumps(draft) + '''));return a.replace(/^title:.*$/m,'title: X')===b.replace(/^title:.*$/m,'title: X')})()''')
    assert report['new_draft_uses_same_template'], report

    ev('''(async()=>{await app.vault.create(''' + json.dumps(outside) + ''','');await app.vault.create(''' + json.dumps(folder + '/Imported.md') + ''','IMPORTED CONTENT');return true})()''')
    # Also ensure a pre-existing empty note moved into Source isn't backfilled on reload.
    ev('''(async()=>{const file=await app.vault.create(''' + json.dumps(outside + '.old.md') + ''','');await app.vault.rename(file,''' + json.dumps(folder + '/Existing-empty.md') + ''');return true})()''')
    import subprocess
    subprocess.run(['obsidian', 'vault=Notes', 'plugin:reload', 'id=notes-workbench'], check=True, capture_output=True, text=True)
    report['existing_imported_and_other_folders_unchanged'] = ev('''(async()=>{return (await app.vault.read(app.vault.getFileByPath(''' + json.dumps(outside) + ''')))===''&&(await app.vault.read(app.vault.getFileByPath(''' + json.dumps(folder + '/Imported.md') + ''')))==='IMPORTED CONTENT'&&(await app.vault.read(app.vault.getFileByPath(''' + json.dumps(folder + '/Existing-empty.md') + ''')))===''&&(await app.vault.read(window.__templateSmoke.anchor))==='KEEP EXISTING CONTENT'})()''')
    assert report['existing_imported_and_other_folders_unchanged'], report
    print(json.dumps(report, ensure_ascii=False, indent=2))
finally:
    ev('''(async()=>{const t=window.__templateSmoke;if(t){if(t.created)app.vault.offref(t.created);t.modal?.querySelector('.modal-close-button, .modal-header-button:has(.lucide-x)')?.click();for(const leaf of app.workspace.getLeavesOfType('markdown')){const path=leaf.view.file?.path;if(path?.startsWith(t.folder+'/')||path===''' + json.dumps(draft) + ''')leaf.detach()}if(t.original)app.workspace.setActiveLeaf(t.original,{focus:true});delete window.__templateSmoke}for(const path of ''' + json.dumps([folder, draft, outside, outside + '.old.md']) + '''){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file,true)}return true})()''')
