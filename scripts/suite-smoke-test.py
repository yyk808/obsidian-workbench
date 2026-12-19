"""Validate the installed suite in Obsidian without contacting AI or writing remote storage."""
import importlib.util,json,pathlib
root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('smoke',root/'scripts/smoke-test.py');mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
eval=mod.evaluate
modules=json.loads((root/'suite.json').read_text())['modules'];ids=[m['id'] for m in modules]+['notes-workbench']
report={}
report['modules']=eval(f'''(()=>{{const expected={json.dumps(ids)};return JSON.stringify({{enabled:[...app.plugins.enabledPlugins].sort(),loaded:expected.every(id=>!!app.plugins.plugins[id]),oldCommands:Object.keys(app.commands.commands).filter(id=>{json.dumps([m['legacyId']+':' for m in modules if m['legacyId'] != m['id']])}.some(p=>id.startsWith(p)))}})}})()''')
assert report['modules']['enabled']==sorted(ids) and report['modules']['loaded'] and not report['modules']['oldCommands']
report['settings']=eval('''(()=>{const results=[];for(const tab of app.setting.pluginTabs){if(!tab.id.startsWith('notes-'))continue;tab.display();results.push({id:tab.id,ready:tab.id==='notes-workbench'||!!tab.containerEl.querySelector('.nw-suite-settings-header')});}app.setting.close();return JSON.stringify(results)})()''')
assert all(x['ready'] for x in report['settings'])
report['preferences']=eval('''(()=>{const input=app.plugins.plugins['notes-input'].settings,image=app.plugins.plugins['notes-images'].settings,sync=app.plugins.plugins['notes-sync'].settings;return JSON.stringify({gentleInput:['AutoFormat','AutoCapital','PuncRectify','FW2HWEnhance','PunctuationSpace'].every(k=>input[k]===false),pairs:input.IntrinsicSymbolPairs,tabout:input.Tabout,alignment:image.isImageAlignmentEnabled,resize:image.isDragResizeEnabled,s3:sync.serviceType==='s3',manualSync:[sync.autoRunEveryMilliseconds,sync.initRunAfterMilliseconds,sync.syncOnSaveAfterMilliseconds].every(v=>v===-1)})})()''')
assert all(report['preferences'].values()),report['preferences']
report['template']=eval('''(()=>{const p=app.internalPlugins.plugins.templates;const source=app.vault.getAbstractFileByPath('00 Assets/03 Templates/Article.md');return JSON.stringify({enabled:p.enabled,folder:p.instance.options.folder,source:!!source})})()''')
assert report['template']=={'enabled':True,'folder':'00 Assets/03 Templates','source':True},report['template']
report['search']=eval('''(async()=>{const r=await app.plugins.plugins['notes-search'].api.search('表格体验');return JSON.stringify({results:r.length,foundSample:r.some(x=>x.path?.includes('表格体验样张'))})})()''')
assert report['search']['foundSample'],report['search']
report['toolbar']=eval('''(()=>{const p=app.plugins.plugins['notes-toolbar'];const ids=[];function walk(v){if(Array.isArray(v)){v.forEach(walk)}else if(v&&typeof v==='object'){if(typeof v.id==='string')ids.push(v.id);Object.values(v).forEach(walk)}}walk(p.settings);return JSON.stringify({table:ids.includes('notes-workbench:insert-table'),stale:ids.filter(x=>x.startsWith('editing-toolbar:')),underline:!!app.commands.commands['notes-toolbar:underline']})})()''')
assert report['toolbar']['table'] and not report['toolbar']['stale'] and report['toolbar']['underline']
eval('(async()=>{await app.hotkeyManager.load();return true})()')
report['assistant']=eval('''(async()=>{await app.commands.executeCommandById('notes-assistant:open-view');await new Promise(r=>setTimeout(r,1000));return JSON.stringify({view:app.workspace.getLeavesOfType('claudian-view').length,loaded:!!app.plugins.plugins['notes-assistant']})})()''')
assert report['assistant']['loaded'] and report['assistant']['view']>0,report['assistant']
(root/'test-results').mkdir(exist_ok=True)
(root/'test-results/suite-smoke.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(report,ensure_ascii=False,indent=2))
