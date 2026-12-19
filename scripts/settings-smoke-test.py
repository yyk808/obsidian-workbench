"""Check owned settings pages in Obsidian without changing preferences or calling services."""
import importlib.util
import json
import pathlib

root = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('smoke', root / 'scripts/smoke-test.py')
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
evaluate = smoke.evaluate
ids = [module['id'] for module in json.loads((root / 'suite.json').read_text())['modules']] + ['notes-workbench']
report = {'pages': [], 'subpages': []}
setup = '''(()=>{
const w=require('electron').remote.getCurrentWindow();
window.__nwSettingsCheckThrottle=w.webContents.getBackgroundThrottling();
w.webContents.setBackgroundThrottling(false);
app.setting.open();
window.__nwSettingsCheckRoot=()=>{
 const tab=app.setting.activeTab;
 return tab.containerEl.ownerDocument.querySelector('.vertical-tab-content-container > .setting-page')||tab.containerEl;
};
return true;
})()'''
snapshot = '''(()=>{
const root=window.__nwSettingsCheckRoot();
const header=root.querySelector('.nw-suite-settings-header h2');
const row=[...root.querySelectorAll('.setting-item:not(.setting-item-heading):not(.claudian-settings):not(.editing-toolbar-settings-root)')]
 .find(el=>el.offsetWidth>0 && el.querySelector('.setting-item-name')?.textContent?.trim()
   && !el.closest('.image-converter-global-preset-container, .settings-section-header'));
const rowStyle=row && getComputedStyle(row);
return JSON.stringify({
 styled:root.classList.contains('nw-suite-settings'),
 headers:root.querySelectorAll('.nw-suite-settings-header').length,
 overflow:root.scrollWidth>root.clientWidth+2,
 title:root.querySelector('.nw-suite-settings-header h2')?.textContent,
 visual:{
   titleSize:header && getComputedStyle(header).fontSize,
   rowName:row?.querySelector('.setting-item-name')?.textContent?.trim(),
   rowBackground:rowStyle?.backgroundColor,
   rowRadius:rowStyle?.borderRadius,
   rowDivider:rowStyle?.borderBottomWidth,
   rowPadding:rowStyle?.paddingTop,
 },
});
})()'''
evaluate(setup)
try:
    for plugin_id in ids:
        evaluate(f"(()=>{{app.setting.openTabById({json.dumps(plugin_id)});return true}})()")
        evaluate('(async()=>{await new Promise(r=>setTimeout(r,100));return true})()')
        result = evaluate(snapshot)
        result['id'] = plugin_id
        assert result['styled'] and result['headers'] == 1 and not result['overflow'], result
        visual = result['visual']
        assert visual['titleSize'] == '22px', result
        if plugin_id != 'notes-style':  # Its setting rows are inside collapsed theme groups.
            assert (visual['rowBackground'] == 'rgba(0, 0, 0, 0)'
                    and visual['rowRadius'] == '0px'
                    and visual['rowDivider'] == '1px'
                    and visual['rowPadding'] == '14px'), result
        report['pages'].append(result)
    for plugin_id in ['notes-toolbar']:
        evaluate(f"(()=>{{app.setting.openTabById({json.dumps(plugin_id)});return true}})()")
        names = evaluate("JSON.stringify([...window.__nwSettingsCheckRoot().querySelectorAll('.setting-item.mod-navigable')].map(x=>x.querySelector('.setting-item-name')?.textContent?.trim()).filter(Boolean))")
        for name in names:
            result = evaluate(f'''(async()=>{{
app.setting.openTabById({json.dumps(plugin_id)});
const root=window.__nwSettingsCheckRoot();
[...root.querySelectorAll('.setting-item.mod-navigable')].find(x=>x.querySelector('.setting-item-name')?.textContent?.trim()==={json.dumps(name)}).click();
await new Promise(r=>setTimeout(r,100));
const page=window.__nwSettingsCheckRoot();
return JSON.stringify({{id:{json.dumps(plugin_id)},name:{json.dumps(name)},styled:page.classList.contains('nw-suite-settings'),overflow:page.scrollWidth>page.clientWidth+2}});
}})()''')
            assert result['styled'] and not result['overflow'], result
            report['subpages'].append(result)
    # The core's gentle-input switches and image behaviors must survive page navigation.
    report['preferences'] = evaluate('''(()=>{
const input=app.plugins.plugins['notes-input'].settings,images=app.plugins.plugins['notes-images'].settings,sync=app.plugins.plugins['notes-sync'].settings;
return JSON.stringify({gentleInput:['AutoFormat','AutoCapital','PuncRectify','FW2HWEnhance','PunctuationSpace'].every(k=>input[k]===false),pairs:input.IntrinsicSymbolPairs,tab:input.Tabout,alignment:images.isImageAlignmentEnabled,resize:images.isDragResizeEnabled,manualSync:[sync.autoRunEveryMilliseconds,sync.initRunAfterMilliseconds,sync.syncOnSaveAfterMilliseconds].every(x=>x===-1)});
})()''')
    assert all(report['preferences'].values()), report['preferences']
finally:
    evaluate('''(()=>{
app.setting.close();
const w=require('electron').remote.getCurrentWindow();
w.webContents.setBackgroundThrottling(window.__nwSettingsCheckThrottle??true);
delete window.__nwSettingsCheckRoot;delete window.__nwSettingsCheckThrottle;
return true;
})()''')
(root / 'test-results').mkdir(exist_ok=True)
(root / 'test-results/settings-smoke.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'pages':len(report['pages']),'subpages':len(report['subpages']),'preferences':report['preferences']}, ensure_ascii=False, indent=2))
