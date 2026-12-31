import {afterEach,beforeEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {harnessCatalog,registeredHarnesses} from '../src/harnesses/catalog.ts';
import {version} from '../package.json' with {type:'json'};
import {configuredHosts,listedHosts,selectHostNumbers} from '../src/history/hosts.ts';
import {receiveHistory} from '../src/history/ssh.ts';
import {searchHistory} from '../src/history/search.ts';
import {historyFrames} from '../src/history/frames.ts';
import {FrameReader,frameBytes,writeFrame} from '../src/binary-frames.ts';
import {chatCommand} from '../integrations/chat-command.ts';
import {retainHostIO} from '../integrations/host-io.ts';
import {ChatSelections} from '../src/chat-pull.ts';

let root:string,home:string;
const node=process.env.CAPSULE_NODE24??Bun.which('node')!;
const shell=Bun.which('sh')!;
beforeEach(()=>{
  root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'recall-ssh-')));
  home=join(root,'local');
  mkdirSync(join(home,'.ssh','parts'),{recursive:true});
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
test('systemd local SSH endpoints do not flag a complete list of remote aliases as incomplete',()=>{
  const system=join(root,'ssh_config');
  writeFileSync(join(home,'.ssh','config'),'Host laptop\n');
  writeFileSync(system,'Include *.conf\n');
  const proxy=join(root,'proxy.conf');
  for(const endpoint of ['.host','machine/.host','.host machine/.host']){
    writeFileSync(proxy,'Host '+endpoint+'\nHost machine/* vsock/*\nHost lab\n');
    expect(configuredHosts(home,system)).toEqual({hosts:['laptop','lab'],incomplete:false});
  }
  writeFileSync(proxy,'Host .host machine/.host\nHost -invalid\n');
  expect(configuredHosts(home,system)).toEqual({hosts:['laptop'],incomplete:true});
});

test('SSH enumeration handles nested includes, comments, duplicates and ignores patterns and Match conditions',()=>{
  const system=join(root,'ssh_config');
  const config=join(home,'.ssh','config');
  writeFileSync(system,'Host shared\n');
  writeFileSync(config,'Include "parts/*.conf"\nHost peer laptop # comment\nHost * !internal build-*\nMatch exec "never-run"\n');
  writeFileSync(join(home,'.ssh','parts','1.conf'),'Include more\nHost=peer shared\n');
  writeFileSync(join(home,'.ssh','more'),'Host extra\n');
  expect(configuredHosts(home,system)).toEqual({hosts:['extra','peer','shared','laptop'],incomplete:false});
  writeFileSync(config,'Include config\nHost -oBad good\n');
  expect(configuredHosts(home,system)).toEqual({hosts:['good','shared'],incomplete:true});
});

function log(profile:string,text:string){
  const directory=join(profile,'.pi','agent','sessions','--demo--');
  mkdirSync(directory,{recursive:true});
  writeFileSync(join(directory,'pi.jsonl'),[{type:'session',version:3,id:'repeat'},
    {type:'message',id:'a',message:{role:'user',content:text}},
    {type:'message',id:'b',message:{role:'toolResult',content:'HIDDEN'}}].map(x=>JSON.stringify(x)+'\n').join(''));
}

test('numbered replies select ranges and exclusions within the exact displayed list',()=>{
  const hosts=Array.from({length:25},(_,i)=>'box-'+(i+1));
  expect(selectHostNumbers(hosts,'2,5,9-12')).toEqual(['box-2','box-5','box-9','box-10','box-11','box-12']);
  expect(selectHostNumbers(hosts,'1-4,6-24',true)).toEqual(['box-5','box-25']);
  for(const invalid of ['0','2,','2-1','1,1','2-4,4','2-999999999','26','*','']){
    expect(()=>selectHostNumbers(hosts,invalid,true)).toThrow();
  }
});

test('Pi and DSH show SSH choices without collecting or sending a history notice until a scope is chosen',async()=>{
  // The worker inherits explicit client profiles even when HOME is replaced.
  const profiles=[...registeredHarnesses.map(id=>harnessCatalog[id].homeVariable),'QODER_CONFIG_DIR','QODERCN_CONFIG_DIR'];
  const original=Object.fromEntries(['HOME','CAPSULE_HOME','PATH',...profiles].map(key=>[key,process.env[key]]));
  const bin=join(root,'bin'),state=join(home,'.capsule'),calls=join(home,'calls');
  mkdirSync(bin);
  const hosts=Array.from({length:23},(_,i)=>'box-'+(i+1));
  writeFileSync(join(home,'.ssh','config'),'Host '+hosts.join(' ')+'\n  HostName private.example.invalid\n');
  writeFileSync(join(bin,'ssh'),'#!'+shell+'\nwhile [ "$1" != -- ]; do shift; done\necho "$2" >> "$HOME/calls"\nexit 255\n',{mode:0o700});
  log(home,'local question');
  for(const key of profiles)delete process.env[key];
  Object.assign(process.env,{HOME:home,CAPSULE_HOME:state,PATH:bin});
  const release=retainHostIO();
  try{
    for(const harness of ['pi','dsh'] as const){
      const notices:string[]=[];
      const run=(text:string)=>chatCommand(text,{harness,cwd:root,id:'test',session:'',selections:new ChatSelections(),
        help:'help',activeTools:async()=>[],historyNotice:notice=>notices.push(notice),
        capture:async()=>{throw new Error('Unexpected capture');},activate:async()=>({accepted:false,text:''})});
      const list=await run('recall');
      expect(list).toBe(await run('recall --list-hosts'));
      expect(list).toContain('box-23');
      expect(list).toContain('install or upgrade Capsule');
      expect(list).toContain('which SSH aliases to include');
      expect(list).not.toMatch(/\/cap |--[a-z]/);
      const {listId,hosts:choices}=listedHosts();
      expect(choices).toEqual(hosts);
      expect(list.split('\n').filter(line=>/^  \d+  /.test(line))).toEqual(hosts.map((name,i)=>'  '+(i+1)+'  '+name));
      expect(list).not.toContain(listId);
      expect(listId).toBeTruthy();
      await expect(run('recall --pick-hosts 4-8 --list-id outdated')).rejects.toThrow('list changed');
      expect(list).not.toContain('private.example.invalid');
      expect(list).not.toContain('local question');
      await expect(run('recall --host box-1 --all-hosts')).rejects.toThrow('Usage');
      await expect(run('recall --host box-1 --host bad*')).rejects.toThrow('Usage');
      expect(notices).toHaveLength(0);
      expect(existsSync(calls)).toBeFalse();
      expect(existsSync(join(state,'history'))).toBeFalse();
      const result=await run(harness==='pi'?'recall --host box-23 --host box-3':'recall --pick-hosts 3,23 --list-id '+listId);
      expect(result).toContain('box-23');
      expect(result).toContain('DeepSeek');
      expect(result).toContain('ZIP');
      expect(result).not.toContain('box-1');
      expect(notices).toHaveLength(1);
      expect(readFileSync(calls,'utf8').trim().split('\n').sort()).toEqual(['box-23','box-3']);
      rmSync(calls);
      rmSync(join(state,'history'),{recursive:true});
    }
  }finally{
    release();
    for(const [key,value] of Object.entries(original)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
  }
});

test('packaged CLI sends its reader to Node and Bun, keeps partial results and never logs remote diagnostics',()=>{
  const bin=join(root,'bin'),remote=join(root,'remote');
  mkdirSync(bin);
  const installed=(base:string)=>{
    const dir=join(base,'.capsule','bin');
    mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,'cap'),'#!'+shell+'\necho '+version+'\n',{mode:0o700});
  };
  installed(remote);
  installed(join(root,'nvm-user'));
  const body='字'.repeat(60000);
  log(home,'local only');log(remote,body);
  for(const [name,runtime] of [['peer',node],['laptop',process.execPath]]){
    const dir=join(root,name);
    mkdirSync(dir);
    symlinkSync(runtime,join(dir,name==='peer'?'node':'bun'));
  }
  const nvm=join(root,'nvm-user','.nvm','versions','node','v20.0.0','bin');
  mkdirSync(nvm,{recursive:true});
  log(join(root,'nvm-user'),'nvm');
  symlinkSync(node,join(nvm,'node'));
  writeFileSync(join(home,'.ssh','config'),'Include parts/*.conf\nHost peer laptop denied offline missing\nHost *\n');
  writeFileSync(join(home,'.ssh','parts','hosts.conf'),'Host peer\n');
  writeFileSync(join(bin,'ssh'),'#!'+shell+'\n'+[
    'set -eu',
    'case "$*" in *-oBatchMode=yes*-oStrictHostKeyChecking=yes*) ;; *) exit 91 ;; esac',
    'while [ "$1" != -- ]; do shift; done',
    'echo "$2" >> "$ROOT/contacted"',
    'case "$2" in denied) echo "Permission denied HIDDEN" >&2; exit 255 ;; offline) exit 255 ;; peer|laptop|missing|nvm) ;; *) exit 92 ;; esac',
    'export HOME="$ROOT/remote" PATH="$ROOT/$2"',
    'if [ -f "$ROOT/qoder-root" ]; then IFS= read -r QODER_CONFIG_DIR < "$ROOT/qoder-root"; export QODER_CONFIG_DIR; fi',
    'if [ "$2" = nvm ]; then export HOME="$ROOT/nvm-user"; fi',
    'if [ -f "$ROOT/old-v1" ]; then exec /bin/cat "$ROOT/old-v1"; fi',
    'cd "$HOME"',
    'exec "$SHELL" -c "$3"',
  ].join('\n'),{mode:0o700});
  const run=(...args:string[])=>spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),'recall','--json',...args],{
    cwd:home,env:{HOME:home,PATH:bin,ROOT:root,SHELL:shell,CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:12000});
  const contacted=join(root,'contacted');
  const listed=run('--list-hosts');
  expect(listed.status,listed.stderr).toBe(0);
  expect(JSON.parse(listed.stdout).hosts.slice(0,5)).toEqual(['peer','laptop','denied','offline','missing']);
  const {listId,setupNotice}=JSON.parse(listed.stdout);
  expect(setupNotice).toContain('Newer versions are kept');
  expect(setupNotice).toContain('private Node.js or Bun');
  expect(listId).toMatch(/^[a-f0-9]{16}$/);
  const config=join(home,'.ssh','config'),original=readFileSync(config,'utf8');
  writeFileSync(config,'Host laptop peer\n');
  const changed=run('--pick-hosts','1','--list-id',listId);
  expect(changed.status).not.toBe(0);
  expect(changed.stderr).toContain('list changed');
  writeFileSync(config,original);
  for(const flags of [['--host','peer','--host=bad*'],['--host','peer','--all-hosts'],['--local','--all-hosts'],
    ['--pick-hosts','1'],['--list-id',listId],['--pick-hosts','1','--except-hosts','2','--list-id',listId],
    ['--pick-hosts','1,99999','--list-id',listId],['--except-hosts','0','--list-id',listId],
    ['--host','peer','--pick-hosts','1','--list-id',listId],['export','--pick-hosts','1','--list-id',listId],
    ['--list-hosts','--host','peer'],['--list-hosts','--local'],['--list-hosts','--all-hosts'],
    ['export','--all-hosts'],['export','--list-hosts']]){
    expect(run(...flags).status,flags.join(' ')).not.toBe(0);
  }
  expect(existsSync(join(home,'.capsule','history'))).toBeFalse();
  for(const flags of [[],['--local']]){
    const local=run(...flags);
    expect(local.status,local.stderr).toBe(0);
    expect(JSON.parse(local.stdout).sources).toHaveLength(1);
  }
  expect(existsSync(contacted)).toBeFalse();
  const scoped=run('--host','peer','--harness','codex');
  expect(scoped.status,scoped.stderr).toBe(0);
  expect(JSON.parse(scoped.stdout)).toMatchObject({complete:0,sources:[{clients:{}},{clients:{}}]});
  expect(readFileSync(contacted,'utf8').trim()).toBe('peer');
  writeFileSync(contacted,'');
  const selected=run('--host','peer','--host=laptop','--host','PEER');
  expect(selected.status,selected.stderr).toBe(0);
  expect(JSON.parse(selected.stdout)).toMatchObject({status:'complete',complete:3,
    sources:[{source:'local'},{source:'ssh:peer'},{source:'ssh:laptop'}]});
  expect(readFileSync(contacted,'utf8').trim().split('\n').sort()).toEqual(['laptop','peer']);
  writeFileSync(contacted,'');
  expect(run('--pick-hosts','1-2','--list-id',listId).status).toBe(0);
  expect(readFileSync(contacted,'utf8').trim().split('\n').sort()).toEqual(['laptop','peer']);
  writeFileSync(contacted,'');
  const last=JSON.parse(listed.stdout).hosts.length;
  expect(run('--except-hosts','1,3-'+last,'--list-id',listId).status).toBe(0);
  expect(readFileSync(contacted,'utf8').trim()).toBe('laptop');
  const all=run('--all-hosts');
  expect(all.status,all.stderr).toBe(0);
  const receipt=JSON.parse(all.stdout);
  expect(receipt,all.stdout).toMatchObject({status:'partial',complete:3,partial:0});
  const issues=(name:string)=>receipt.sources.find((s:any)=>s.source==='ssh:'+name).issues;
  expect(receipt.webZipSources.deepseek).toBe('https://chat.deepseek.com/');
  expect(issues('denied')).toEqual({authentication:1});
  expect(issues('offline')).toEqual({unreachable:1});
  expect(issues('missing')).toEqual({'runtime-missing':1});
  expect(all.stdout+all.stderr).not.toContain('local only');
  const manifest=readFileSync(join(receipt.directory,'manifest.json'),'utf8');
  expect(manifest+all.stdout+all.stderr).not.toContain('HIDDEN');
  for(const session of JSON.parse(manifest).sessions){
    const content=JSON.parse(readFileSync(join(receipt.directory,session.path),'utf8'));
    expect(content.text=== (session.source==='local'?'local only':body)).toBeTrue();
  }
  expect(existsSync(join(remote,'.local'))).toBeFalse();
  expect(run('--host','-oBad').status).not.toBe(0);
  expect(run('--local','--host','peer').status).not.toBe(0);
  expect(JSON.parse(run('--host','laptop').stdout)).toMatchObject({complete:2,status:'complete'});
  expect(JSON.parse(run('--host','nvm').stdout)).toMatchObject({complete:2,status:'complete'});
  // Only the SSH host has Qoder CLI: the receipt still names the selected remote clients.
  const qoderId='e4000000-bbbb-4ccc-8ddd-000000000001',prompt='user:e4000000-bbbb-4ccc-8ddd-000000000002';
  const project=join(remote,'.qoder','projects','example');
  mkdirSync(project,{recursive:true});
  writeFileSync(join(project,qoderId+'.jsonl'),[
    {type:'runtime-config',sessionId:qoderId},
    {type:'user',sessionId:qoderId,entrypoint:'cli',isSidechain:false,uuid:prompt,parentUuid:null,timestamp:'2026-06-03T04:05:06.100Z',
      humanInput:{text:'remote Qoder',mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:'remote Qoder'}},
    {type:'active-leaf',sessionId:qoderId,leafUuid:prompt,explicit:false},
  ].map(row=>JSON.stringify(row)).join('\n'));
  const remoteQoder=run('--host','laptop','--harness','qodercli');
  expect(remoteQoder.status,remoteQoder.stderr).toBe(0);
  const remoteOnly=JSON.parse(remoteQoder.stdout);
  expect(remoteOnly).toMatchObject({partial:1});
  expect(JSON.parse(readFileSync(join(remoteOnly.directory,'manifest.json'),'utf8')).selected).toEqual(['qoder-cli','qoder-cn-cli']);
  // The host switches its Qoder CLI root: only the root it reports is ever pruned here.
  const qoderTexts=()=>searchHistory(['Qoder'],{role:'user'},join(home,'.capsule')).items.map(({text})=>text).sort();
  const custom=join(root,'qoder-custom'),empty=join(root,'qoder-empty'),qoderRoot=join(root,'qoder-root');
  const file=join(custom,'projects','example',qoderId+'.jsonl');
  const text=readFileSync(join(project,qoderId+'.jsonl'),'utf8').replaceAll('remote Qoder','custom remote Qoder');
  const recallQoder=()=>{
    const result=run('--host','laptop','--harness','qodercli');
    expect(result.status,result.stderr||result.stdout).toBe(0);
  };
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,text);
  writeFileSync(qoderRoot,custom+'\n');
  recallQoder();
  expect(qoderTexts()).toEqual(['custom remote Qoder','remote Qoder']);
  mkdirSync(join(empty,'projects'),{recursive:true});
  writeFileSync(qoderRoot,empty+'\n');
  recallQoder();
  expect(qoderTexts()).toEqual(['custom remote Qoder','remote Qoder']);
  rmSync(qoderRoot);
  recallQoder();
  expect(qoderTexts()).toEqual(['custom remote Qoder','remote Qoder']);
  const legacy=join(root,'old-v1');
  writeFileSync(legacy,Buffer.concat([...historyFrames([])]));
  recallQoder();
  expect(qoderTexts()).toEqual(['custom remote Qoder','remote Qoder']);
  rmSync(legacy);
  writeFileSync(qoderRoot,custom+'\n');
  rmSync(file);
  recallQoder();
  expect(qoderTexts()).toEqual(['remote Qoder']);
  writeFileSync(file,text);
  recallQoder();
  expect(qoderTexts()).toEqual(['custom remote Qoder','remote Qoder']);
  rmSync(custom,{recursive:true});
  recallQoder();
  expect(qoderTexts()).toEqual(['remote Qoder']);
},30000);

test('standalone Node without built-in SQLite still streams file sessions and reports unsupported databases',async()=>{
  log(home,'still visible');
  const segments=join(home,'.dsh','sessions','.segments');
  mkdirSync(segments,{recursive:true});
  writeFileSync(join(segments,'sessions.sqlite'),'');
  const run=spawnSync(node,['--no-experimental-sqlite','--input-type=module','-'],{
    input:readFileSync(join(import.meta.dir,'../lib/history-reader.js')),
    cwd:home,env:{HOME:home,PATH:process.env.PATH},timeout:10000});
  expect(run.status,run.stderr.toString()).toBe(0);
  const rows=[];
  for await(const row of receiveHistory((async function*(){yield run.stdout;})()))rows.push(row);
  expect(rows).toContainEqual({harness:'dsh',reason:'unsupported-database'});
  expect(rows).toContainEqual(expect.objectContaining({harness:'pi',messages:[expect.objectContaining({text:'still visible'})]}));
});

test.skipIf(process.platform==='win32')('the SSH reader rejects an empty home instead of scanning the working directory',()=>{
  log(home,'not a home directory');
  const run=spawnSync(node,['--input-type=module','-'],{
    input:readFileSync(join(import.meta.dir,'../lib/history-reader.js')),
    cwd:home,env:{HOME:'',PATH:process.env.PATH},timeout:10000});
  expect(run.status).not.toBe(0);
  expect(run.stdout.byteLength).toBe(0);
  expect(run.stderr.toString()).toContain('SSH history requires an absolute home directory');
});

test('v1 checked-profile metadata leaves the session frames unchanged and requires a complete stream',async()=>{
  const profile='a'.repeat(64),checked=[['qoder-cli',profile]] as const;
  const bytes=Buffer.concat([...historyFrames([{
    harness:'claude',id:profile,profile,gaps:[],messages:[{id:profile,role:'user',time:null,text:'synthetic Claude'}],
  }],undefined,checked)]);
  const input=(body:Buffer)=>(async function*(){yield body;})();
  const reader=new FrameReader(input(bytes));
  expect(await reader.frame('history')).toMatchObject({version:1,checkedProfiles:checked});
  expect(await reader.frame('begin')).toMatchObject({harness:'claude'});
  const reports:unknown[]=[];
  const report=(profiles:ReadonlyMap<string,string>)=>reports.push([...profiles]);
  const complete=receiveHistory(input(bytes),undefined,report);
  expect(await complete.next()).toMatchObject({done:false,value:{harness:'claude'}});
  expect(reports).toEqual([]);
  expect((await complete.next()).done).toBeTrue();
  expect(reports).toEqual([checked]);
  const truncated=receiveHistory(input(bytes.subarray(0,-1)),undefined,report);
  await truncated.next();
  await expect(truncated.next()).rejects.toThrow();
  expect(reports).toEqual([checked]);
  for(const extra of [{checkedProfiles:[...checked,...checked]}, {device:profile,checkedProfiles:checked}]){
    const stream=Buffer.concat([frameBytes({op:'history',version:1,...extra}),frameBytes({op:'done',count:0})]);
    await expect(receiveHistory(input(stream),'device' in extra?()=>{}:undefined).next()).rejects.toThrow('invalid-stream');
  }
});

test('interrupted or forged SSH sessions are never yielded before a verified end frame',async()=>{
  async function attempt(update:object){
    const frames:Buffer[]=[];
    const id='a'.repeat(64);
    for(const frame of [{op:'history',version:1},{op:'begin',harness:'pi',profile:id,id,gaps:[]},
      {op:'message',id,index:0,role:'user',time:null,size:10,...update}]){
      await writeFrame(bytes=>{frames.push(bytes);},frame);
    }
    const rows=receiveHistory((async function*(){yield* frames;yield Buffer.from('short');})());
    await expect(rows.next()).rejects.toThrow();
  }
  for(const update of [{},{role:'tool'},{size:2**31},{index:9},{id:'../other'}])await attempt(update);
});
