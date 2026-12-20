"""Exercise native pointer gestures on a disposable Obsidian note. No publication."""
import importlib.util
import json
import pathlib
import subprocess
import time
import uuid

spec = importlib.util.spec_from_file_location("smoke", pathlib.Path(__file__).with_name("smoke-test.py"))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)
ev = smoke.evaluate
folder = "10 Source/Banner-smoke-" + uuid.uuid4().hex[:10]


def check(expr):
    return ev('''(async()=>{const t=window.__bannerTest,p=app.plugins.plugins['notes-banners'],
    view=t.leaf.view, root=view.containerEl.querySelector(view.getMode()==='preview'?'.markdown-reading-view':'.markdown-source-view'), q=s=>root?.querySelector(s),
    img=q('.banner-image'), meta=app.metadataCache.getFileCache(t.file)?.frontmatter;
    return (''' + expr + ''') ?? false})()''')


def wait(expr):
    for _ in range(50):
        value = check(expr)
        if value:
            return value
        time.sleep(.1)
    raise AssertionError(expr)


def mouse(kind, x, y):
    params = dict(type=kind, x=round(x), y=round(y), button="left" if kind != "mouseMoved" else "none",
                  buttons=0 if kind == 'mouseReleased' else 1, clickCount=1)
    subprocess.run(['obsidian', 'vault=Notes', 'dev:cdp', 'method=Input.dispatchMouseEvent',
                    'params=' + json.dumps(params)], capture_output=True, text=True, check=True)


def drag(selector, dx, dy):
    x, y = check('''(()=>{const box=q(''' + json.dumps(selector) + ''').getBoundingClientRect();
    return [box.x+box.width/2,box.y+box.height/2]})()''')
    mouse('mouseMoved', x, y)
    assert check("img.clientHeight === q('.obsidian-banner').clientHeight && !img.closest('.image-resize-container')")
    assert check(f"!!document.elementFromPoint({x},{y})?.closest({json.dumps(selector)})"), selector
    mouse('mousePressed', x, y)
    mouse('mouseMoved', x + dx, y + dy)
    mouse('mouseReleased', x + dx, y + dy)


assert ev("document.visibilityState") == "visible", "Keep Obsidian visible during this interaction test"
try:
    ev(r'''(async()=>{
      const folder=''' + json.dumps(folder) + r''', t=window.__bannerTest={previous:app.workspace.activeLeaf};
      t.dir=await app.vault.createFolder(folder);
      await app.vault.create(folder+'/cover.svg','<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600"><rect width="1000" height="600" fill="#29475a"/><circle cx="500" cy="300" r="120" fill="#efa75c"/></svg>');
      t.file=await app.vault.create(folder+'/test.md','---\ntitle: Banner test\nbanner: "![[cover.svg]]"\nbanner_y: 0.35\nbanner_icon:\ntags: [keep]\n---\n正文测试\n');
      t.leaf=app.workspace.getLeaf('tab');
      await t.leaf.openFile(t.file,{active:true,state:{mode:'source'}});
      return true;
    })()''')
    wait("!!img?.naturalWidth && img.clientHeight && meta?.banner_y === 0.35")
    print(check("[t.leaf.view.getMode(), img.clientWidth,img.clientHeight,img.style.objectPosition]"))
    drag(".obsidian-banner", 0, -20)
    wait("meta?.banner && !('banner_y' in meta) && !('banner_icon' in meta)")
    before = check("await app.vault.read(t.file)")
    assert '正文测试' in before and check("meta.tags[0] === 'keep' && p.settings.layouts[t.file.path].y > .35")
    drag(".banner-crop-grip", 60, 30)
    wait("p.settings.layouts[t.file.path]?.zoom > 1")
    drag(".obsidian-banner", -28, 15)
    wait("p.settings.layouts[t.file.path]?.x > .5")
    assert check("await app.vault.read(t.file)") == before
    print(check("p.settings.layouts[t.file.path]"))
    check("await t.leaf.setViewState({type:'markdown',state:{file:t.file.path, mode:'preview'}})")
    wait("t.leaf.view.getMode()==='preview' && !!img?.naturalWidth && img.style.transform==='scale(1.5)'")
    subprocess.run(['obsidian', 'vault=Notes', 'plugin:reload', 'id=notes-banners'], check=True, capture_output=True)
    wait("!!img?.naturalWidth && img.style.transform==='scale(1.5)' && p.settings.layouts[t.file.path].zoom===1.5")
    old_y = check("p.settings.layouts[t.file.path].y")
    drag(".obsidian-banner", 12, -15)
    wait(f"p.settings.layouts[t.file.path].y > {old_y}")
    check("q('.banner-crop-tools input').value='200', q('.banner-crop-tools input').dispatchEvent(new Event('input')),q('.banner-crop-tools input').dispatchEvent(new Event('change'))")
    wait("p.settings.layouts[t.file.path]?.zoom===2")
    assert check('''(async()=>{const out=await app.plugins.plugins['notes-workbench'].renderFile(t.file.path);
    const dom=new DOMParser().parseFromString(out.html,'text/html'),picture=dom.querySelector('.nw-banner-image');
    return dom.querySelectorAll('.nw-banner').length===1 && picture.style.transform==='scale(2)' &&
        picture.style.objectPosition===img.style.objectPosition && !dom.querySelector('.banner-crop-tools')})()''')
    check("await app.vault.rename(t.file,t.dir.path+'/renamed.md')")
    wait("p.settings.layouts[t.file.path]?.zoom===2 && !!img?.naturalWidth")
    check("await p.toggleBannerLock(t.file)")
    wait("!!img && !q('.banner-crop-tools')")
    check("await p.toggleBannerLock(t.file)")
    wait("!!q('.banner-crop-tools') && !!img?.naturalWidth")
    check("q('.banner-crop-tools button').click()")
    wait("img.style.transform==='' && img.style.objectPosition==='50% 50%' && !p.settings.layouts[t.file.path]")
    check("await p.removeBanner(t.file)")
    wait("meta?.title && !meta.banner && !img")
    check("await p.metaManager.upsertBannerData(t.file,{src:'![[cover.svg]]'})")
    wait("!!img?.naturalWidth && Object.keys(meta).filter(k=>k.startsWith('banner')).join(',')==='banner'")
    print('Verified drag, zoom, legacy cleanup, preview, HTML, rename, lock, reset, remove and add')
finally:
    ev('''(async()=>{const t=window.__bannerTest;if(!t)return false;
    if(t.leaf?.view.file===t.file)t.leaf.detach();if(t.previous)app.workspace.setActiveLeaf(t.previous,{focus:true});
    if(t.dir)await app.vault.delete(t.dir,true);delete window.__bannerTest;return true})()''')
