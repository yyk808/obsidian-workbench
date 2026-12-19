#!/usr/bin/env python3
"""Integration checks in the running vault; only creates/deletes its own unique fixtures.

Run from the vault root after npm run install:vault and plugin reload.
All site output is local. This script never stages, commits, pushes or deploys.
"""
import json
import pathlib
import subprocess
import time
import shutil
import hashlib
import uuid

ROOT = pathlib.Path(__file__).resolve().parents[2]


def evaluate(code, timeout=60):
    result = subprocess.run(['obsidian', 'vault=Notes', 'eval', 'code=' + code], cwd=ROOT,
                            text=True, capture_output=True, timeout=timeout, check=True)
    output = result.stdout.strip()
    if output.startswith('Error:'):
        raise RuntimeError(output)
    # Desktop CLI may interleave unrelated app log messages before the result.
    marker = output.find('=> ')
    if marker < 0:
        raise RuntimeError(output or result.stderr)
    output = output[marker:]
    try:
        return json.loads(output[3:])
    except json.JSONDecodeError:
        # Obsidian prints string return values without JSON quoting.
        return output[3:]


def main():
    identifier = uuid.uuid4().hex[:10]
    directory = f'10 Source/Workbench-test-{identifier}'
    result_folder = f'30 Release/Workbench-test-{identifier}'
    files = {
        'public.md': '---\ntitle: Public fixture\npublish: true\ndraft: false\nslug: smoke-public\n---\n# Public\n\n[[private|A private link]]\n\n[[other#Heading|Other heading]]\n\nPUBLIC-CONTENT\n',
        'other.md': '---\npublish: true\ndraft: false\nslug: smoke-other\n---\n# Heading\n\nOTHER-CONTENT\n',
        'private.md': '---\npublish: false\n---\nPRIVATE-CONTENT-MUST-NOT-EXPORT\n',
        'draft.md': '---\npublish: true\ndraft: true\n---\nDRAFT-CONTENT-MUST-NOT-EXPORT\n'
    }
    created = []
    report = {}
    try:
        evaluate(f'(async()=>{{await app.vault.createFolder({json.dumps(directory)});return true}})()')
        for name, contents in files.items():
            path = f'{directory}/{name}'
            evaluate(f'(async()=>{{await app.vault.create({json.dumps(path)}, {json.dumps(contents)});return true}})()')
            created.append(path)
        # Wait for the real metadata cache, rather than assuming filesystem writes are indexed.
        for _ in range(30):
            ready = evaluate(f'JSON.stringify({json.dumps(created)}.every(path=>app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(path))?.frontmatter))')
            if ready:
                break
            time.sleep(.2)
        else:
            raise RuntimeError('Fixture metadata was not indexed')
        setup = f'''(()=>{{
          const p=app.plugins.plugins["notes-workbench"];
          window.__nwSmokePublisher=p.publisher;
          window.__nwSmokePublisher.settings={{...p.settings,siteFolder:{json.dumps(result_folder)}}};
          window.__nwSmokePublisher.hiddenFolder={json.dumps(result_folder + "-hidden")};
          const original=window.__nwSmokePublisher.publishedFiles.bind(window.__nwSmokePublisher);
          window.__nwSmokePublisher.publishedFiles=()=>original().filter(f=>f.path.startsWith({json.dumps(directory + '/')}));
          return true;
        }})()'''
        evaluate(setup)
        report['site'] = evaluate('(async()=>await window.__nwSmokePublisher.build())()')
        output = ROOT / result_folder
        assert report['site']['count'] == 2
        contents = '\n'.join(p.read_text() for p in output.glob('*.html'))
        assert 'is-focused' not in contents and 'obsidian-app' not in contents
        assert 'PUBLIC-CONTENT' in contents and 'OTHER-CONTENT' in contents
        assert 'PRIVATE-CONTENT-MUST-NOT-EXPORT' not in contents
        assert 'DRAFT-CONTENT-MUST-NOT-EXPORT' not in contents
        assert 'smoke-other.html#Heading' in contents
        assert 'href="private' not in contents
        report['publication_filter'] = 'passed'
        warm = evaluate('(async()=>await window.__nwSmokePublisher.build())()')
        assert warm['rendered'] == 0 and warm['reused'] == 2, warm
        assert contents == '\n'.join(p.read_text() for p in output.glob('*.html'))
        assert len(list(output.parent.glob(output.name + '.previous-*'))) == 1
        report['warm'] = warm
        # A cached referring article must still get the new URL, then lose it on withdrawal.
        other = json.dumps(directory + '/other.md')
        updated = files['other.md'].replace('smoke-other', 'renamed-other').replace('OTHER-CONTENT', 'EDITED')
        for draft in [False, True]:
            source = updated.replace('draft: false', 'draft: true') if draft else updated
            evaluate(f'(async()=>{{await app.vault.modify(app.vault.getAbstractFileByPath({other}),{json.dumps(source)});return true}})()')
            for _ in range(30):
                meta = evaluate(f'app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({other}))?.frontmatter')
                if meta and meta.get('slug') == 'renamed-other' and meta.get('draft') == draft:
                    break
                time.sleep(.2)
            else:
                raise RuntimeError('Updated fixture metadata was not indexed')
            changed = evaluate('(async()=>await window.__nwSmokePublisher.build())()')
            assert changed['reused'] == 1 and changed['rendered'] == int(not draft), changed
            assert not (output / 'smoke-other.html').exists()
            public = (output / 'smoke-public.html').read_text()
            assert 'smoke-other.html' not in public
            if draft:
                assert 'renamed-other.html' not in public and not (output / 'renamed-other.json').exists()
            else:
                assert 'renamed-other.html#Heading' in public and 'EDITED' in (output / 'renamed-other.json').read_text()
            report['withdraw_link' if draft else 'edit_one'] = changed
        contents = '\n'.join(p.read_text() for p in output.glob('*.html'))
        # An unpublished transclusion must fail before any previous successful build changes.
        path = f'{directory}/public.md'
        evaluate(f'(async()=>{{const f=app.vault.getAbstractFileByPath({json.dumps(path)});await app.vault.modify(f,(await app.vault.read(f))+"\\n![[private]]\\n");return true}})()')
        for _ in range(30):
            if evaluate(f'JSON.stringify((app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(path)}))?.embeds?.length??0)>0)'):
                break
            time.sleep(.2)
        error = evaluate('(async()=>{try{await window.__nwSmokePublisher.build();return null}catch(e){return String(e)}})()')
        assert error and '未授权发布' in error, error
        assert contents == '\n'.join(p.read_text() for p in output.glob('*.html'))
        report['private_embed_and_atomic_failure'] = 'passed'
        # Empty builds remove previously public articles, allowing withdrawal of the final post.
        evaluate('(()=>{window.__nwSmokePublisher.publishedFiles=()=>[];return true})()')
        empty = evaluate('(async()=>await window.__nwSmokePublisher.build())()')
        assert empty['count'] == 0 and not (output / 'smoke-public.html').exists()
        report['withdraw_all_posts'] = 'passed'
        snapshot = evaluate('(async()=>{const s=await app.plugins.plugins["notes-workbench"].renderFile("00 Assets/04 Writing Workbench/验收样张.md");return {warnings:s.warnings,complete:s.html.includes("WORKBENCH-END-2026"),math:s.html.includes("mjx-container"),localImages:s.html.includes("data:image/svg+xml;base64,"),printRule:s.html.includes("display: block !important")}})()')
        assert snapshot['warnings'] == [] and all(snapshot[k] for k in ['complete', 'math', 'localImages', 'printRule']), snapshot
        report['full_document'] = snapshot
        (ROOT / '.workbench/test-results').mkdir(exist_ok=True)
        (ROOT / '.workbench/test-results/integration.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print(json.dumps(report, ensure_ascii=False, indent=2))
    finally:
        # Remove only the exact unique fixture directory created by this run.
        evaluate(f'(async()=>{{const f=app.vault.getAbstractFileByPath({json.dumps(directory)});if(f)await app.vault.delete(f,true);delete window.__nwSmokePublisher;return true}})()')
        for target in [ROOT / result_folder, ROOT / (result_folder + '-hidden'), *(ROOT / '30 Release').glob(pathlib.Path(result_folder).name + '.previous-*')]:
            if target.exists(): shutil.rmtree(target)
        (ROOT / '.workbench/.cache' / ('publication-' + hashlib.sha256(result_folder.encode()).hexdigest() + '.json')).unlink(missing_ok=True)

if __name__ == '__main__':
    main()
