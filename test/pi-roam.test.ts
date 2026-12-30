import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readdirSync,readFileSync,renameSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fixture} from './pi-roam-fixture.ts';
import {piRoamHome,restorableHarnesses} from '../src/harnesses/catalog.ts';
import {assertSessionUnchanged,discoverSessions} from '../src/session-discovery.ts';
import {Store} from '../src/store.ts';
import {closeGraphSeal} from '../src/graph-seal.ts';
import {save} from '../src/image.ts';
import {validateDistributionGraph} from '../src/distribution.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {drain,inbox} from '../integrations/pi-roam/inbox.ts';
import {roamTarget} from '../src/harnesses/pi-roam/target.ts';
import {setupText} from '../src/host-setup.ts';
import {shellWord} from '../src/cli-paths.ts';
import {powerShellCommand} from '../src/history/windows.ts';
import {files} from '../package.json';

const cli=join(import.meta.dir,'../src/cli.ts');
function setup(){
  const f=fixture();
  const {home,root,project}=f;
  const env={HOME:home,USERPROFILE:home,PATH:process.env.PATH,TMPDIR:root,TEMP:root,TMP:root,
    SystemRoot:process.env.SystemRoot,CAPSULE_HOME:join(home,'.capsule'),CAPSULE_PI_ROAM_HOME:f.pis};
  function invoke(...args:string[]){
    return spawnSync(process.execPath,[cli,...args,'--json'],{env,cwd:project,encoding:'utf8',timeout:15000});
  }
  function run(...args:string[]){
    const child=invoke(...args);
    expect(child.status,child.stderr).toBe(0);
    return JSON.parse(child.stdout);
  }
  const store=new Store(join(env.CAPSULE_HOME,'store'));
  f.onCleanup(()=>closeGraphSeal(store.root));
  return {...f,env,run,invoke,store};
}

test('explicit profile, XDG and macOS defaults separate same-ID instances, pin main and location',async()=>{
  const {home,project,pis,instance,server,env}=setup();
  expect(piRoamHome({},home,'linux')).toBe(join(home,'.local','share','pi','pis'));
  expect(piRoamHome({XDG_DATA_HOME:'/xdg'},home,'linux')).toBe(join('/xdg','pi','pis'));
  expect(piRoamHome({XDG_DATA_HOME:'relative'},home,'linux')).toBe(join(home,'.local','share','pi','pis'));
  expect(piRoamHome({},home,'darwin')).toBe(join(home,'Library','Application Support','Pi','pis'));
  const second=fixture(project);
  second.worker.close();second.server.close();
  renameSync(second.instance,join(pis,'other'));
  const rows=await discoverSessions(project,{harness:'pi-roam',env});
  expect(rows.map(r=>r.id)).toEqual(['sample@default:10','sample@other:10']);
  server.db.exec('UPDATE chord_meta SET last_seq=last_seq+1');
  expect(()=>assertSessionUnchanged(rows[0])).not.toThrow();
  expect((await discoverSessions(project,{harness:'pi-roam',env:{...env,CAPSULE_PI_ROAM_HOME:instance}}))).toHaveLength(1);
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET main=1');
  expect(()=>assertSessionUnchanged(rows[0])).toThrow('changed');
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET main=10');
  server.db.prepare('UPDATE "pi.sessions.store:pi.sessions.conversations" SET location=?').run('null');
  expect(()=>assertSessionUnchanged(rows[0])).toThrow('changed');
  expect(()=>assertSessionUnchanged(rows[1])).not.toThrow();
});

test('Roam CLI captures a local main, exports and restores a text-only archive to every receiver',()=>{
  const {project,root,pis,run,invoke,store,worker,server,addSession}=setup();
  const other=addSession('sibling');
  worker.fork();
  run('recall','--local','--harness','pi-roam');
  const [main]=run('history','question sample','--harness','pi-roam').items;
  expect(run('history','excluded-before-summary','--session',main.id).items).toHaveLength(1);
  expect(run('history','branch answer 30','--branches',main.id).items).toHaveLength(1);
  writeFileSync(join(project,'read.txt'),'selected file');
  writeFileSync(join(project,'unrelated.txt'),'excluded-local');
  const found=run('sessions','pi-roam','--grep','sample').sessions;
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({id:'sample@default:10',status:'ready',firstMessage:'inherited'});
  const file=join(root,'draft.capsule');
  const saved=run('save','1','-t','draft','-o',file);
  const image=store.image(saved.image);
  expect(image).toMatchObject({harness:'pi-roam',workspaceMode:'used',content:{chat:'text'},view:{summaryRows:[0]}});
  expect(store.json(image.workspace)).toMatchObject({entries:[{name:'read.txt'}]});
  const archive=[...validateDistributionGraph(store,saved.image)].map(key=>readFileSync(store.objectPath(key),'utf8')).join('');
  expect(archive).not.toMatch(/excluded-|sibling|branch (prompt|answer)|toolCall|toolResult|approval|providerCache/);
  expect(archive).toContain('kept summary');
  expect(run('export','draft','-o',join(root,'copy.capsule')).image).toBe(saved.image);
  expect(invoke('save','--harness','pi-roam','--session',worker.path,'-c','full').stderr).toContain('only -c text');
  worker.close();server.close();other.close();
  renameSync(pis,join(root,'unmounted'));
  for(const host of restorableHarnesses){
    const restored=run('load',file,'--store',join(root,'store-'+host),'--to',host,'--isolated-state','--into',join(root,'receive-'+host));
    const native=host==='t3code'?'codex':host;
    expect(restored.harness).toBe(native);
    if(host==='t3code')expect(restored.t3code).toMatchObject({status:'isolated',provider:'codex'});
    const surface=nativeSurface(native,rowsFromFile(restored.session));
    const output=readFileSync(restored.session,'utf8');
    expect(output.match(/kept summary/g),host).toHaveLength(1);
    expect(output.indexOf('kept summary'),host).toBeLessThan(output.indexOf('inherited'));
    const text=surface.conversation.map(row=>row.text).join(' ');
    expect(text).toContain('inherited');
    expect(text).toContain('question sample');
    expect(text).toContain('final answer');
    expect(text,host).not.toMatch(/excluded-|sibling|branch (prompt|answer)/);
    expect(output,host).not.toMatch(/excluded-|sibling|branch (prompt|answer)/);
    expect(surface.calls).toHaveLength(0);
    expect(surface.results).toHaveLength(0);
    expect(readFileSync(join(restored.workspace,'read.txt'),'utf8')).toBe('selected file');
  }
},30000);

test('load queues text once, then returns the allocated Roam session on retry without touching either store',async()=>{
  const {project,run,env,instance,server,worker}=setup();
  worker.fork();
  const snapshot=()=>[server,worker].map(store=>store.db.prepare('SELECT last_seq,next_id FROM chord_meta').get());
  const before=snapshot();
  run('recall','--local','--harness','pi-roam');
  expect(run('history','branch answer 30','--include-internal').items).toHaveLength(1);
  run('save','sample@default:10','-t','handoff');
  const load=()=>run('load','handoff','--to','pi-roam','--here');
  const first=load();
  expect(first.registration).toMatchObject({status:'queued',instance,workspace:project});
  expect(first.resume).toContain('Queued for Pi Roam');
  expect(load().registration.key).toBe(first.registration.key);
  expect(existsSync(first.registrationReceipt)).toBe(false);
  let creates=0,commits=0;
  await drain(inbox(env.CAPSULE_HOME,instance),{
    async create(){creates++;return 'allocated';},
    async commit(id,job){
      commits++;
      expect(id).toBe('allocated');
      expect(job.lines[0]).toMatchObject({summary:true,role:'user'});
      expect(JSON.stringify(job)).not.toMatch(/excluded-|branch (prompt|answer)|toolCall|toolResult|approval|providerCache/);
      expect(job.lines).toEqual([...rowsFromFile(first.session)]);
    },
  });
  const again=load();
  expect(again.registration).toMatchObject({status:'registered',sessionId:'allocated',key:first.registration.key});
  expect(again.sessionId).toBe('allocated');
  expect(again.resume).toContain('This device');
  expect(JSON.parse(readFileSync(first.registrationReceipt,'utf8'))).toEqual(again.registration);
  expect([creates,commits]).toEqual([1,1]);
  expect(snapshot()).toEqual(before);
},15000);

test('target selection isolates named Pis and rejects ambiguous or unsafe choices',()=>{
  const {home,pis,instance,env}=setup();
  expect(roamTarget(pis,env)).toMatchObject({instance,config:join(home,'.config','pi','server','default')});
  const custom=join(home,'custom');
  expect(roamTarget(custom,env)).toMatchObject({instance:custom,config:custom});
  expect(roamTarget(pis,{...env,CAPSULE_PI_ROAM_INSTANCE:'other'}).instance).toBe(join(pis,'other'));
  expect(()=>roamTarget(pis,{...env,CAPSULE_PI_ROAM_INSTANCE:'../other'})).toThrow();
  const alternate=join(home,'pis');
  for(const name of ['one','two']){
    mkdirSync(join(alternate,name,'server'),{recursive:true});
    writeFileSync(join(alternate,name,'server','store.sqlite'),'');
  }
  expect(()=>roamTarget(alternate,env)).toThrow('Multiple');
  expect(existsSync(custom)).toBe(false);
});

test('remote namesakes cannot capture local files, skills, Git or implicit includes',()=>{
  const {project,run,invoke,store,addSession,root}=setup();
  const remote=addSession('remote',false);
  for(const path of ['AGENTS.md','read.txt','extra.txt'])writeFileSync(join(project,path),'excluded-local');
  const listing=run('sessions','pi-roam','--grep','remote');
  expect(listing.sessions[0].association).toBe('history-only');
  const saved=run('save','1','-t','remote');
  const image=store.image(saved.image);
  expect(image).toMatchObject({workspaceMode:'none',content:{chat:'text',skills:'none'}});
  expect(saved.notes.join(' ')).toContain('history-only');
  expect(store.json(image.workspace)).toEqual({kind:'tree',entries:[]});
  expect(image.resources??image.git??image.gitState).toBeUndefined();
  expect(run('sessions','pi-roam','--dir',project).sessions).toHaveLength(1);
  const explicit=['save','--harness','pi-roam','--session',remote.path];
  for(const args of [['-w','all'],['-w','git'],['-s','local'],['-I','extra.txt'],['--resources',project]]){
    expect(invoke(...explicit,...args).status).not.toBe(0);
    expect(invoke('save','--from','remote',...args).status).not.toBe(0);
  }
  expect(run('save',listing.sessions[0].id,'-t','by-id').notes.join(' ')).toContain('history-only');
  expect(run(...explicit,'--share','-t','shared','-o',join(root,'text.capsule')).notes.join(' ')).toContain('history-only');
  expect(run('save','--from','remote','-t','derived').image).toBeTruthy();
  expect(existsSync(remote.path+'-journal')).toBe(false);
},30000);

test('Roam shares mask identifiers in both representations and preserve summary markers',()=>{
  const {worker,run,store}=setup();
  const identifier='abcdef01'.repeat(5);
  worker.append(13,10,{kind:'pi.compaction',head:5,model:[{role:'user',content:'summary '+identifier}]});
  worker.append(17,10,worker.answer('answer '+identifier));
  const source=run('save','--harness','pi-roam','--session',worker.path,'-t','private');
  const inspect=(key:string)=>[...validateDistributionGraph(store,key)].map(id=>readFileSync(store.objectPath(id),'utf8')).join('');
  for(const args of [['--harness','pi-roam','--session',worker.path],['--from','private']]){
    const saved=run('save',...args,'--share');
    const archive=inspect(saved.image);
    expect(archive).not.toContain(identifier);
    expect(archive).toContain('answer [identifier]');
    expect(archive).toContain('summary [identifier]');
    expect(store.image(saved.image).view.summaryRows).toEqual([0]);
  }
  const selected=run('save','--from','private','--share','--turns','2');
  expect(inspect(selected.image)).not.toContain(identifier);
  expect(store.image(selected.image).view.summaryRows).toBeUndefined();
  expect(inspect(source.image)).toContain(identifier);
});

test('documented input, admission and selected turns exclude injected non-text data',()=>{
  const {worker,project,store}=setup();
  const doc=readFileSync(join(import.meta.dir,'../docs/session-formats/pi-roam.md'),'utf8').replace(/\r\n/g,'\n');
  const example=JSON.parse(doc.split('```json\n')[1].split('\n')[0]);
  worker.append(14,10,example);
  const {image:key}=save(store,{harness:'pi-roam',workspace:project,session:worker.path,
    content:{chat:'text',skills:'none',paths:'mask',turns:'2'}});
  const image=store.image(key);
  expect(image.view.messages).toHaveLength(2);
  expect(store.json(image.view.messages[0])).toMatchObject({content:[{text:'Which tests passed?'}]});
  const poison=store.putJson({role:'user',content:[{type:'toolCall'}]});
  const bad=store.putJson({...image,view:{...image.view,messages:[poison,...image.view.messages.slice(1)]}});
  expect(()=>validateDistributionGraph(store,bad)).toThrow('invalid text archive');
  const header=store.putJson({...store.json<object>(image.view.header),tools:[]});
  const extra=store.putJson({...image,view:{...image.view,header}});
  expect(()=>validateDistributionGraph(store,extra)).toThrow('invalid text archive');
  worker.db.exec('UPDATE chord_store_schema SET version=99');
  expect(()=>save(store,{harness:'pi-roam',workspace:project,session:worker.path,ref:'bad'})).toThrow('schema');
  expect(store.readRef('bad')).toBeNull();
});

test('doctor reports a Roam receiver and a stale numeric selection fails without publishing',()=>{
  const {run,invoke,store,worker}=setup();
  expect(run('doctor').harnesses.find((row:{name:string})=>row.name==='pi-roam')).toMatchObject({installed:true,canReceive:true});
  run('sessions','pi-roam');
  worker.db.exec('UPDATE chord_meta SET last_seq=last_seq+1');
  expect(invoke('save','1','-t','stale').status).not.toBe(0);
  expect(store.readRef('stale')).toBeNull();
});

test('a detected Roam machine gets the complete @cap fallback independently of the server and classic Pi',()=>{
  const {home,run,env}=setup();
  const config=join(home,'xdg'),directory=join(home,'.config','pi','skills','cap');
  Object.assign(env,{XDG_CONFIG_HOME:config});
  expect(run('setup','--pi').piRoam.status).toBe('skipped');
  expect(existsSync(directory)).toBe(false);
  const receipt=run('setup','--skills');
  expect(receipt.piRoam).toMatchObject({status:'installed',skillOnly:true});
  expect(setupText(receipt)).toContain('@cap');
  expect(setupText(receipt)).not.toContain('pi-roam apply');
  const skill=join(directory,'SKILL.md'),guide=join(directory,'recall','README.md');
  expect(receipt.installed).toContain(skill);
  expect(receipt.installed).toContain(guide);
  expect(existsSync(join(home,'.pi','agent','skills'))).toBe(false);
  expect(existsSync(join(config,'pi'))).toBe(false);
  expect(existsSync(join(home,'.config','pi','server'))).toBe(false);
  const text=readFileSync(skill,'utf8'),recall=readFileSync(guide,'utf8');
  expect(text).toStartWith('---\nname: cap\ndescription: ');
  expect(text).toContain('(recall/README.md)');
  const command=process.platform==='win32'?powerShellCommand(receipt.command):shellWord(receipt.command);
  for(const action of ['sessions --json','move SESSION_ID','save --share','load ./FILE.capsule','update --check'])
    expect(text).toContain('`'+command+' '+action);
  expect(text).not.toContain('`cap ');
  for(const body of [text,recall]){
    expect(body).toContain(command+' recall --local --harness pi-roam --json');
    expect(body).toContain(command+' recall --list-hosts --json');
  }
  expect(run('doctor').integrations).toMatchObject({piRoamSkill:true,piRoamPlugin:false,piExtension:true});
  expect(run('setup','--skills').piRoam.status).toBe('already-installed');
  expect(run('setup').piRoam.status).toBe('installed');
  expect(run('setup','--pi-roam','--skills').piRoam).not.toHaveProperty('skillOnly');
  writeFileSync(guide,'edited guide');
  expect(run('doctor').integrations).toMatchObject({piRoamSkill:false,piRoamPlugin:true});
  expect(run('setup','--pi-roam').piRoam).toMatchObject({
    status:'already-installed',skill:{status:'skipped',reason:expect.stringContaining('independently edited')},
  });
  expect(readFileSync(guide,'utf8')).toBe('edited guide');
  writeFileSync(guide,recall);
  const resource=join(directory,'recall');
  renameSync(resource,resource+'.original');
  symlinkSync(resource+'.original',resource,'dir');
  expect(run('doctor').integrations.piRoamSkill).toBe(false);
  expect(run('setup','--skills').piRoam.status).toBe('skipped');
},15000);

test('an existing @cap stays in place while the Pi Roam panel installs separately',()=>{
  const {home,run}=setup();
  const skills=join(home,'.config','pi','skills'),directory=join(skills,'cap');
  mkdirSync(directory,{recursive:true});
  const path=join(directory,'SKILL.md'),custom='---\nname: cap\ndescription: Existing Skill\n---\n';
  writeFileSync(path,custom);
  expect(run('setup','--skills').piRoam.status).toBe('skipped');
  expect(run('setup','--pi-roam').piRoam).toMatchObject({status:'installed',skill:{status:'skipped',reason:expect.stringContaining('Kept')}});
  expect(run('doctor').integrations).toMatchObject({piRoamSkill:false,piRoamPlugin:true});
  expect(readFileSync(path,'utf8')).toBe(custom);
  expect(readdirSync(skills)).toEqual(['cap']);
  expect(readdirSync(directory)).toEqual(['SKILL.md']);
},10000);

test('personal Roam resources never block setup of dedicated Skills or the command palette',()=>{
  const {home,run}=setup();
  const directory=join(home,'.config','pi','skills','cap');
  const skill=join(directory,'SKILL.md'),guide=join(directory,'recall','README.md');
  mkdirSync(join(directory,'recall'),{recursive:true});
  writeFileSync(guide,'personal guide');
  const receipt=run('setup','--skills','--pi-roam');
  expect(receipt.piRoam).toMatchObject({status:'installed',skill:{status:'skipped'}});
  expect(receipt.hosts.codex.status).toBe('installed');
  expect(receipt.hosts.claude.status).toBe('installed');
  expect(readFileSync(guide,'utf8')).toBe('personal guide');
  expect(existsSync(skill)).toBe(false);
  renameSync(guide,guide+'.personal');
  expect(run('setup','--skills').piRoam.status).toBe('installed');
  const edited=readFileSync(skill,'utf8')+'\nPersonal instructions\n';
  writeFileSync(skill,edited);
  expect(run('setup','--skills').piRoam).toMatchObject({skillOnly:true,status:'skipped'});
  expect(run('setup','--pi-roam').piRoam).toMatchObject({status:'already-installed',skill:{status:'skipped'}});
  expect(readFileSync(skill,'utf8')).toBe(edited);
},10000);

test('setup installs Roam alone, runs the five CLI actions and detects a modified plugin without overwriting it',()=>{
  const {home,run,env,instance}=setup();
  const before=run('doctor');
  expect(before.integrations.piRoamPlugin).toBe(false);
  expect(existsSync(join(env.CAPSULE_HOME,'pi-roam-inbox'))).toBe(false);
  const setupResult=run('setup','--pi-roam');
  const directory=join(home,'.config','pi','server','default','plugins','agentcapsule.capsule');
  expect(setupResult.hosts['pi-roam']).toEqual(setupResult.piRoam);
  expect(setupResult.piRoam).toMatchObject({status:'installed',instance,directory,restartRequired:true});
  const published=files.filter(path=>path.startsWith('integrations/pi-roam/')).sort();
  expect(published).toEqual(readdirSync(directory).sort().map(name=>'integrations/pi-roam/'+name));
  expect(setupResult.pi.status).toBe('skipped');
  expect(existsSync(join(home,'.pi'))).toBe(false);
  expect(run('setup','--pi-roam').piRoam.status).toBe('already-installed');
  expect(run('doctor').integrations).toMatchObject({piRoamSkill:true,piRoamPlugin:true,launcherPath:true});
  const action=(name:string,value='')=>execFileSync(process.execPath,['--eval',
    'import {runAction} from "./actions.ts";console.log(await runAction(process.env.INSTANCE,process.env.ACTION,process.env.VALUE))'],
    {env:{...env,INSTANCE:instance,ACTION:name,VALUE:value},cwd:directory,encoding:'utf8',timeout:15000});
  const id=action('sessions').split(' ')[0];
  expect(id).toBe('sample@default:10');
  const saved=JSON.parse(action('save',id));
  expect(JSON.parse(action('inspect',saved.ref))).toBeTruthy();
  expect(JSON.parse(action('export',saved.ref)).image).toEqual(saved.image);
  const loaded=JSON.parse(action('load',saved.ref));
  expect(loaded.registration).toMatchObject({status:'queued',instance});
  expect(loaded.workspace.startsWith(join(home,'Capsule Projects'))).toBe(true);
  const edit=join(loaded.workspace,'edit.txt');
  writeFileSync(edit,'keep this edit');
  const retry=JSON.parse(action('load',saved.image));
  expect(retry.registration).toEqual(loaded.registration);
  expect(readFileSync(edit,'utf8')).toBe('keep this edit');
  const worker=join(directory,'worker.ts');
  writeFileSync(worker,'// independent edit');
  expect(run('doctor').integrations.piRoamPlugin).toBe(false);
  expect(run('setup','--pi-roam').piRoam).toMatchObject({status:'skipped',reason:expect.stringContaining('independently edited')});
  expect(readFileSync(worker,'utf8')).toBe('// independent edit');
},30000);

test('setup discovers a named Roam Pi and refuses a redirected plugin directory',()=>{
  const {home,run,root}=setup();
  const config=join(home,'.config','pi','server','default');
  mkdirSync(config,{recursive:true});
  symlinkSync(root,join(config,'plugins'));
  expect(run('setup').piRoam.status).toBe('skipped');
  expect(existsSync(join(root,'agentcapsule.capsule'))).toBe(false);
  expect(run('doctor').integrations.piRoamPlugin).toBe(false);
});

test('a damaged sibling stays isolated and a replacement project invalidates the selected local directory',()=>{
  const {run,invoke,store,project,server,addSession}=setup();
  addSession('broken');
  server.db.exec(`UPDATE "pi.sessions.store:pi.sessions.agents" SET main='invalid' WHERE session='broken'`);
  const rows=run('sessions','pi-roam').sessions;
  const ready=rows.find((row:{status:string})=>row.status==='ready');
  expect(ready).toMatchObject({id:'sample@default:10',association:'cwd'});
  expect(rows).toHaveLength(2);
  renameSync(project,project+'-old');
  mkdirSync(project);
  expect(invoke('save',String(ready.index),'-t','swapped').status).not.toBe(0);
  expect(store.readRef('swapped')).toBeNull();
});

test('only a verified local folder gets the Git default and project rules',()=>{
  const {run,project,store,env,worker}=setup();
  const git=(...args:string[])=>execFileSync('git',args,{cwd:project,env:{...env,GIT_CONFIG_NOSYSTEM:'1'}});
  git('init','-q','-b','fixture');
  writeFileSync(join(project,'read.txt'),'base\n');
  git('add','read.txt');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','sample');
  writeFileSync(join(project,'read.txt'),'working change\n');
  writeFileSync(join(project,'AGENTS.md'),'Project rules');
  const saved=run('save','--harness','pi-roam','--session',worker.path,'-t','git-project');
  const image=store.image(saved.image);
  expect(image.workspaceMode).toBe('git');
  expect(image.gitState).toBeDefined();
  expect(image.resources).toBeDefined();
  expect(()=>validateDistributionGraph(store,saved.image)).not.toThrow();
});
