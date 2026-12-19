#!/usr/bin/env python3
"""Check enhanced native properties in the running vault using disposable notes."""
import importlib.util
import json
import pathlib
import time
import uuid

spec = importlib.util.spec_from_file_location('smoke', pathlib.Path(__file__).with_name('smoke-test.py'))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
evaluate = smoke.evaluate


def act(code):
    return evaluate('(()=>{' + code + ';return true})()')


def wait_for(code):
    for _ in range(40):
        result = evaluate(code)
        if result:
            return result
        time.sleep(.1)
    raise AssertionError('Timed out: ' + code)


def main():
    base = '00 Assets/04 Writing Workbench/Property-test-' + uuid.uuid4().hex[:10]
    a, b = base + '-a.md', base + '-b.md'
    original = '---\ntitle: Property fixture\npublish: "true"\ndraft: "true"\nchannel: invalid\ntags: [qa/selected]\nflag: true\ncustom: keep-me\n---\n\nBODY-MUST-STAY\n'
    files = {a: original, b: '---\npublish: false\nchannel: essay\ntags: [qa/alpha, qa/beta, qa/selected]\n---\n\n#qa/inline\n'}
    report = {}
    try:
        evaluate(f'''(async()=>{{
          const plugin=app.plugins.plugins['notes-workbench'];
          window.__nwPropertiesSmoke={{original:app.workspace.activeLeaf,sideLeaves:app.workspace.getLeavesOfType('file-properties').map(l=>l.id),enabled:plugin.settings.enhanceProperties,paths:{json.dumps([a,b])}}};
          plugin.propertyEnhancements.setEnabled(false);
          window.__nwPropertiesSmoke.originalRenders=Object.fromEntries(Object.entries(app.metadataTypeManager.registeredTypeWidgets).map(([k,v])=>[k,v.render]));
          plugin.propertyEnhancements.setEnabled(true);
          for(const [path,source] of Object.entries({json.dumps(files)}))await app.vault.create(path,source);
          const leaf=app.workspace.getLeaf('tab');window.__nwPropertiesSmoke.leaf=leaf;
          await leaf.openFile(app.vault.getAbstractFileByPath({json.dumps(a)}));
          await leaf.setViewState({{type:'markdown',state:{{file:{json.dumps(a)},mode:'source',source:false}},active:true}});
          await app.commands.executeCommandById('properties:open-local');
          window.__nwPropertiesSmoke.select=(scope,key,value)=>{{
            const root=scope==='inline'?leaf.view.containerEl:app.workspace.getLeavesOfType('file-properties').find(l=>l.view.file?.path===leaf.view.file?.path).view.containerEl;
            const select=root.querySelector('select[data-nw-property="'+key+'"]');
            if(!select)throw new Error('Missing control '+scope+'/'+key);
            select.focus();select.value=value;select.dispatchEvent(new Event('change',{{bubbles:true}}));select.blur();
          }};
          return true;
        }})()''')
        wait_for('JSON.stringify(document.querySelectorAll("select[data-nw-property=channel]").length>=2)')
        assert evaluate(f'(async()=>JSON.stringify((await app.vault.read(app.vault.getAbstractFileByPath({json.dumps(a)})))==={json.dumps(original)}))()')
        report['open_does_not_rewrite_legacy_values'] = True

        act('window.__nwPropertiesSmoke.select("inline","publish","false")')
        wait_for('JSON.stringify(app.workspace.getLeavesOfType("file-properties").some(l=>l.view.containerEl.querySelector("select[data-nw-property=publish]")?.value==="false"))')
        act('window.__nwPropertiesSmoke.select("sidebar","channel","tech")')
        wait_for('JSON.stringify(window.__nwPropertiesSmoke.leaf.view.containerEl.querySelector("select[data-nw-property=channel]")?.value==="tech")')
        fm = evaluate(f'JSON.stringify(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(a)})).frontmatter)')
        assert fm['publish'] is False and fm['channel'] == 'tech' and fm['draft'] == 'true' and fm['custom'] == 'keep-me'
        report['both_views_save_and_sync'] = True

        act('window.__nwPropertiesSmoke.leaf.view.containerEl.querySelector(".nw-property-tag-button").click()')
        wait_for('JSON.stringify(document.querySelectorAll(".suggestion-item").length>0)')
        options = evaluate('JSON.stringify([...document.querySelectorAll(".suggestion-item")].map(e=>e.textContent))')
        assert any('#qa/inline' in item for item in options)
        assert not any('#qa/selected' in item for item in options)
        evaluate('(()=>{const e=document.querySelector(".nw-property-tag-search");e.value="qa/alpha";e.dispatchEvent(new Event("input",{bubbles:true}));return true})()')
        wait_for('JSON.stringify([...document.querySelectorAll(".suggestion-item")].some(e=>e.textContent.includes("#qa/alpha")))')
        act('document.querySelector(".suggestion-item").click()')
        wait_for(f'JSON.stringify(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(a)})).frontmatter.tags.includes("qa/alpha"))')
        report['tag_history_search_and_selection'] = True

        act('window.__nwPropertiesSmoke.leaf.view.containerEl.querySelector(".nw-property-tag-button").click()')
        wait_for('JSON.stringify(!!document.querySelector(".nw-property-tag-search"))')
        evaluate(f'''(async()=>{{await app.fileManager.processFrontMatter(app.vault.getAbstractFileByPath({json.dumps(a)}),fm=>{{fm.tags=['qa/external']}});return true}})()''')
        wait_for('JSON.stringify(!document.querySelector(".nw-property-tag-search"))')
        assert evaluate(f'JSON.stringify(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(a)})).frontmatter.tags)') == ['qa/external']
        report['concurrent_tag_update_closes_stale_picker'] = True

        evaluate(f'''(async()=>{{await window.__nwPropertiesSmoke.leaf.openFile(app.vault.getAbstractFileByPath({json.dumps(b)}));return true}})()''')
        wait_for('JSON.stringify(window.__nwPropertiesSmoke.leaf.view.containerEl.querySelector("select[data-nw-property=channel]")?.value==="essay")')
        act('window.__nwPropertiesSmoke.select("inline","channel","hidden")')
        wait_for(f'JSON.stringify(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(b)})).frontmatter.channel==="hidden")')
        assert evaluate(f'JSON.stringify(app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(a)})).frontmatter.channel)') == 'tech'
        report['switching_files_preserves_correct_save_target'] = True

        act('app.plugins.plugins["notes-workbench"].propertyEnhancements.setEnabled(false)')
        assert evaluate('JSON.stringify(Object.entries(window.__nwPropertiesSmoke.originalRenders).every(([k,v])=>app.metadataTypeManager.registeredTypeWidgets[k].render===v))')
        assert evaluate('JSON.stringify(document.querySelectorAll(".nw-property-select,.nw-property-tag-button").length===0)')
        act('app.plugins.plugins["notes-workbench"].propertyEnhancements.setEnabled(true)')
        wait_for('JSON.stringify(window.__nwPropertiesSmoke.leaf.view.containerEl.querySelectorAll("select[data-nw-property=channel]").length===1)')
        report['disable_restores_native_and_reenable_does_not_duplicate'] = True

        source = evaluate(f'(async()=>JSON.stringify(await app.vault.read(app.vault.getAbstractFileByPath({json.dumps(a)}))))()')
        assert '\n\nBODY-MUST-STAY\n' in source
        report['body_preserved'] = True
        print(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        evaluate('''(async()=>{
          const state=window.__nwPropertiesSmoke;if(!state)return true;
          app.plugins.plugins['notes-workbench'].propertyEnhancements.setEnabled(state.enabled);
          for(const leaf of app.workspace.getLeavesOfType('file-properties'))if(!state.sideLeaves.includes(leaf.id))leaf.detach();
          state.leaf?.detach();
          if(state.original)await app.workspace.revealLeaf(state.original);
          for(const path of state.paths){const file=app.vault.getAbstractFileByPath(path);if(file)await app.vault.delete(file,true)}
          delete window.__nwPropertiesSmoke;return true;
        })()''')


if __name__ == '__main__':
    main()
