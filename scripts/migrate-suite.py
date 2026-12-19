"""One-time local migration. Switch IDs after an external backup, roll back on load failure."""
import json,pathlib,subprocess,shutil,datetime,sys
ROOT=pathlib.Path(__file__).resolve().parents[1]; VAULT=ROOT.parent
suite=json.loads((ROOT/'suite.json').read_text())['modules']
def evaluate(code):
 r=subprocess.run(['obsidian','vault='+VAULT.name,'eval','code='+code],text=True,capture_output=True,check=True)
 line=next((x[3:] for x in r.stdout.splitlines() if x.startswith('=> ')),None)
 if line is None:raise RuntimeError(r.stdout[-1000:]+r.stderr[-1000:])
 return json.loads(line)
backup=VAULT.parent/'Notes-maintenance-backups'/('suite-switch-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S'))
backup.mkdir(parents=True)
for name in ['community-plugins.json','hotkeys.json']:
 shutil.copy2(VAULT/'.obsidian'/name,backup/name)
for m in suite:
 old,new=m['legacyId'],m['id']
 state=evaluate(f'JSON.stringify({{old:!!app.plugins.plugins[{json.dumps(old)}],current:!!app.plugins.plugins[{json.dumps(new)}]}})')
 if state['current']:print(new,'already active',flush=True);continue
 # Let the outgoing module flush its latest UI state before copying settings.
 evaluate(f'(async()=>{{await app.plugins.disablePluginAndSave({json.dumps(old)});return JSON.stringify(true)}})()')
 source=VAULT/'.obsidian/plugins'/old;dest=VAULT/'.obsidian/plugins'/new
 for f in ['data.json','builtin-rules.json','user-rules.json']:
  if (source/f).exists():
   shutil.copy2(source/f,backup/(old+'-'+f))
   shutil.copy2(source/f,dest/f)
 # Toolbar command routes must follow all renamed modules.
 if new=='notes-toolbar':
  p=dest/'data.json';data=json.loads(p.read_text())
  def rewrite(v):
   if isinstance(v,str):
    for x in suite:
     if v.startswith(x['legacyId']+':'):return x['id']+v[len(x['legacyId']):]
   if isinstance(v,list):return list(map(rewrite,v))
   if isinstance(v,dict):return {k:rewrite(x) for k,x in v.items()}
   return v
  p.write_text(json.dumps(rewrite(data),ensure_ascii=False,indent=2)+'\n')
 result=evaluate(f'(async()=>{{await app.plugins.loadManifests();try{{await app.plugins.enablePluginAndSave({json.dumps(new)})}}catch(e){{}}const ok=!!app.plugins.plugins[{json.dumps(new)}];if(!ok){{await app.plugins.disablePluginAndSave({json.dumps(new)});await app.plugins.enablePluginAndSave({json.dumps(old)});}}return JSON.stringify({{id:{json.dumps(new)},loaded:ok,commands:Object.keys(app.commands.commands).filter(x=>x.startsWith({json.dumps(new+':')})).length}})}})()')
 print(json.dumps(result,ensure_ascii=False),flush=True)
 if not result['loaded']:raise RuntimeError('Load failed; original module restored: '+new)
evaluate('(async()=>{await app.plugins.disablePlugin("notes-workbench");await app.plugins.enablePlugin("notes-workbench");return JSON.stringify(true)})()')
print('Switched. Backup: '+str(backup),flush=True)
