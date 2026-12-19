#!/usr/bin/env python3
"""Check nested/partial embeds, full-length tables and untouched code examples."""
import importlib.util,json,pathlib,time,uuid
ROOT=pathlib.Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('smoke',ROOT/'.workbench/scripts/smoke-test.py');smoke=importlib.util.module_from_spec(spec);spec.loader.exec_module(smoke)
ev=smoke.evaluate
folder='10 Source/Workbench-table-render-'+uuid.uuid4().hex[:10]
marker='<!-- notes-workbench:table -->\n\n'
table=marker+'| A | B |\n| --- | --- |\n| MERGED | < |\n'
child='# First\n\n'+table+'\n# Second\n\n'+table.replace('MERGED','SECOND')+'\n^table-block\n'
long=marker+'| 行 | 内容 |\n| --- | --- |\n'+'\n'.join(f'| {i} | ROW-{i} |' for i in range(1,121))
files={'child.md':child,'parent.md':'# Parent\n\n![[child]]','section.md':'# Section\n\n![[child#Second]]','block.md':'# Block\n\n![[child#^table-block]]','long.md':long,'example.md':'```md\n'+table+'\n```\n\n'+table}
report={}
try:
 ev(f'(async()=>{{await app.vault.createFolder({json.dumps(folder)});return true}})()')
 for name,source in files.items(): ev(f'(async()=>{{await app.vault.create({json.dumps(folder+"/"+name)},{json.dumps(source)});return true}})()')
 for _ in range(30):
  if ev(f'!!app.metadataCache.getFileCache(app.vault.getAbstractFileByPath({json.dumps(folder+"/child.md")}))?.blocks?.["table-block"]'):break
  time.sleep(.1)
 for name in ['parent.md','section.md','block.md','long.md','example.md']:
  report[name]=ev(f'(async()=>{{const s=await app.plugins.plugins["notes-workbench"].renderFile({json.dumps(folder+"/"+name)});const d=new DOMParser().parseFromString(s.html,"text/html");return {{warnings:s.warnings,merges:d.querySelectorAll(`td[colspan="2"]`).length,rows:d.querySelectorAll("tbody tr").length,placeholders:d.querySelectorAll(".nw-covered-cell").length,text:d.querySelector(".nw-document").textContent}}}})()')
 assert report['parent.md']['merges']==2,report['parent.md']
 assert report['section.md']['merges']==1 and 'SECOND' in report['section.md']['text'] and 'MERGED' not in report['section.md']['text'],report['section.md']
 assert report['block.md']['merges']==1,report['block.md']
 assert report['long.md']['rows']==120 and 'ROW-120' in report['long.md']['text'],report['long.md']
 assert report['example.md']['merges']==1 and '<!-- notes-workbench:table -->' in report['example.md']['text'],report['example.md']
 for r in report.values():
  assert r['warnings']==[] and r['placeholders']==0,r
  del r['text']
 (ROOT/'.workbench/test-results/tables-render.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(report,ensure_ascii=False,indent=2))
finally:
 ev(f'(async()=>{{const f=app.vault.getAbstractFileByPath({json.dumps(folder)});if(f)await app.vault.delete(f,true);return true}})()')
