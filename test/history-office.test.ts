import {afterEach,beforeEach,expect,test} from 'bun:test';
import {gunzipSync,gzipSync} from 'node:zlib';
import {historyFrames} from '../src/history/frames.ts';
import {importHistory} from '../src/history/transfer.ts';
import {receiveHistory} from '../src/history/ssh.ts';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,linkSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {DatabaseSync} from '../src/sqlite.ts';
import {historyReaders,localReaders} from '../src/history/clients.ts';
import {withHistory} from '../src/history/collect.ts';
import {digest} from '../src/history/messages.ts';
import {searchHistory} from '../src/history/search.ts';
import {historyStatus} from '../src/history/status.ts';
import {qoderAppDatabase} from '../src/harnesses/qoder/desktop/history.ts';

let home:string,root:string;
beforeEach(()=>{
  root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'office-')));
  home=join(root,'history-home');
  mkdirSync(join(root,'AppData','Roaming'),{recursive:true});
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
function runCli(args:string[],nodeArgs:string[]=[]){
  return spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,[...nodeArgs,join(import.meta.dir,'../lib/cli.js'),...args,'--json'],
    {cwd:root,encoding:'utf8',env:{HOME:root,USERPROFILE:root,APPDATA:join(root,'AppData','Roaming'),CAPSULE_HOME:home,PATH:''}});
}
function run(...args:string[]){return runCli(args);}
function runWithFileFault(args:string[],source:string){
  const hook=join(root,'history-fault.cjs');
  writeFileSync(hook,"const fs=require('node:fs');\n"+source+"\nrequire('node:module').syncBuiltinESMExports();\n");
  return runCli(args,['--require',hook]);
}
function cli(...args:string[]){
  const r=run(...args);
  if(r.status!==0)throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
function write(file:string,rows:unknown[]){
  writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n'));
}
function sql(file:string,statement:string){
  const db=new DatabaseSync(file);
  try{db.exec(statement);}finally{db.close();}
}
const find=(term:string,opts={})=>searchHistory(term?[term]:[],opts,home).items;
const scan=(client:string,...rest:string[])=>cli('recall','--local','--harness',client,...rest);

const qoderId=(n:number)=>'e4000000-bbbb-4ccc-8ddd-'+String(n).padStart(12,'0');
const qoderAskedAt='2026-06-03T04:05:06.100Z',qoderAnsweredAt='2026-06-03T04:05:09.200Z';
function qoderCli(dir:string,version:string,marker:string,source=root){
  const project=join(source,dir,'projects','example');
  mkdirSync(project,{recursive:true});
  const sessionId=qoderId(1),user='user:'+qoderId(2),file=join(project,sessionId+'.jsonl');
  const native={sessionId,version,entrypoint:'cli',isSidechain:false,cwd:'/private/fixture-project'};
  write(file,[{type:'runtime-config',sessionId},
    {...native,type:'user',uuid:user,parentUuid:null,timestamp:qoderAskedAt,
      humanInput:{text:marker,mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:[{type:'text',text:'HIDDEN host text'}]}},
    {...native,type:'assistant',uuid:qoderId(3),parentUuid:user,timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:null,content:[{type:'thinking',thinking:'HIDDEN reasoning'}]}},
    {...native,type:'assistant',uuid:qoderId(4),parentUuid:qoderId(3),timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'reply '+marker}]}},
    {...native,type:'user',uuid:qoderId(5),parentUuid:qoderId(4),timestamp:qoderAnsweredAt,
      message:{role:'user',content:'<command-message>HIDDEN quit</command-message>'}},
    {type:'active-leaf',sessionId,leafUuid:qoderId(5),explicit:false},
  ]);
  return file;
}

function qoderSnapshot(receipt:{directory:string}){
  const {directory}=receipt;
  const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
  const streams=new Map<string,any[]>(manifest.sessions.map((entry:{harness:string,path:string})=>[
    entry.harness,readFileSync(join(directory,entry.path),'utf8').trimEnd().split('\n').map(row=>JSON.parse(row)),
  ]));
  return {manifest,streams};
}

test('qodercli follows the common Recall and export selection without native registration',async()=>{
  expect(run('recall','--help').stdout).not.toContain('--local --harness qoder,qodercli');
  const intl=qoderCli('.qoder','1.2.5','intl marker');
  expect(qoderSnapshot(cli('recall','--harness','qodercli')).manifest).toMatchObject({complete:1,failures:[],selected:['qoder-cli']});
  const indexed=join(root,'indexed-cli.hcapsule'),offline=join(root,'offline');
  expect(cli('recall','export','--harness','qodercli','-o',indexed)).toMatchObject({sessions:1,messages:2});
  expect(await importHistory(indexed,false,offline)).toMatchObject({imported:1});
  const [hit]=searchHistory(['intl marker'],{harness:'qoder-cli',role:'user'},offline).items;
  expect(hit).toMatchObject({text:'intl marker',time:qoderAskedAt});
  expect(readFileSync(join(offline,'history',hit.path),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line))).toMatchObject([
    {role:'user',text:'intl marker',time:qoderAskedAt},
    {role:'assistant',text:'reply intl marker',time:qoderAnsweredAt},
  ]);
  const cn=qoderCli('.qoder-cn','1.2.7','cn marker');
  const before=[readFileSync(intl),readFileSync(cn)];
  buddy();
  for(const flags of [[],['--local'],['--harness','all']]){
    const {manifest,streams}=qoderSnapshot(cli('recall',...flags));
    expect(manifest.selected).toBeUndefined();
    expect([...streams.keys()].filter(name=>name.startsWith('qoder'))).toEqual(['qoder-cli','qoder-cn-cli']);
  }
  for(const args of [['recall','import',intl,'--harness','qodercli'],['sessions','--harness','qodercli']])
    expect(run(...args).status).not.toBe(0);
  const portable=join(root,'all-history.hcapsule'),receiver=join(root,'receiver');
  expect(cli('recall','export','--harness','all','-o',portable)).toMatchObject({sessions:4});
  expect(await importHistory(portable,false,receiver)).toMatchObject({imported:4});
  expect(await importHistory(portable,false,receiver)).toMatchObject({imported:0,duplicates:4});
  expect(searchHistory(['intl marker'],{harness:'qoder-cli',role:'assistant'},receiver).items)
    .toMatchObject([{text:'reply intl marker',time:qoderAnsweredAt}]);
  expect(searchHistory(['cn marker'],{harness:'qoder-cn-cli',role:'assistant'},receiver).items)
    .toMatchObject([{text:'reply cn marker',time:qoderAnsweredAt}]);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:2,partial:0,selected:['qoder-cli','qoder-cn-cli']});
  expect(manifest.sessions[0].id).not.toBe(manifest.sessions[1].id);
  for(const [harness,marker] of [['qoder-cli','intl marker'],['qoder-cn-cli','cn marker']]){
    expect(streams.get(harness)).toMatchObject([
      {role:'user',text:marker,time:qoderAskedAt},
      {role:'assistant',text:'reply '+marker,time:qoderAnsweredAt},
    ]);
  }
  expect(JSON.stringify([manifest,[...streams]])).not.toMatch(/HIDDEN|\/private\/|e4000000-bbbb/);
  expect([readFileSync(intl),readFileSync(cn)]).toEqual(before);
  const cnRows=before[1].toString('utf8').split('\n').map(line=>JSON.parse(line));
  write(cn,cnRows.map(row=>row.entrypoint===undefined?row:{...row,entrypoint:'sdk'}));
  const fresh=qoderSnapshot(scan('qodercli'));
  expect(fresh.manifest.status).toBe('partial');
  expect(fresh.manifest.failures).toMatchObject([{harness:'qoder-cn-cli',reason:'unreadable-session'}]);
  expect([...fresh.streams.keys()]).toEqual(['qoder-cli']);
  writeFileSync(cn,before[1]);
  writeFileSync(intl,before[0].toString('utf8')+'\n'+JSON.stringify({type:'active-leaf',sessionId:qoderId(1),leafUuid:'user:'+qoderId(2),explicit:true}));
  expect([...qoderSnapshot(scan('qodercli')).streams.keys()]).toEqual(['qoder-cn-cli']);
});

test('Qoder archives round-trip imported second-based timestamps',async()=>{
  const input=join(root,'qoder-seconds.hcapsule'),seconds=Math.floor(Date.parse(qoderAskedAt)/1000);
  const text='Synthetic imported question',harness='qoder-cli',time=new Date(seconds*1000).toISOString();
  writeFileSync(input,gzipSync(Buffer.concat([...historyFrames([{
    harness,id:digest('session'),profile:digest('account'),gaps:[],
    messages:[{id:digest('message'),role:'user',time:seconds,text}],
  }],digest('source device'))])));
  expect(await importHistory(input,false,home)).toMatchObject({imported:1});
  expect(find(text,{harness})).toMatchObject([{time}]);
  for(const [name,flags] of [['default',[]],['all',['--harness','all']],['selected',['--harness','qodercli']]] as const){
    const archive=join(root,name+'.hcapsule'),receiver=join(root,name+'-receiver');
    expect(cli('recall','export',...flags,'-o',archive)).toMatchObject({sessions:1,messages:1});
    expect(await importHistory(archive,false,receiver)).toMatchObject({imported:1});
    const [hit]=searchHistory([text],{harness},receiver).items;
    expect(hit).toMatchObject({text,time});
    expect(JSON.parse(readFileSync(join(receiver,'history',hit.path),'utf8')).time).toBe(seconds);
  }
});

for(const fault of [false,true])test(fault?'rollback attempts remaining files and preserves the original export error':
  'a failed indexed export leaves the previous history files matching their index',async()=>{
  const pi=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(pi,{recursive:true});
  const ids=['one','two'];
  const record=(id:string,text:string)=>write(join(pi,id+'.jsonl'),[{type:'session',version:3,id,cwd:root},
    {type:'message',id:'a',message:{role:'user',content:text+' '+id}}]);
  for(const id of ids)record(id,'previous Pi fixture');
  scan(localReaders.join(','));
  const previous=find('previous Pi fixture').map(item=>{
    const path=join(home,'history',item.path);
    return {path,text:item.text,bytes:readFileSync(path)};
  });
  expect(previous).toHaveLength(2);
  const profile=digest('qoder-cli',join(root,'.qoder')),input=join(root,'peer-version.hcapsule');
  writeFileSync(input,gzipSync(Buffer.concat([...historyFrames([{
    harness:'qoder-cli',id:digest(profile,qoderId(1)),profile,gaps:[],
    messages:[{id:digest('imported message'),role:'user',time:qoderAskedAt,text:'imported version'}],
  }],digest('source device'))])));
  expect(await importHistory(input,false,home)).toMatchObject({imported:1});
  qoderCli('.qoder','1.2.5','local version');
  for(const id of ids)record(id,'updated Pi fixture');
  const archive=join(root,'conflict.hcapsule'),args=['recall','export','--index','-o',archive];
  const marker=join(root,'failed-restore.json');
  const result=fault?runWithFileFault(args,`
    const rename=fs.renameSync;
    let failed=false;
    fs.renameSync=(from,to)=>{
      if(!failed && from.endsWith('.prev')){
        failed=true;
        fs.writeFileSync(${JSON.stringify(marker)},JSON.stringify({from,to}));
        throw new Error('Injected restore failure');
      }
      rename(from,to);
    };
  `):runCli(args);
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('Multiple versions of one office session');
  expect(existsSync(archive)).toBe(false);
  if(fault){
    expect(result.stderr).toContain('Could not restore 1 history file');
    const {from,to}=JSON.parse(readFileSync(marker,'utf8'));
    expect(previous.some(entry=>entry.path===to)).toBeTrue();
    expect(result.stderr).toContain(JSON.stringify(to+' (backup: '+from+')').slice(1,-1));
    expect(result.stderr).toContain('Save any listed .prev backups first');
    expect(result.stderr).toContain('cap recall --local for local history');
    for(const item of previous)expect(readFileSync(item.path===to?from:item.path)).toEqual(item.bytes);
  }else{
    expect(find('updated Pi fixture')).toEqual([]);
    expect(find('previous Pi fixture').map(row=>row.text).sort()).toEqual(previous.map(row=>row.text).sort());
  }
});

for(const fault of [undefined,'backup','rename'] as const)test(fault?`a failed ${fault} keeps the published history file`:
  'a changed session remains readable until its replacement is ready',()=>{
  qoderCli('.qoder','1.2.5','previous Qoder version');
  const receipt=scan('qodercli');
  const path=join(receipt.directory,qoderSnapshot(receipt).manifest.sessions[0].path);
  const previous=readFileSync(path,'utf8'),marker=join(root,'checked-replacement');
  qoderCli('.qoder','1.2.5','updated Qoder version');
  const result=runWithFileFault(['recall','--local','--harness','qodercli'],`
    const assert=require('node:assert/strict');
    const {dirname,join}=require('node:path');
    const target=${JSON.stringify(path)},previous=${JSON.stringify(previous)},marker=${JSON.stringify(marker)};
    const fault=${JSON.stringify(fault??'')};
    const open=fs.openSync,write=fs.writeFileSync,rename=fs.renameSync;
    let backupFd;
    fs.openSync=(path,flags,...args)=>{
      const fd=open(path,flags,...args);
      if(flags==='wx' && String(path).endsWith('.prev'))backupFd=fd;
      return fd;
    };
    fs.writeFileSync=(file,body,...args)=>{
      if(fault==='backup' && typeof file==='number' && file===backupFd){
        assert.equal(fs.readFileSync(target,'utf8'),previous);
        write(file,body.subarray(0,1),...args);
        write(marker,'backup');
        throw new Error('Injected backup failure');
      }
      write(file,body,...args);
    };
    fs.renameSync=(from,to)=>{
      if(to===target && from.endsWith('.tmp')){
        assert.equal(fs.readFileSync(target,'utf8'),previous);
        const backups=fs.readdirSync(dirname(target)).filter(name=>name.endsWith('.prev'));
        assert.equal(backups.length,1);
        const backup=join(dirname(target),backups[0]),state=fs.statSync(backup);
        assert.equal(fs.statSync(target).nlink,1);
        assert.equal(state.nlink,1);
        if(process.platform!=='win32')assert.equal(state.mode&0o777,0o600);
        assert.equal(fs.readFileSync(backup,'utf8'),previous);
        write(marker,'rename');
        if(fault==='rename')throw new Error('Injected rename failure');
      }
      rename(from,to);
    };
  `);
  if(fault){
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(`Injected ${fault} failure`);
    expect(readFileSync(path,'utf8')).toBe(previous);
  }else expect(result.status,result.stderr).toBe(0);
  expect(readFileSync(marker,'utf8')).toBe(fault??'rename');
  expect(readdirSync(dirname(path))).toEqual([basename(path)]);
  expect(find(fault?'previous Qoder version':'updated Qoder version',{role:'user'})).toHaveLength(1);
});

for(const committed of [false,true])test(`Recall reconciles backups left by a worker stopped ${committed?'after':'before'} commit`,()=>{
  qoderCli('.qoder','1.2.5','previous Qoder version');
  const receipt=scan('qodercli');
  const path=join(receipt.directory,qoderSnapshot(receipt).manifest.sessions[0].path);
  const previous=readFileSync(path),hook=join(root,'pause-recall-worker.cjs');
  const stopAt=committed?join(receipt.directory,'manifest.json'):path;
  writeFileSync(hook,`
    const fs=require('node:fs'),rename=fs.renameSync;
    const {parentPort}=require('node:worker_threads');
    fs.renameSync=(from,to)=>{
      rename(from,to);
      if(to===${JSON.stringify(stopAt)} && from.endsWith('.tmp')){
        parentPort.postMessage({paused:true});
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5000);
      }
    };
    require('node:module').syncBuiltinESMExports();
  `);
  qoderCli('.qoder','1.2.5','updated Qoder version');
  const worker=join(import.meta.dir,'../lib/recall-worker.js');
  const stopped=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,['--input-type=module','-e',`
    import {pathToFileURL} from 'node:url';
    import {Worker} from 'node:worker_threads';
    const worker=new Worker(pathToFileURL(${JSON.stringify(worker)}),{
      execArgv:['--require',${JSON.stringify(hook)}],
      workerData:{selection:[],filter:[],office:{clients:['qoder-cli'],ifInstalled:['qoder-cli']}},
    });
    let timer;
    try{
      await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(new Error('Recall never reached the stop point')),6000);
        worker.once('error',reject);
        worker.once('exit',code=>reject(new Error('Recall exited before it was stopped: '+code)));
        worker.on('message',message=>{if(message.paused)resolve();});
      });
    }finally{clearTimeout(timer);await worker.terminate();}
  `],{cwd:root,encoding:'utf8',timeout:18000,
    env:{HOME:root,USERPROFILE:root,APPDATA:join(root,'AppData','Roaming'),CAPSULE_HOME:home,PATH:''}});
  expect(stopped.status,stopped.stderr||String(stopped.error??'')).toBe(0);
  const backups=()=>readdirSync(dirname(path)).filter(name=>name.endsWith('.prev'));
  expect(backups()).toHaveLength(1);
  expect(readFileSync(join(dirname(path),backups()[0]))).toEqual(previous);
  const updated=readFileSync(path); expect(updated).not.toEqual(previous);
  writeFileSync(path+'.'+randomUUID()+'.prev','unverified copy');
  const linked=path+'.'+randomUUID()+'.prev',other=join(root,'other');
  writeFileSync(other,'not a backup');linkSync(other,linked);
  // A scan that does not reread Qoder must still reconcile the interrupted write.
  expect(scan('pi')).toMatchObject({status:'complete',complete:0});
  expect(readFileSync(path)).toEqual(committed?updated:previous);
  expect(backups()).toEqual([basename(linked)]);
  expect(readFileSync(linked,'utf8')).toBe('not a backup');
  expect(find(committed?'updated Qoder version':'previous Qoder version',{role:'user'})).toHaveLength(1);
},25000);

test('Recall leaves unverified backups and their transcripts untouched',()=>{
  qoderCli('.qoder','1.2.5','previous Qoder version');
  const receipt=scan('qodercli');
  const path=join(receipt.directory,qoderSnapshot(receipt).manifest.sessions[0].path);
  const suffix='.'+randomUUID()+'.prev';
  const unindexed=join(dirname(path),'0'.repeat(64)+'.jsonl');
  writeFileSync(path,'published pathname has unverified bytes');
  writeFileSync(path+suffix,'no matching previous version');
  writeFileSync(unindexed,'no index entry');
  writeFileSync(unindexed+suffix,'unverified unindexed backup');
  expect(scan('pi')).toMatchObject({status:'complete',complete:0});
  expect(readFileSync(path,'utf8')).toBe('published pathname has unverified bytes');
  expect(readFileSync(path+suffix,'utf8')).toBe('no matching previous version');
  expect(readFileSync(unindexed,'utf8')).toBe('no index entry');
  expect(readFileSync(unindexed+suffix,'utf8')).toBe('unverified unindexed backup');
});

test('a backup cleanup failure keeps the committed archive and index',async()=>{
  qoderCli('.qoder','1.2.5','previous Qoder version');
  scan('qodercli');
  qoderCli('.qoder','1.2.5','updated Qoder version');
  const archive=join(root,'committed.hcapsule');
  const result=runWithFileFault(['recall','export','--index','--harness','qodercli','-o',archive],`
    const unlink=fs.unlinkSync;
    fs.unlinkSync=path=>{
      if(path.endsWith('.prev'))throw new Error('Injected backup cleanup failure');
      unlink(path);
    };
  `);
  expect(result.status,result.stderr).toBe(0);
  expect(result.stderr).toContain('Could not remove 1 history backup file');
  expect(JSON.parse(result.stdout)).toMatchObject({sessions:1,messages:2});
  expect(find('updated Qoder version',{role:'user'})).toMatchObject([{text:'updated Qoder version'}]);
  expect(await importHistory(archive,false,join(root,'receiver'))).toMatchObject({imported:1,messages:2});
});

test('failed history writes settle their files before releasing the writer lock',async()=>{
  const original=new Error('Failed write');
  let settled=false;
  await expect(withHistory(home,async()=>{throw original;},failure=>{
    expect(failure).toBe(original);
    const other=new DatabaseSync(join(home,'history','.capsule-history'));
    try{expect(()=>other.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE')).toThrow(/locked|busy/i);}
    finally{other.close();}
    settled=true;
  })).rejects.toThrow('Failed write');
  expect(settled).toBeTrue();
  await expect(withHistory(home,async()=>true)).resolves.toBeTrue();
});

test('a collection whose receipt cannot be written keeps the published index and its files',()=>{
  qoderCli('.qoder','1.2.5','previous Qoder version');
  scan('qodercli');
  qoderCli('.qoder','1.2.5','updated Qoder version');
  const manifest=join(home,'history','manifest.json');
  rmSync(manifest);mkdirSync(manifest);
  expect(()=>scan('qodercli')).toThrow();
  expect(find('updated Qoder version',{role:'user'})).toMatchObject([{text:'updated Qoder version'}]);
  expect(find('previous Qoder version',{role:'user'})).toEqual([]);
  expect(run('history','updated Qoder version').status).toBe(0);
});

test.skipIf(process.platform==='win32')('export refuses an empty HOME instead of dropping desktop clients silently',()=>{
  qoderCli('.qoder','1.2.5','intl marker');
  const archive=join(root,'empty-home.hcapsule');
  const failed=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,[join(import.meta.dir,'../lib/cli.js'),
    'recall','export','--index','-o',archive,'--json'],
    {cwd:root,encoding:'utf8',env:{HOME:'',USERPROFILE:root,APPDATA:join(root,'AppData','Roaming'),CAPSULE_HOME:home,PATH:''}});
  expect(failed.status).not.toBe(0);
  expect(failed.stderr).toContain('Set HOME to an absolute path');
  expect(existsSync(archive)).toBe(false);
});

test('Qoder refresh isolates unreadable sources and prunes confirmed absences',()=>{
  const file=qoderCli('.qoder','1.2.7','previous Qoder'),rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const projects=join(root,'.qoder','projects'),pi=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(pi,{recursive:true});
  function record(name:string,text:string){
    const path=join(pi,name+'.jsonl');
    write(path,[{type:'session',version:3,id:name,cwd:root},
      {type:'message',id:'a',message:{role:'user',content:text}}]);
    return path;
  }
  const full=()=>scan(localReaders.join(','));
  const old=record('old','first Pi fixture');
  full();
  expect(find('previous Qoder')).not.toEqual([]);
  expect(find('first Pi fixture')).not.toEqual([]);

  rmSync(old);
  const second=record('second','second Pi fixture');
  write(file,[rows[0],{...rows[4],parentUuid:null},rows[5]]);
  expect(full()).toMatchObject({status:'complete',sources:[{issues:{}}]});
  expect(find('first Pi fixture')).toEqual([]);
  expect(find('previous Qoder')).toEqual([]);

  write(file,rows);
  scan('qodercli');
  rmSync(second);
  record('third','third Pi fixture');
  renameSync(projects,join(root,'.qoder','offline'));
  writeFileSync(projects,'not a directory');
  expect(full()).toMatchObject({status:'partial',sources:[{issues:{'unreadable-source':1}}]});
  expect(find('second Pi fixture')).toEqual([]);
  expect(find('previous Qoder')).not.toEqual([]);

  rmSync(projects);
  expect(full()).toMatchObject({status:'complete',sources:[{issues:{}}]});
  expect(find('previous Qoder')).toEqual([]);
  expect(find('third Pi fixture')).not.toEqual([]);
});

for(const installed of [false,true])test(`indexed export refreshes Qoder when ${installed?'present':'absent'}`,async()=>{
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  write(join(project,'pi.jsonl'),[{type:'session',version:3,id:'pi',cwd:root},
    {type:'message',id:'a',message:{role:'user',content:'portable Pi'}}]);
  if(installed)qoderCli('.qoder','1.2.7','Qoder before export');
  scan(localReaders.join(','));
  expect(historyStatus(home)).toMatchObject({status:'current',needsRecall:false});
  if(installed)qoderCli('.qoder','1.2.7','Qoder after export');
  const archive=join(root,'fixture.hcapsule'),receiver=join(root,'receiver');
  const sessions=installed?2:1;
  expect(cli('recall','export','--index','-o',archive)).toMatchObject({sessions,history:{status:'complete'}});
  expect(historyStatus(home)).toMatchObject({status:'current',needsRecall:false});
  expect(find('Qoder before export')).toEqual([]);
  expect(await importHistory(archive,false,receiver)).toMatchObject({imported:sessions});
  const lookup={harness:'qoder-cli',role:'user'} as const;
  expect(searchHistory(['Qoder after export'],lookup,receiver).items).toHaveLength(installed?1:0);
  if(installed){
    expect(find('Qoder after export',lookup)).toMatchObject([{time:qoderAskedAt}]);
    const projects=join(root,'.qoder','projects');
    renameSync(projects,join(root,'.qoder','offline'));
    writeFileSync(projects,'not a directory');
    expect(cli('recall','export','--index','-o',join(root,'unavailable.hcapsule'))).toMatchObject({
      sessions:1,skipped:1,history:{status:'partial',sources:[{issues:{'unreadable-source':1}}]},
    });
    expect(find('Qoder after export',lookup)).toMatchObject([{retained:true}]);
    rmSync(projects);
    cli('recall','export','--index','-o',join(root,'after-removal.hcapsule'));
    expect(historyStatus(home)).toMatchObject({status:'current',needsRecall:false});
    expect(find('',{harness:'qoder-cli'})).toEqual([]);
  }
});

test('switching the Qoder CLI configuration root keeps other roots indexed and retires a removed root',()=>{
  const custom=join(root,'custom'),node=process.env.CAPSULE_NODE24??Bun.which('node')!;
  const ok=(config:string|undefined,...args:string[])=>{
    const r=spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:root,encoding:'utf8',
      env:{HOME:root,USERPROFILE:root,APPDATA:join(root,'AppData','Roaming'),CAPSULE_HOME:home,PATH:'',
        ...(config===undefined?{}:{QODER_CONFIG_DIR:config})}});
    expect(r.status,r.stderr).toBe(0);
    return JSON.parse(r.stdout);
  };
  const pi=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(pi,{recursive:true});
  write(join(pi,'old.jsonl'),[{type:'session',version:3,id:'old',cwd:root},{type:'message',id:'a',message:{role:'user',content:'Pi fixture'}}]);
  qoderCli('.qoder','1.2.5','custom root session',custom);
  ok(join(custom,'.qoder'),'recall','--local','--harness','qodercli');
  expect(find('custom root session',{role:'user'})).toHaveLength(1);
  // The default root was checked and found absent; the custom root was not checked.
  ok(undefined,'recall','--local','--harness','qodercli');
  expect(find('custom root session',{role:'user'})).toHaveLength(1);
  ok(undefined,'recall','export','--index','-o',join(root,'default-root.hcapsule'));
  expect(find('custom root session',{role:'user'})).toHaveLength(1);
  qoderCli('.qoder','1.2.5','default root session');
  ok(undefined,'recall','--local','--harness','qodercli');
  expect(find('root session',{role:'user'})).toHaveLength(2);
  // Removing a scanned root retires its own entries only.
  rmSync(custom,{recursive:true});
  ok(join(custom,'.qoder'),'recall','--local','--harness','qodercli');
  expect(find('custom root session',{role:'user'})).toEqual([]);
  expect(find('default root session',{role:'user'})).toHaveLength(1);
});

test('an indexed export without Qoder leaves the history scoped',()=>{
  const pi=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(pi,{recursive:true});
  write(join(pi,'old.jsonl'),[{type:'session',version:3,id:'old',cwd:root},{type:'message',id:'a',message:{role:'user',content:'Pi fixture'}}]);
  const others=localReaders.filter(reader=>reader!=='qoder' && reader!=='qodercli').join(',');
  const archive=join(root,'others.hcapsule');
  expect(cli('recall','export','--index','--harness',others,'-o',archive)).toMatchObject({sessions:1});
  expect(historyStatus(home)).toMatchObject({status:'scoped',needsRecall:true});
  cli('recall','export','--index','--harness',others+',qoder,qodercli','-o',join(root,'with-qoder.hcapsule'));
  expect(historyStatus(home)).toMatchObject({status:'current',needsRecall:false});
});

test('Qoder CLI preserves path-prefixed prompts and excludes command records',()=>{
  const file=qoderCli('.qoder','1.2.7','fixture prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const prompt='/tmp/example fails to build; diagnose it',user='user:'+qoderId(6);
  write(file,[...rows,
    {...rows[1],uuid:user,parentUuid:qoderId(5),humanInput:{mode:'prompt',text:prompt}},
    {...rows[3],uuid:qoderId(7),parentUuid:user,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'fixture path reply'}]}},
  ]);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:1,partial:0,sessions:[{gaps:[]}]});
  expect(streams.get('qoder-cli')?.map(({role,text})=>[role,text])).toEqual([
    ['user','fixture prompt'],['assistant','reply fixture prompt'],['user',prompt],['assistant','fixture path reply'],
  ]);
});

test('Qoder CLI preserves supported epoch strings in annual history',()=>{
  const file=qoderCli('.qoder','1.2.7','fixture prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const seconds=Math.floor(Date.parse(qoderAskedAt)/1000),milliseconds=Date.parse(qoderAnsweredAt);
  rows[1].timestamp=String(seconds);
  rows[3].timestamp=String(milliseconds);
  write(file,rows);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:1,partial:0,sessions:[{gaps:[]}]});
  expect(streams.get('qoder-cli')?.map(row=>row.time)).toEqual([seconds*1000,milliseconds]);
  expect(cli('history','--status','--year','2026').annual.clients['qoder-cli']).toEqual({sessions:1,messages:2,user:1,assistant:1});

  rows[1].timestamp='invalid timestamp';
  write(file,rows);
  const partial=qoderSnapshot(scan('qodercli'));
  expect(partial.manifest).toMatchObject({complete:0,partial:1,sessions:[{gaps:['incomplete-log']}]});
  expect(partial.streams.get('qoder-cli')?.map(row=>row.time)).toEqual([null,milliseconds]);
});

test('Qoder-inclusive local scans keep the selected scope when it matches the default count',()=>{
  qoderCli('.qoder','1.2.7','intl marker');
  qoderCli('.qoder-cn','1.2.7','cn marker');
  legacy();
  const {manifest}=qoderSnapshot(scan([...historyReaders,'workbuddy','qodercli'].join(',')));
  expect(manifest.selected).toEqual([...historyReaders,'workbuddy','qoder-cli','qoder-cn-cli']);
  expect(manifest.sessions.map((session:{harness:string})=>session.harness)).toEqual(['qoder-cli','qoder-cn-cli']);
  expect(cli('history','--status')).toMatchObject({status:'scoped',needsRecall:true});

  const full=qoderSnapshot(cli('recall','--local')).manifest;
  expect(full.selected).toBeUndefined();
  expect(full.sessions.map((session:{harness:string})=>session.harness)).toEqual(['qwenwork','qoder-cli','qoder-cn-cli']);
  expect(cli('history','--status')).toMatchObject({status:'current',needsRecall:false});
});

test('Qoder CLI follows one chain across a version upgrade',()=>{
  const file=qoderCli('.qoder','1.1.69','before upgrade');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const sessionId=qoderId(1),user='user:'+qoderId(6);
  const native={sessionId,version:'1.2.7',entrypoint:'cli',isSidechain:false};
  const asked='2026-07-02T08:00:10.012Z',answered='2026-07-02T08:00:11.345Z';
  write(file,[{type:'active-leaf',sessionId,leafUuid:null,explicit:false},...rows,
    {...native,type:'user',uuid:user,parentUuid:qoderId(5),timestamp:asked,
      humanInput:{text:'after upgrade',mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:'HIDDEN injected context'}},
    {...native,type:'user',uuid:qoderId(7),parentUuid:user,timestamp:answered,
      message:{role:'user',content:[{type:'tool_result',content:'HIDDEN tool payload'}]}},
    {...native,type:'assistant',uuid:qoderId(8),parentUuid:qoderId(7),timestamp:answered,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'reply after upgrade'}]}},
    {type:'active-leaf',sessionId,leafUuid:qoderId(8),explicit:false},
  ]);
  const before=readFileSync(file);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:1,partial:0,failures:[]});
  expect(streams.get('qoder-cli')).toMatchObject([
    {role:'user',text:'before upgrade',time:qoderAskedAt},
    {role:'assistant',text:'reply before upgrade',time:qoderAnsweredAt},
    {role:'user',text:'after upgrade',time:asked},
    {role:'assistant',text:'reply after upgrade',time:answered},
  ]);
  expect(readFileSync(file)).toEqual(before);
});

test('Qoder CLI follows a confirmed branch without counting siblings or retry notices',()=>{
  const file=qoderCli('.qoder','1.2.7','base prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const sessionId=qoderId(1),native={sessionId,entrypoint:'cli',isSidechain:false};
  const older='user:'+qoderId(6),current='user:'+qoderId(8);
  const asked='2026-08-02T08:10:00.100Z',answered='2026-08-02T08:10:02.200Z';
  const fork=[...rows,
    {...native,type:'user',uuid:older,parentUuid:qoderId(5),timestamp:qoderAskedAt,
      humanInput:{mode:'prompt',text:'previous branch prompt'},origin:{kind:'human'},message:{role:'user'}},
    {...native,type:'assistant',uuid:qoderId(7),parentUuid:older,timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'previous branch reply'}]}},
    {type:'active-leaf',sessionId,leafUuid:qoderId(7),explicit:false},
    {...native,type:'user',uuid:current,parentUuid:qoderId(4),timestamp:asked,
      humanInput:{mode:'prompt',text:'current prompt'},origin:{kind:'human'},message:{role:'user'}},
    {...native,type:'system',subtype:'api_retry',uuid:qoderId(9),parentUuid:current,timestamp:asked,
      content:'HIDDEN retry notice'},
    {...native,type:'assistant',uuid:qoderId(10),parentUuid:qoderId(9),timestamp:answered,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'current reply'}]}},
  ];
  const leaf={type:'active-leaf',sessionId,leafUuid:qoderId(10),explicit:false};
  const base=[{role:'user',text:'base prompt',time:qoderAskedAt},
    {role:'assistant',text:'reply base prompt',time:qoderAnsweredAt}];
  write(file,[...fork,leaf]);
  const confirmed=qoderSnapshot(scan('qodercli'));
  expect(confirmed.manifest).toMatchObject({complete:1,partial:0,failures:[]});
  expect(confirmed.streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
    ...base,{role:'user',text:'current prompt',time:asked},{role:'assistant',text:'current reply',time:answered},
  ]);
  write(file,fork);
  const unconfirmed=qoderSnapshot(scan('qodercli'));
  expect(unconfirmed.manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:['unsupported']}]});
  expect(unconfirmed.streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
    ...base,{role:'user',text:'previous branch prompt',time:qoderAskedAt},
    {role:'assistant',text:'previous branch reply',time:qoderAnsweredAt},
  ]);
  write(file,[...fork.map(row=>row.uuid===older?{...row,message:{role:'assistant'}}:row),leaf]);
  const invalid=run('recall','--local','--harness','qodercli');
  expect(invalid.status).toBe(1);
  const rejected=qoderSnapshot(JSON.parse(invalid.stdout));
  expect(rejected.manifest.failures).toMatchObject([{harness:'qoder-cli',reason:'unreadable-session'}]);
  expect(rejected.streams.size).toBe(0);
});

test('Qoder CLI only keeps the common prefix of unconfirmed forks',()=>{
  const file=qoderCli('.qoder','1.2.7','common prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false};
  const turn=(n:number,parentUuid:string,text:string)=>[
    {...native,type:'user',uuid:qoderId(n),parentUuid,timestamp:qoderAskedAt,
      humanInput:{mode:'prompt',text},origin:{kind:'human'},message:{role:'user'}},
    {...native,type:'assistant',uuid:qoderId(n+1),parentUuid:qoderId(n),timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'HIDDEN branch reply'}]}},
  ];
  write(file,[...rows.slice(0,4),
    ...turn(6,qoderId(4),'HIDDEN earlier branch'),
    ...turn(8,qoderId(7),'HIDDEN previous tail'),
    ...turn(10,qoderId(7),'HIDDEN first fork'),
    ...turn(12,qoderId(4),'HIDDEN earlier fork'),
    ...turn(14,qoderId(11),'HIDDEN deeper fork'),
  ]);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:['unsupported']}]});
  expect(streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
    {role:'user',text:'common prompt',time:qoderAskedAt},
    {role:'assistant',text:'reply common prompt',time:qoderAnsweredAt},
  ]);
});

test('Qoder CLI keeps the verified prefix without joining a missing parent or copied context',()=>{
  const file=qoderCli('.qoder','1.2.7','base prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false};
  const hidden={...native,type:'user',uuid:'user:'+qoderId(6),timestamp:qoderAskedAt,
    humanInput:{mode:'prompt',text:'HIDDEN unverified prompt'},origin:{kind:'human'},message:{role:'user'}};
  for(const [tail,gap] of [
    [[{...hidden,parentUuid:qoderId(99)}],'missing-parent'],
    [[{...hidden,parentUuid:qoderId(5),isCompactionPrefix:true}],'unsupported'],
    [[{...native,type:'system',subtype:'compact_boundary',uuid:qoderId(7),parentUuid:null,logicalParentUuid:qoderId(5)},
      {...hidden,parentUuid:qoderId(7),isCompactSummary:true,isCompactionPrefix:true}],'unsupported'],
  ] as const){
    write(file,[...rows,...tail]);
    const {manifest,streams}=qoderSnapshot(scan('qodercli'));
    expect(manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:[gap]}]});
    expect(streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
      {role:'user',text:'base prompt',time:qoderAskedAt},
      {role:'assistant',text:'reply base prompt',time:qoderAnsweredAt},
    ]);
  }
  write(file,[...rows,{...hidden,parentUuid:qoderId(99)},
    {type:'active-leaf',sessionId:native.sessionId,leafUuid:'user:'+qoderId(2),explicit:true,rewound:true}]);
  const rewound=run('recall','--local','--harness','qodercli');
  expect(rewound.status).toBe(1);
  const rejected=qoderSnapshot(JSON.parse(rewound.stdout));
  expect(rejected.manifest.failures).toMatchObject([{harness:'qoder-cli',reason:'unreadable-session'}]);
  expect(rejected.streams.size).toBe(0);
});

test('Qoder CLI respects a recorded rewind only to a known node',()=>{
  const file=qoderCli('.qoder','1.2.7','first prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false};
  const later=[...rows,
    {...native,type:'user',uuid:'user:'+qoderId(6),parentUuid:qoderId(5),timestamp:qoderAskedAt,
      humanInput:{mode:'prompt',text:'HIDDEN discarded prompt'},origin:{kind:'human'},message:{role:'user'}},
    {...native,type:'assistant',uuid:qoderId(7),parentUuid:'user:'+qoderId(6),timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'HIDDEN discarded reply'}]}},
  ];
  const rewind={type:'active-leaf',sessionId:native.sessionId,leafUuid:qoderId(4),explicit:true,rewound:true};
  write(file,[...later,rewind]);
  const result=qoderSnapshot(scan('qodercli'));
  expect(result.manifest).toMatchObject({complete:1,partial:0,failures:[]});
  expect(result.streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
    {role:'user',text:'first prompt',time:qoderAskedAt},
    {role:'assistant',text:'reply first prompt',time:qoderAnsweredAt},
  ]);
  write(file,[...later,{...rewind,leafUuid:qoderId(99)}]);
  const unknown=run('recall','--local','--harness','qodercli');
  expect(unknown.status).toBe(1);
  expect(qoderSnapshot(JSON.parse(unknown.stdout)).streams.size).toBe(0);
});

test('Qoder CLI joins completed reply fragments with a verified response identity',()=>{
  const file=qoderCli('.qoder','1.1.69','fixture prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false};
  const tool={...native,type:'user',uuid:qoderId(3),parentUuid:rows[1].uuid,timestamp:qoderAskedAt,
    message:{role:'user',content:[{type:'tool_result',tool_use_id:'older-tool',content:'HIDDEN tool data'}]}};
  const assistant=(n:number,parentUuid:string,stop_reason:string|null,content:unknown[],group?:string)=>({...native,
    type:'assistant',uuid:qoderId(n),parentUuid,responseGroupId:group,
    timestamp:stop_reason===null?qoderAskedAt:qoderAnsweredAt,
    message:{id:'fixture-message',role:'assistant',stop_reason,content}});
  for(const group of ['fixture-response-group',undefined]){
    write(file,[...rows.slice(0,2),tool,
      assistant(4,qoderId(3),null,[{type:'text',text:'First '},{type:'thinking',thinking:'HIDDEN reasoning'}],group),
      assistant(5,qoderId(4),null,[{type:'text',text:'and second.'}],group),
      assistant(6,qoderId(5),'end_turn',[{type:'redacted_thinking',data:'HIDDEN trailer'}],group),
    ]);
    const before=readFileSync(file);
    const {manifest,streams}=qoderSnapshot(scan('qodercli'));
    expect(manifest).toMatchObject({complete:1,partial:0,failures:[]});
    expect(streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
      {role:'user',text:'fixture prompt',time:qoderAskedAt},
      {role:'assistant',text:'First and second.',time:qoderAnsweredAt},
    ]);
    expect(readFileSync(file)).toEqual(before);
  }
});

test('Qoder CLI does not join fragments across tool results, retries, or conflicting identities',()=>{
  const file=qoderCli('.qoder','1.1.69','fixture prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false,timestamp:qoderAnsweredAt};
  const prompt=rows[1].uuid;
  const chunk={...native,type:'assistant',uuid:qoderId(6),parentUuid:prompt,responseGroupId:'response-a',
    message:{id:'fixture-message',role:'assistant',stop_reason:null,content:[{type:'text',text:'HIDDEN unfinished text'}]}};
  const final={...chunk,uuid:qoderId(7),parentUuid:chunk.uuid,
    message:{...chunk.message,stop_reason:'end_turn',content:[{type:'thinking',thinking:'HIDDEN trailer'}]}};
  const tool={...native,type:'user',uuid:qoderId(8),parentUuid:chunk.uuid,
    message:{role:'user',content:[{type:'tool_result',content:'HIDDEN tool phase'}]}};
  const retry={...native,type:'system',subtype:'api_retry',uuid:qoderId(8),parentUuid:chunk.uuid};
  const earlierCall={...chunk,uuid:qoderId(8),responseGroupId:undefined,
    message:{...chunk.message,stop_reason:'tool_use',content:[{type:'tool_use',id:'fixture-tool'}]}};
  for(const tail of [[chunk], [chunk,{...final,responseGroupId:'response-b'}],
    [chunk,{...final,message:{...final.message,id:'other-message'}}],
    [chunk,tool,{...final,parentUuid:tool.uuid}], [chunk,{...tool,isMeta:true},{...final,parentUuid:tool.uuid}],
    [chunk,retry,{...final,parentUuid:retry.uuid}],
    [earlierCall,{...tool,uuid:qoderId(9),parentUuid:earlierCall.uuid},
      {...chunk,parentUuid:qoderId(9),responseGroupId:undefined},{...final,responseGroupId:undefined}]] ){
    write(file,[...rows.slice(0,2),...tail]);
    const {manifest,streams}=qoderSnapshot(scan('qodercli'));
    expect(manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:['incomplete-log']}]});
    expect(streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
      {role:'user',text:'fixture prompt',time:qoderAskedAt},
    ]);
  }
});

test('Qoder CLI reads the known older visible-text structure without permissionMode',()=>{
  const file=qoderCli('.qoder','1.1.16','unused fixture prompt');
  const sessionId=qoderId(1);
  for(const version of ['1.1.16','1.0.14']){
    const native={sessionId,version,entrypoint:'cli',userType:'external',isSidechain:false};
    write(file,[
      {...native,type:'user',uuid:qoderId(2),parentUuid:null,timestamp:qoderAskedAt,
        message:{role:'user',content:[{type:'text',text:'<system-reminder>HIDDEN injected context'},
          {type:'text',text:'HIDDEN continuation</system-reminder>\nlegacy question'},
          {type:'text',text:'<local-command-stdout>HIDDEN command output</local-command-stdout>'}]}},
      {...native,type:'user',uuid:qoderId(3),parentUuid:qoderId(2),timestamp:qoderAnsweredAt,
        message:{role:'user',content:[{type:'tool_result',content:'HIDDEN legacy tool data'}]}},
      {...native,type:'assistant',uuid:qoderId(4),parentUuid:qoderId(3),timestamp:qoderAnsweredAt,
        message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'legacy reply'}]}},
      {...native,type:'user',uuid:qoderId(5),parentUuid:qoderId(4),timestamp:qoderAnsweredAt,
        message:{role:'user',content:'<command-message>exit</command-message>\n<command-name>/exit</command-name>'}},
      {...native,type:'user',uuid:qoderId(6),parentUuid:qoderId(5),timestamp:qoderAnsweredAt,isMeta:true,
        message:{role:'user',content:[{type:'text',text:'HIDDEN legacy host note'}]}},
    ]);
    const {manifest,streams}=qoderSnapshot(scan('qodercli'));
    expect(manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:['visible-only']}]});
    expect(streams.get('qoder-cli')?.map(({role,text,time})=>({role,text,time}))).toEqual([
      {role:'user',text:'legacy question',time:qoderAskedAt},
      {role:'assistant',text:'legacy reply',time:qoderAnsweredAt},
    ]);
  }
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  write(file,rows.map(row=>({...row,version:'0.1.36',entrypoint:undefined})));
  const unresolved=run('recall','--local','--harness','qodercli');
  expect(unresolved.status).toBe(1);
  expect(qoderSnapshot(JSON.parse(unresolved.stdout)).streams.size).toBe(0);
});

test('Qoder CLI does not guess the author of a legacy user entry or include its reply',()=>{
  const file=qoderCli('.qoder','1.1.69','known prompt');
  const rows=readFileSync(file,'utf8').split('\n').map(line=>JSON.parse(line));
  const native={sessionId:qoderId(1),entrypoint:'cli',isSidechain:false};
  const user='user:'+qoderId(6);
  write(file,[...rows,
    {...native,version:'1.2.7',type:'user',uuid:user,parentUuid:qoderId(5),timestamp:qoderAskedAt,
      humanInput:{text:'known follow-up',mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:'HIDDEN model context'}},
    {...native,version:'1.1.16',type:'user',uuid:qoderId(7),parentUuid:user,timestamp:qoderAskedAt,
      message:{role:'user',content:'HIDDEN unproven input'}},
    {...native,version:'1.1.16',type:'assistant',uuid:qoderId(8),parentUuid:qoderId(7),timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'HIDDEN reply to unproven input'}]}},
    {...native,version:'1.2.7',type:'user',uuid:'user:'+qoderId(9),parentUuid:qoderId(8),timestamp:qoderAskedAt,
      humanInput:{text:'later verified prompt',mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:'HIDDEN model context'}},
    {...native,version:'1.2.7',type:'assistant',uuid:qoderId(10),parentUuid:'user:'+qoderId(9),timestamp:qoderAnsweredAt,
      message:{role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'later verified reply'}]}},
  ]);
  const {manifest,streams}=qoderSnapshot(scan('qodercli'));
  expect(manifest).toMatchObject({complete:0,partial:1,failures:[],sessions:[{gaps:['incomplete-log','unsupported']}]});
  expect(streams.get('qoder-cli')).toMatchObject([
    {role:'user',text:'known prompt',time:qoderAskedAt},
    {role:'assistant',text:'reply known prompt',time:qoderAnsweredAt},
    {role:'user',text:'known follow-up',time:qoderAskedAt},
    {role:'user',text:'later verified prompt',time:qoderAskedAt},
    {role:'assistant',text:'later verified reply',time:qoderAnsweredAt},
  ]);
});

const qoderAppSchema=`PRAGMA user_version=85;
  CREATE TABLE chat_sessions(session_id TEXT PRIMARY KEY,cwd TEXT,deleted_at INTEGER,archived INTEGER DEFAULT 0,
    archived_at INTEGER,owner_session_id TEXT,session_kind TEXT DEFAULT 'standard',
    conversation_mode TEXT DEFAULT 'normal',execution_kind TEXT DEFAULT 'local');
  CREATE TABLE chat_session_active_turns(session_id TEXT,turn_id TEXT);
  CREATE TABLE chat_session_messages(session_id TEXT,turn_id TEXT,message_id TEXT,sequence INTEGER,role TEXT,
    source TEXT DEFAULT 'sdk-projection',status TEXT DEFAULT 'completed',created_at INTEGER,
    payload_schema_version INTEGER DEFAULT 2,has_visible_content INTEGER DEFAULT 1,payload_json TEXT);`;

test.skipIf(!['darwin','win32'].includes(process.platform))('Qoder App editions share a read-only projection and support archive transfer',async()=>{
  qoderCli('.qoder','1.2.5','intl marker');
  qoderCli('.qoder-cn','1.2.7','cn marker');
  const windows=process.platform==='win32',client=windows?'qoder-cn-app':'qoder-app';
  const dir=windows?join(root,'AppData','Roaming','com.qodercn.app.stable'):
    join(root,'Library','Application Support','com.qoder.app.stable');
  mkdirSync(dir,{recursive:true});
  const file=join(dir,'main.sqlite'),id=qoderId(8);
  sql(file,qoderAppSchema+`
    INSERT INTO chat_sessions(session_id) VALUES ('${id}');
    INSERT INTO chat_session_messages(session_id,turn_id,message_id,sequence,role,created_at,payload_json) VALUES
      ('${id}','t','a',1,'user',${Date.parse(qoderAskedAt)},'{"parts":[{"type":"text","text":"app marker"}]}'),
      ('${id}','t','b',2,'assistant',${Date.parse(qoderAnsweredAt)},'{"finalTextId":"final","parts":[{"type":"text","text":"HIDDEN progress"},{"id":"final","type":"text","text":"app reply"}]}'),
      ('${id}','running','c',3,'user',${Date.parse(qoderAnsweredAt)},'{"parts":[{"type":"text","text":"HIDDEN active"}]}');
    INSERT INTO chat_session_active_turns VALUES ('${id}','running');
    UPDATE chat_session_messages SET source='host-projection' WHERE role='user';`);
  const before=readFileSync(file);
  const messages=[{role:'user',text:'app marker',time:Date.parse(qoderAskedAt)},
    {role:'assistant',text:'app reply',time:Date.parse(qoderAnsweredAt)}];
  const identities=(['qoder-app','qoder-cn-app'] as const).map(harness=>{
    const profile=digest(harness,'stable');
    const result=[...qoderAppDatabase(file,profile,harness)];
    expect(result).toMatchObject([{harness,profile,messages,gaps:['incomplete-log']}]);
    return result[0].id;
  });
  expect(identities[0]).not.toBe(identities[1]);
  for(const flags of [['--local'],['--harness','all']]){
    const {manifest,streams}=qoderSnapshot(cli('recall',...flags));
    expect(manifest.selected).toBeUndefined();
    expect(streams.get(client)).toMatchObject(messages);
  }
  const selected='qoder,qodercli';
  const {manifest,streams}=qoderSnapshot(scan(selected));
  expect(manifest).toMatchObject({complete:2,partial:1,failures:[]});
  expect(streams.size).toBe(3);
  expect(streams.get(client)).toMatchObject(messages);
  const archive=join(root,'desktop.hcapsule'),receiver=join(root,'desktop-import');
  expect(cli('recall','export','--harness','qoder','-o',archive)).toMatchObject({sessions:1,messages:2,partial:1});
  expect(await importHistory(archive,false,receiver)).toMatchObject({imported:1,partial:1});
  expect(searchHistory(['app reply'],{harness:client,role:'assistant'},receiver).items)
    .toMatchObject([{text:'app reply',time:qoderAnsweredAt,gaps:['incomplete-log']}]);
  expect(searchHistory([], {harness:'qoder-cli'}, receiver).items).toEqual([]);
  expect(readFileSync(file)).toEqual(before);
  sql(file,`UPDATE chat_session_active_turns SET turn_id=''`);
  const failed=qoderSnapshot(scan(selected));
  expect(failed.streams.has(client)).toBeFalse();
  expect(failed.manifest.failures).toMatchObject([{harness:client,reason:'unreadable-session'}]);
  expect(find('app marker',{harness:client})).toHaveLength(1);
});

test('Qoder App reports gaps for missing or invalid primary reply pointers',()=>{
  const file=join(root,'qoder-app.sqlite');
  sql(file,qoderAppSchema);
  const cases=[
    {fields:{},partial:true},
    {fields:{finalTextId:''},partial:true},
    {fields:{finalTextId:7},partial:true},
    {fields:{finalTextId:'missing'},partial:true},
    {fields:{responseKind:'background'},partial:false},
    {fields:{backgroundTaskId:'fixture-task'},partial:false},
    {fields:{finalTextId:'final'},partial:false,reply:true},
  ];
  const question={role:'user',text:'app question',time:Date.parse(qoderAskedAt)};
  const answer={role:'assistant',text:'app answer',time:Date.parse(qoderAnsweredAt)};
  const db=new DatabaseSync(file);
  try{
    const session=db.prepare('INSERT INTO chat_sessions(session_id) VALUES (?)');
    const message=db.prepare(`INSERT INTO chat_session_messages(session_id,turn_id,message_id,sequence,role,created_at,payload_json)
      VALUES (?,'t',?,?,?,?,?)`);
    for(const [i,{fields}] of cases.entries()){
      const id=qoderId(i+1);
      session.run(id);
      message.run(id,'a',1,question.role,question.time,JSON.stringify({parts:[{type:'text',text:question.text}]}));
      message.run(id,'b',2,answer.role,answer.time,JSON.stringify({...fields,parts:[
        {type:'text',text:'HIDDEN progress'},{id:'final',type:'text',text:answer.text},
      ]}));
    }
  }finally{db.close();}
  const before=readFileSync(file);
  expect([...qoderAppDatabase(file,digest('qoder-app','stable'),'qoder-app')]).toMatchObject(cases.map(({partial,reply})=>({
    gaps:partial?['incomplete-log']:[],messages:reply?[question,answer]:[question],
  })));
  expect(readFileSync(file)).toEqual(before);
});

test.skipIf(process.platform==='win32')('Qoder and Claude use the same SSH reader for default and scoped scans',()=>{
  const peer=join(root,'peer'),bin=join(root,'bin'),runtime=join(root,'runtime');
  qoderCli('.qoder','1.2.7','peer CLI',peer);
  const cn=qoderCli('.qoder-cn','1.2.7','peer CN CLI',peer);
  const claude=join(peer,'.claude','projects','example');
  mkdirSync(claude,{recursive:true});
  write(join(claude,qoderId(9)+'.jsonl'),[
    {type:'user',sessionId:qoderId(9),uuid:qoderId(10),timestamp:qoderAskedAt,
      message:{role:'user',content:'peer Claude'}},
    {type:'assistant',sessionId:qoderId(9),uuid:qoderId(11),parentUuid:qoderId(10),timestamp:qoderAnsweredAt,
      message:{role:'assistant',content:[{type:'text',text:'peer Claude reply'}]}},
  ]);
  const app=process.platform==='darwin';
  if(app){
    const dir=join(peer,'Library','Application Support','com.qoder.app.stable'),id=qoderId(8);
    mkdirSync(dir,{recursive:true});
    sql(join(dir,'main.sqlite'),qoderAppSchema+`
      INSERT INTO chat_sessions(session_id) VALUES ('${id}');
      INSERT INTO chat_session_messages(session_id,turn_id,message_id,sequence,role,created_at,payload_json) VALUES
        ('${id}','t','a',1,'user',${Date.parse(qoderAskedAt)},'{"parts":[{"type":"text","text":"peer App"}]}'),
        ('${id}','t','b',2,'assistant',${Date.parse(qoderAnsweredAt)},'{"finalTextId":"f","parts":[{"id":"f","type":"text","text":"peer App reply"}]}');`);
  }
  const node=process.env.CAPSULE_NODE24??Bun.which('node')!,shell=Bun.which('sh')!;
  const {version}=JSON.parse(readFileSync(join(import.meta.dir,'../package.json'),'utf8'));
  const installed=join(peer,'.capsule','bin'),contacted=join(root,'contacted');
  for(const dir of [installed,bin,runtime])mkdirSync(dir,{recursive:true});
  symlinkSync(node,join(runtime,'node'));
  writeFileSync(join(installed,'cap'),'#!'+shell+'\necho '+version+'\n',{mode:0o700});
  writeFileSync(join(bin,'ssh'),'#!'+shell+'\n'+[
    'set -eu','while [ "$1" != -- ]; do shift; done','[ "$2" = peer ]',
    'case "$3" in *"unset CAPSULE_RECALL_READERS"*) echo default;; *) echo scoped;; esac >> "$ROOT/contacted"',
    'export HOME="$ROOT/peer" PATH="$ROOT/runtime"','cd "$HOME"','exec "$SHELL" -c "$3"',
  ].join('\n'),{mode:0o700});
  const onPeer=(...flags:string[])=>{
    const r=spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),'recall','--host','peer',...flags,'--json'],{
      cwd:root,env:{HOME:root,PATH:bin,ROOT:root,SHELL:shell,CAPSULE_HOME:home,CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:12000});
    expect(r.status,r.stderr).toBe(0);
    const {manifest,streams}=qoderSnapshot(JSON.parse(r.stdout));
    expect(manifest.status).toBe('complete');
    expect(manifest.sessions.every((row:{source:string})=>row.source==='ssh:peer')).toBeTrue();
    return streams;
  };
  cli('recall','--local');
  expect(existsSync(contacted)).toBeFalse();
  const all=['claude',...(app?['qoder-app']:[]),'qoder-cli','qoder-cn-cli'];
  expect([...onPeer().keys()].sort()).toEqual(all);
  expect(readFileSync(contacted,'utf8')).toBe('default\n');
  expect([...onPeer('--harness','all').keys()].sort()).toEqual(all);
  expect([...onPeer('--harness',historyReaders.join(',')).keys()]).toEqual(['claude']);
  expect(onPeer('--harness','claude').get('claude')).toMatchObject([
    {role:'user',text:'peer Claude',time:qoderAskedAt},{role:'assistant',text:'peer Claude reply',time:qoderAnsweredAt},
  ]);
  expect([...onPeer('--harness','qoder').keys()]).toEqual(app?['qoder-app']:[]);
  const cliStreams=onPeer('--harness','qodercli');
  expect([...cliStreams.keys()]).toEqual(['qoder-cli','qoder-cn-cli']);
  expect(cliStreams.get('qoder-cn-cli')).toMatchObject([{role:'user',time:qoderAskedAt},{role:'assistant',time:qoderAnsweredAt}]);
  rmSync(cn);
  expect([...onPeer('--harness','qodercli').keys()]).toEqual(['qoder-cli']);
  expect(find('',{harness:'qoder-cn-cli'})).toEqual([]);
  if(app)expect(find('peer App reply',{harness:'qoder-app'})).toMatchObject([{source:'ssh:peer',role:'assistant'}]);
  qoderCli('.qoder','1.2.7','local CLI');
  scan('qodercli');
  for(const [name,flags] of [['fresh',[]],['indexed',['--harness','qodercli']]] as const){
    const archive=join(root,name+'.hcapsule');
    expect(cli('recall','export',...flags,'-o',archive)).toMatchObject({sessions:1,messages:2});
    expect(gunzipSync(readFileSync(archive)).toString('utf8')).not.toMatch(/peer CLI|peer App|peer Claude/);
  }
},30000);

function buddy(){
  const app=join(root,'.workbuddy'),project=join(app,'projects','budget');
  mkdirSync(project,{recursive:true});
  const file=join(app,'workbuddy.db');
  sql(file,`CREATE TABLE sessions(id TEXT,user_id TEXT,deleted_at INTEGER,is_playground INTEGER DEFAULT 0,
    transport TEXT DEFAULT 'local',status TEXT DEFAULT 'completed');
    INSERT INTO sessions(id,user_id,deleted_at) VALUES ('one','first',-1),('two','second',NULL),('gone','first',1),('old','first',NULL);
    UPDATE sessions SET status='archived' WHERE id='old';`);
  for(const id of ['two','gone','old','stray'])write(join(project,id+'.jsonl'),[
    {sessionId:id,id:'a',type:'message',role:'user',content:'other '+id}]);
  const path=join(project,'one.jsonl');
  const user={sessionId:'one',type:'message',timestamp:Date.UTC(2026,5),role:'user',cwd:'demo/budget',
    content:[{type:'input_text',text:'<user_query>预算</user_query>'},{type:'file',text:'HIDDEN'}]};
  write(path,[{...user,id:'a'},{...user,id:'b',parentId:'a',role:'assistant',content:'HIDDEN old reply'},
    {id:'c',type:'reasoning',parentId:'a',content:'HIDDEN'},
    {id:'d',parentId:'c',type:'function_call_result',content:'HIDDEN'},
    {...user,role:'assistant',id:'e',parentId:'d',content:[{type:'output_text',text:'答复'}]},
    {...user,id:'f',parentId:'e',timestamp:'unknown'},{type:'ai-title',aiTitle:'HIDDEN'}]);
  return {path,file};
}
test('WorkBuddy selects one account, reads the active branch and preserves unrelated history on refresh',()=>{
  const {file,path}=buddy();
  sql(file,"ALTER TABLE sessions ADD COLUMN title TEXT; UPDATE sessions SET title='Budget' WHERE id='one'");
  const ids=['first','second'].map(s=>digest('workbuddy',s).slice(0,12));
  const choice=run('recall','--local','--harness','workbuddy','--profile','000000000000');
  expect(choice.status).toBe(1);
  expect(choice.stderr).toContain(ids[0]);
  expect(choice.stderr).not.toMatch(/first|second|预算/);
  const original=readFileSync(file);
  const first=()=>scan('workbuddy','--profile',ids[0]);
  expect(first().sources[0].clients.workbuddy).toMatchObject({sessions:1,messages:3,partial:1});
  expect(readFileSync(file)).toEqual(original);
  expect(find('other')).toEqual([]);
  expect(find('HIDDEN')).toEqual([]);
  expect(find('预算')).toHaveLength(2);
  expect(find('')[0].title).toBe('Budget');
  expect(cli('history','预算','--since','2026-01-01','--role','user','--harness','workbuddy').items).toHaveLength(1);
  expect(find('',{session:find('预算')[0].id}).map(m=>m.text)).toEqual(['预算','答复','预算']);
  expect(find('预算').filter(row=>row.time===null)).toHaveLength(1);
  scan('workbuddy','--profile',ids[1]);
  expect(historyStatus(home).status).toBe('scoped');
  cli('recall','--local');
  expect(find('other')).toHaveLength(1);
  expect(find('预算')).toHaveLength(2);
  writeFileSync(path,'{"private":');
  expect(run('recall','--local','--harness','workbuddy','--profile',ids[0]).status).toBe(1);
  expect(find('预算')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE id='one'; UPDATE sessions SET deleted_at=NULL WHERE id='gone'");
  first();
  expect(find('预算')).toHaveLength(0);
  expect(find('other')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE user_id='first'");
  first();
  expect(find('other')).toHaveLength(1);
});
test('WorkBuddy retires multiple conversations in one refresh after FTS5 deletes',()=>{
  const {file}=buddy();
  sql(file,`UPDATE sessions SET deleted_at=NULL WHERE id='gone';
    INSERT INTO sessions(id,user_id) VALUES ('stray','first');`);
  // Multiple messages per deleted chat exercise FTS5's 64-bit deletion markers.
  for(const sessionId of ['one','gone']){
    write(join(root,'.workbuddy','projects','budget',sessionId+'.jsonl'),[
      {sessionId,id:'a',type:'message',role:'user',content:'obsolete '+sessionId},
      {sessionId,id:'b',parentId:'a',type:'message',role:'assistant',content:'reply '+sessionId},
    ]);
  }
  const refresh=()=>scan('workbuddy','--profile',digest('workbuddy','first').slice(0,12));
  refresh();
  expect(find('obsolete')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE id IN ('one','gone')");
  refresh();
  expect(find('obsolete')).toHaveLength(0);
  expect(find('other stray')).toHaveLength(1);
});
test('WorkBuddy keeps local chats started without a project and still excludes inactive or cloud sessions',()=>{
  const {file,path}=buddy();
  sql(file,`UPDATE sessions SET is_playground=1;
    INSERT INTO sessions(id,user_id,transport,is_playground) VALUES ('remote','first','cloud',1);`);
  write(join(root,'.workbuddy','projects','budget','remote.jsonl'),[
    {sessionId:'remote',id:'a',type:'message',role:'user',content:'other remote'}]);
  write(path,[{sessionId:'one',id:'a',type:'message',role:'user',content:'临时对话'}]);
  const profile=digest('workbuddy','first').slice(0,12);
  for(let i=0;i<2;i++){
    expect(scan('workbuddy','--profile',profile).sources[0].clients.workbuddy).toMatchObject({sessions:1,messages:1});
    expect(find('临时对话')).toHaveLength(1);
    expect(find('other')).toEqual([]);
  }
});
test('an office selection cannot silently fall back to native scans, SSH or a symlink',()=>{
  const {path}=buddy();
  const target=join(root,'elsewhere');
  write(target,[{sessionId:'one',id:'a',type:'message',role:'user',content:'outside'}]);
  rmSync(path);
  symlinkSync(target,path);
  const id=digest('workbuddy','first').slice(0,12);
  for(const flags of [['--local','--profile',id],['--host','unused'],['--local','--host','unused'],['--profile',id]]){
    expect(run('recall','--harness','workbuddy',...flags).status).toBe(1);
  }
  expect(historyStatus(home).hasHistory).toBeFalse();
});

const load=(file:string,client='qwenwork',...rest:string[])=>cli('recall','import',file,'--harness',client,...rest);
test('WorkBuddy keeps both sides of compaction and ignores attachments, summaries and failed replies',()=>{
  const file=join(root,'example.jsonl');
  const message={sessionId:'example',type:'message',role:'user'};
  const compact={providerData:{agent:'compact'}};
  write(file,[
    {...message,id:'a',content:[{type:'input_text',text:'读一下 @notes.md'},
      {type:'input_text',text:'<system-reminder>\nHIDDEN\n</system-reminder>'}]},
    {...message,role:'assistant',id:'b',parentId:'a',content:'收到'},
    {...message,id:'c',parentId:'b',content:'HIDDEN request',...compact},
    {...message,role:'assistant',id:'d',parentId:'c',content:'HIDDEN summary',...compact},
    {...message,id:'e',parentId:'d',content:[{type:'input_image',text:'HIDDEN'},
      {type:'input_text',text:'描述图片'}]},
    {...message,role:'assistant',id:'f',parentId:'e',content:'HIDDEN error',providerData:{error:true}},
  ]);
  expect(load(file,'workbuddy')).toMatchObject({imported:1,messages:3,partial:1});
  const rows=find('',{session:find('图片')[0].id});
  expect(rows.map(row=>row.text)).toEqual(['读一下 @notes.md','收到','描述图片']);
  expect(rows[0].gaps).toContain('incomplete-log');
  expect(find('HIDDEN')).toHaveLength(0);
});
test('WorkBuddy desktop follows logical parents across compactions and keeps only submitted text',()=>{
  const file=join(root,'desktop.jsonl');
  const user={sessionId:'desk',type:'message',role:'user'};
  const answer={...user,role:'assistant'};
  const compact={...user,providerData:{isCompactInternal:true,isCompacted:true,isSummary:false},
    content:'<cb_summary>HIDDEN</cb_summary>'};
  write(file,[
    {...user,id:'a',content:[{type:'input_text',text:'<system-reminder>HIDDEN</system-reminder>\n<user_query>看一下配色</user_query>'},
      {type:'image_blob_ref'},{type:'input_text',text:'<image_local_path>HIDDEN</image_local_path>'}]},
    {...answer,id:'b',parentId:'a',content:'暖色'},
    {...compact,id:'c',logicalParentId:'b'},
    {...user,id:'d',parentId:'c',content:'<user_query>换成冷色</user_query>'},
    {...answer,id:'e',parentId:'d',content:'好的'},
    {...compact,id:'f',logicalParentId:'e'},
  ]);
  expect(load(file,'workbuddy')).toMatchObject({imported:1,messages:4,partial:0});
  expect(find('',{session:find('配色')[0].id}).map(m=>m.text)).toEqual(['看一下配色','暖色','换成冷色','好的']);
  expect(find('HIDDEN')).toEqual([]);
});
function legacy(){
  const project=join(root,'.qwenworkcn','projects','demo');
  mkdirSync(project,{recursive:true});
  const first={type:'user',session_id:'session',timestamp:'2026-06-01T12:00:00+08:00',uuid:'one',
    message:{content:'<workspace_context>HIDDEN</workspace_context>\n会议记录'}};
  const path=join(project,'session.jsonl');
  write(path,[first,{...first,isMeta:true,uuid:'two',parentUuid:'one',message:{content:'HIDDEN'}},
    {...first,uuid:'three',parentUuid:'two',type:'assistant',message:{content:[
      {type:'thinking',text:'HIDDEN'},{type:'text',text:'答复'},{type:'text',synthetic:true,text:'HIDDEN'}]}},
    {...first,uuid:'four',isSidechain:true,message:{content:'HIDDEN'}}]);
  return path;
}
test('QwenWork legacy logs skip marked summaries and error replies without severing the conversation',()=>{
  const file=join(root,'compact.jsonl');
  const message={sessionId:'example',type:'user'};
  write(file,[
    {...message,uuid:'a',message:{content:[{type:'text',text:'第一问'},{type:'image',text:'HIDDEN'}]}},
    {...message,uuid:'b',parentUuid:'a',type:'assistant',message:{content:'第一答'}},
    {...message,uuid:'c',parentUuid:'b',isCompactSummary:true,message:{content:'HIDDEN summary'}},
    {...message,uuid:'d',parentUuid:'c',message:{content:'第二问'}},
    {...message,uuid:'e',parentUuid:'d',type:'assistant',isApiErrorMessage:true,message:{content:'HIDDEN error'}},
    {...message,uuid:'f',parentUuid:'e',type:'assistant',message:{content:'第二答'}},
  ]);
  expect(load(file)).toMatchObject({imported:1,messages:4,partial:1});
  const rows=find('',{session:find('第一问')[0].id});
  expect(rows.map(row=>row.text)).toEqual(['第一问','第一答','第二问','第二答']);
  expect(rows[0].gaps).toContain('incomplete-log');
  expect(find('HIDDEN')).toHaveLength(0);
});
test('default and mixed local scans include desktop offices and ignore absent installations',()=>{
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  write(join(project,'pi.jsonl'),[{type:'session',version:3,id:'pi',cwd:root},
    {type:'message',id:'a',message:{role:'user',content:'native'}}]);
  legacy();
  const local=cli('recall','--local').sources[0];
  expect(local.issues).toEqual({});
  expect(local.clients.qwenwork.accounts).toBe(1);
  expect(local.clients.pi.searchable).toBeTrue();
  expect(find('会议')).toHaveLength(1);
  expect(cli('recall','--harness','pi,qwenwork').complete).toBe(2);
  expect(scan('qwenwork').complete).toBe(1);
  expect(find('会议')[0]).toMatchObject({time:'2026-06-01T04:00:00.000Z',text:'会议记录'});
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('native')).toHaveLength(1);
  expect(scan('workbuddy,qwenwork').status).toBe('complete');
  expect(scan('all').sources[0].clients).toMatchObject({pi:{sessions:1},qwenwork:{accounts:1}});
  mkdirSync(join(root,'.workbuddy'));
  writeFileSync(join(root,'.workbuddy','workbuddy.db'),'not SQLite');
  const damaged=cli('recall','--local');
  expect(damaged.status).toBe('partial');
  expect(damaged.sources[0].issues['unreadable-source']).toBe(1);
  expect(find('答复')).toHaveLength(1);
});
for(const modern of [true,false])test('QwenWork prefers a read-only SQLite partition, ordered visible parts · v'+(modern?2:1),()=>{
  legacy();
  const folder=join(root,'.qwenworkcn','.harness','personal','qwenwork');
  mkdirSync(folder,{recursive:true});
  const file=join(folder,'qwenwork.db');
  const [s,m,p]=modern?['session_v2','session_message','session_part']:['session','message','part'];
  sql(file,`CREATE TABLE ${s}(id TEXT,directory TEXT,parent_id TEXT,time_archived INTEGER);
    CREATE TABLE ${m}(id TEXT,session_id TEXT,time_created INTEGER,data TEXT${modern?',type TEXT,seq INTEGER':''});
    CREATE TABLE ${p}(id TEXT,message_id TEXT,data TEXT${modern?',ordinal INTEGER':''});
    INSERT INTO ${s} VALUES ('main','demo',NULL,NULL),('extra','demo','main',NULL),('old','demo',NULL,1);
    INSERT INTO ${m} VALUES ('a','main',${Date.UTC(2026,1)},'{"role":"user"}'${modern?",'user',1":''}),
      ('b','main',${Date.UTC(2026,2)},'{"role":"assistant","text":"回答"}'${modern?",'assistant',2":''}),
      ('c','extra',123,'{"role":"user","text":"HIDDEN"}'${modern?",'user',1":''}),
      ('d','old',123,'{"role":"user","text":"HIDDEN"}'${modern?",'user',1":''});
    INSERT INTO ${p} VALUES ('b','a','{"type":"text","text":"第二段"}'${modern?',2':''}),
      ('a','a','{"type":"text","text":"第一段"}'${modern?',1':''}),
      ('c','a','{"type":"text","text":"HIDDEN","ignored":true}'${modern?',3':''}),
      ('d','a','{"type":"reasoning","text":"HIDDEN"}'${modern?',4':''});`);
  const original=readFileSync(file);
  expect(scan('qwenwork').complete).toBe(1);
  expect(readFileSync(file)).toEqual(original);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('会议')).toHaveLength(0);
  expect(find('第一段')[0].text).toBe('第一段\n第二段');
  expect(find('',{session:find('第一段')[0].id}).map(row=>row.role)).toEqual(['user','assistant']);
  sql(file,'DROP TABLE '+m);
  const failed=run('recall','--local','--harness','qwenwork');
  expect(JSON.parse(failed.stdout).sources[0].issues['unsupported-database']).toBe(1);
  expect(find('第一段')).toHaveLength(1);
});
test('QwenWork desktop strips host context and decodes image questions without indexing cached files',()=>{
  const folder=join(root,'.qwenworkcn','.harness','demo','qwenwork');
  mkdirSync(folder,{recursive:true});
  const db=new DatabaseSync(join(folder,'qwenwork.db'));
  const context='<host_context>\n<workspace_context>HIDDEN</workspace_context>\n</host_context>\n\n';
  const literal=JSON.stringify('<user-pasted-image file="photos/icon.png" ordinal="0" /> 这个图标是什么？\n\n<system-reminder>HIDDEN</system-reminder>').replaceAll('<','\\u003c');
  try{
    db.exec("CREATE TABLE session(id TEXT,directory TEXT,parent_id TEXT); INSERT INTO session VALUES ('s','demo',NULL);"+
      'CREATE TABLE message(id TEXT,session_id TEXT,time_created INTEGER,data TEXT);'+
      'CREATE TABLE part(id TEXT,message_id TEXT,session_id TEXT,data TEXT)');
    const message=db.prepare("INSERT INTO message VALUES (?,'s',?,?)");
    const part=db.prepare("INSERT INTO part VALUES (?,?,'s',?)");
    const inputs=[
      [{type:'text',text:context+'帮我看看'}],
      [{type:'text',text:'HIDDEN/cache.png'},{type:'file',mime:'image/png',source:{path:'HIDDEN/cache.png'}},
        {type:'text',text:context+'<user_input_literal>\n'+literal+'\n</user_input_literal>'}],
      [{type:'text',text:context+'<user_input_literal>HIDDEN</user_input_literal>'}],
      [{type:'text',text:'解释 <host_context> 示例'}],
    ];
    for(const [i,parts] of inputs.entries()){
      message.run(String(i),Date.UTC(2026,2,i+1),JSON.stringify({role:'user'}));
      for(const [j,p] of parts.entries())part.run(i+'-'+j,String(i),JSON.stringify(p));
    }
  }finally{db.close();}
  expect(scan('qwenwork').partial).toBe(1);
  expect(find('HIDDEN')).toEqual([]);
  expect(find('',{session:find('图标')[0].id}).map(m=>m.text)).toEqual(['帮我看看','@icon.png 这个图标是什么？','解释 <host_context> 示例']);
});
test('explicit QwenWork transcripts keep fenced examples together and never invent dates',()=>{
  const file=join(root,'chat.md');
  const text=['# 千问办公 · 记录','## 用户','请写示例','## 千问','示例','~~~','## 用户','另一个例子','~~~'].join('\n');
  writeFileSync(file,text);
  expect(load(file)).toMatchObject({imported:1,messages:2,partial:1});
  const copy=join(root,'renamed.md');
  writeFileSync(copy,text.replaceAll('\n','\r\n'));
  expect(load(copy)).toMatchObject({imported:0,duplicates:1});
  expect(find('例子')[0].role).toBe('assistant');
  expect(find('',{since:'2026-01-01'})).toHaveLength(0);
  const plain=join(root,'chat.txt');
  writeFileSync(plain,['千问办公','用户：','纯文本','助手：','回答'].join('\n'));
  expect(load(plain)).toMatchObject({imported:1,messages:2,partial:1});
  expect(find('纯文本')[0]).toMatchObject({role:'user',time:null});
  expect(load(legacy())).toMatchObject({imported:1,messages:2});
  for(const body of ['# 示例\n## 用户\nHello\n## 助手\nBye',text.slice(0,-3),'# 千问办公']){
    writeFileSync(file,body);
    expect(run('recall','import',file,'--harness','qwenwork').status).toBe(1);
  }
});

test('doubao selects both formats and round-trips their sources without duplicating existing imports',async()=>{
  load(legacy());
  const file=join(root,'doubao.json'),archive=join(root,'both.hcapsule');
  const pack=(client:string,path=archive)=>['recall','export','--harness',client,'-o',path];
  expect(run(...pack('qwenwork,doubao')).status).toBe(1);
  writeFileSync(file,JSON.stringify([{query:'第一问',response:'第一答'},
    {query:[{type:'text',text:'第二问'},{type:'image',text:'HIDDEN'}],response:{type:'file',text:'HIDDEN'}}]));
  expect(load(file,'doubao')).toMatchObject({messages:3,sources:['import:doubao-cli']});
  expect(load(file,'doubao-cli')).toMatchObject({duplicates:1,imported:0});
  expect(cli(...pack('doubao',join(root,'only.hcapsule')))).toMatchObject({sessions:1,messages:3});
  const page={conversation_id:'work',turns:[{turn_id:'t',items:[
    {type:'message',item_id:'q',role:'user',content:'工作提问'}]}]};
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').imported).toBe(1);
  expect(load(file,'doubao')).toMatchObject({sources:['import:doubao-work'],duplicates:1,imported:0});
  const rows=cli('history','--harness','doubao','--role','user').items;
  expect(rows.map((m:any)=>m.harness).sort()).toEqual(['doubao-cli','doubao-cli','doubao-work']);
  expect(rows.every((m:any)=>m.time===null)).toBeTrue();
  expect(find('问',{harness:'doubao-cli'})).toHaveLength(2);
  expect(find('问',{harness:'doubao-work'})).toHaveLength(1);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(cli(...pack('doubao,doubao-cli'))).toMatchObject({sessions:2,messages:4});
  const other=join(root,'receiver');
  expect((await importHistory(archive,false,other)).imported).toBe(2);
  expect((await importHistory(archive,false,other)).duplicates).toBe(2);
  expect(searchHistory([],{harness:'doubao'},other).items.map(m=>m.harness).sort()).toEqual(['doubao-cli','doubao-work']);
});
test('doubao refuses mixed or ambiguous JSON and never falls back to scanning the machine',()=>{
  const file=join(root,'doubao.json'),pair={query:'PRIVATE',response:'output'};
  const page={conversation_id:'work',turns:[{turn_id:'t',items:[{type:'message',role:'user',item_id:'q',content:'PRIVATE'}]}]};
  for(const data of [[pair,page],[page,pair],{pages:[page],messages:[pair]},[{...pair,question:'extra'}],{title:'PRIVATE'}]){
    writeFileSync(file,JSON.stringify(data));
    const result=run('recall','import',file,'--harness','doubao');
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain('PRIVATE');
  }
  expect(run('recall','--local','--harness','doubao').status).toBe(1);
  expect(historyStatus(home).hasHistory).toBeFalse();
});

test('Doubao pages merge by item ID, preserve repeats and leave missing times null',()=>{
  const file=join(root,'pages.json');
  const question={type:'message',role:'user',item_id:'q1',sequence:1,content:[{type:'text',text:'继续'}],
    created_at:'2026-12-31T23:00:00+08:00'};
  const answer={item_id:'r1',type:'message',role:'assistant',sequence:2,
    content:[{type:'reasoning',text:'HIDDEN'},{type:'text',text:'答复'}]};
  const turn={turn_id:'first',sequence:1,items:[answer,question,{type:'tool',role:'user',content:'HIDDEN'}]};
  const next={turn_id:'second',sequence:3,started_at:question.created_at,
    items:[{...question,item_id:'q2',created_at:undefined},{...answer,item_id:'r2',truncated:true}]};
  const page={conversation:{id:'private-id'},turns:[turn]};
  const partial={conversation_id:'private-id',has_more:true,turns:[next,{...turn,items:[{...answer,truncated:true,content:'答'}]}]};
  writeFileSync(file,JSON.stringify({pages:[partial,page]}));
  expect(load(file,'doubao')).toMatchObject({imported:1,messages:4,partial:1});
  expect(load(file,'doubao-work')).toMatchObject({duplicates:1,imported:0});
  const all=find('',{session:find('继续')[0].id});
  expect(all.map(m=>m.text)).toEqual(['继续','答复','继续','答复']);
  expect(all[0].gaps).toContain('incomplete-log');
  expect(JSON.stringify(all)).not.toMatch(/private-id|HIDDEN/);
  expect(all.map(row=>row.time)).toEqual(['2026-12-31T15:00:00.000Z',null,null,null]);
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').conflicts).toBe(1);
  expect(find('继续')).toHaveLength(2);
});
test('malformed, ambiguous and metadata-only imports fail privately and roll back the whole file',()=>{
  const file=join(root,'pages.json');
  const prompt={item_id:'a',type:'message',role:'user',content:'PRIVATE'};
  const turn={turn_id:'t',items:[prompt]};
  const page={conversation_id:'s',turns:[turn]};
  for(const value of [null,{},[{id:'list'}],[page,{conversation_id:'new',turns:[]}],
    [page,{...page,turns:[{...turn,items:[{...prompt,content:'different'}]}]}],'PRIVATE broken']){
    writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
    const r=run('recall','import',file,'--harness','doubao-work');
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain('PRIVATE');
    expect(historyStatus(home).hasHistory).toBeFalse();
  }
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').imported).toBe(1);
});
function duMateDatabase(profile:string){
  const data=process.platform==='darwin'?join(root,'Library','Application Support'):join(root,'AppData','Roaming');
  const folder=join(data,'qianfan-desktop-app','qianfan_desk_xdg',profile,'data','opencode');
  mkdirSync(folder,{recursive:true});
  const file=join(folder,'opencode.db');
  sql(file,`CREATE TABLE session(id TEXT,directory TEXT,parent_id TEXT,time_deleted INTEGER,time_archived INTEGER);
    CREATE TABLE message(id TEXT,session_id TEXT,time_created INTEGER,data TEXT,time_deleted INTEGER);
    CREATE TABLE part(id TEXT,message_id TEXT,session_id TEXT,data TEXT,time_deleted INTEGER);
    INSERT INTO session VALUES ('s','demo',NULL,NULL,NULL),('child','demo','s',NULL,NULL),
      ('deleted','demo',NULL,1,NULL),('archive','demo',NULL,NULL,1);
    INSERT INTO message SELECT id,id,1700000000,'{"role":"user"}',NULL FROM session;
    INSERT INTO message VALUES ('a','s',1700000001,'{"role":"assistant"}',NULL),
      ('b','s',1700000002,'{"role":"assistant","summary":true}',NULL),
      ('c','s',1700000003,'{"role":"user"}',1),
      ('d','s',1700000004,'{"role":"user","text":"HIDDEN"}',NULL);
    INSERT INTO part SELECT id,id,session_id,'{"type":"text","text":"HIDDEN"}',NULL FROM message WHERE id NOT IN ('s','a','d');
    INSERT INTO part VALUES ('1','s','s','{"type":"text","text":"拟一个标题"}',NULL),
      ('2','s','s','{"type":"text","text":"HIDDEN","synthetic":true}',NULL),
      ('3','s','s','{"type":"file","text":"HIDDEN"}',NULL),
      ('4','a','s','{"type":"reasoning","text":"HIDDEN"}',NULL),
      ('5','a','s','{"type":"text","text":"春日见闻"}',NULL),
      ('6','a','child','{"type":"text","text":"HIDDEN"}',NULL),
      ('7','d','s','{"type":"text","text":"HIDDEN"}',1);`);
  return file;
}
test('DuMate desktop reads only visible local parts, respects profiles and leaves the source intact',()=>{
  const file=duMateDatabase('sample');
  const before=readFileSync(file);
  cli('recall','--local');
  expect(find('标题')).toHaveLength(1);
  for(let i=0;i<2;i++)expect(scan('dumate').sources[0].clients.dumate).toMatchObject({sessions:1,messages:2});
  expect(readFileSync(file)).toEqual(before);
  expect(find('HIDDEN')).toEqual([]);
  const row=find('标题',{role:'user'})[0];
  expect(row.harness).toBe('dumate');
  expect(find('',{session:row.id}).map(m=>m.text)).toEqual(['拟一个标题','春日见闻']);
  const second=duMateDatabase('second');
  const all=scan('dumate').sources[0].clients.dumate;
  const id=digest('dumate','partition','sample').slice(0,12);
  expect(all.accounts).toBe(2);
  expect(all.profileIds).toContain(id);
  expect(JSON.stringify(all)).not.toMatch(/sample|second|标题/);
  expect(find('标题')).toHaveLength(2);
  sql(file,"UPDATE session SET time_deleted=1 WHERE id='s'");
  scan('dumate','--profile',id);
  expect(find('标题')).toHaveLength(1);
  rmSync(second);
  cli('recall','--local');
  expect(find('标题')).toEqual([]);
});
test('DuMate desktop resolves only matching attachment chips and skips opening and progress messages',()=>{
  const file=duMateDatabase('sample');
  sql(file,`UPDATE part SET data='{"type":"text","text":"[目录.md](file:prt_doc)[封面 图.jpg](file:prt_pic)写一句导语"}' WHERE id='1';
    INSERT INTO message VALUES ('intro','s',1700000000,'{"role":"assistant","quickOpening":true}',NULL);
    INSERT INTO part VALUES
      ('prt_doc','s','s','{"type":"file","filename":"目录.md","url":"HIDDEN"}',NULL),
      ('prt_pic','s','s','{"type":"file","filename":"封面 图.jpg","preview":"HIDDEN"}',NULL),
      ('intro','intro','s','{"type":"text","text":"HIDDEN"}',NULL),
      ('progress','a','s','{"type":"text","phase":"commentary","text":"HIDDEN"}',NULL),
      ('other','s','s','{"type":"text","text":"[别名](file:prt_pic) [示例](file:prt_missing)"}',NULL);
    UPDATE part SET data='{"type":"text","phase":"final_answer","text":"春日见闻"}' WHERE id='5';`);
  expect(scan('dumate').sources[0].clients.dumate).toMatchObject({sessions:1,messages:2});
  const session=find('导语')[0].id;
  expect(find('',{session}).map(m=>m.text)).toEqual([
    '@目录.md @封面 图.jpg 写一句导语\n[别名](file:prt_pic) [示例](file:prt_missing)','春日见闻']);
  expect(find('HIDDEN')).toEqual([]);
});
test('Doubao CLI pairs, work trajectories and DuMate events remain distinct, text only and opt-in',()=>{
  const file=join(root,'pairs.json'),log=join(root,'trajectory.jsonl');
  writeFileSync(file,JSON.stringify({session_id:'test',turns:[
    {question:'提问',question_time:Date.UTC(2026,4)/1000,answer:{text:'结果',created_at:Date.UTC(2026,5)}},
    {question:'提问',answer:'结果',timestamp:Date.UTC(2026,5)}]}));
  expect(load(file,'doubao-cli').messages).toBe(4);
  write(log,[{role:'system',content:'HIDDEN'},{role:'user',content:'提问'},
    {role:'tool',content:'HIDDEN'},{role:'assistant',content:'结果',tool_calls:[{name:'HIDDEN'}]}]);
  expect(load(log,'doubao').messages).toBe(2);
  const event={type:'user.message',id:'sevt_sample',content:[{type:'text',text:'提问'}],processed_at:'2026-03-01T01:02:03Z'};
  writeFileSync(file,JSON.stringify({data:[event,event,{...event,id:'sevt_other',type:'agent.message'},
    {...event,id:'sevt_tool',type:'agent.tool_result'},{...event,id:'sevt_child',session_thread_id:'child'}],next_page:null}));
  expect(load(file,'dumate').messages).toBe(2);
  expect(find('提问',{role:'user'})).toHaveLength(4);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('',{role:'user',since:'2026-01-01'}).map(row=>row.harness)).toEqual(['doubao-cli']);
  expect(find('',{role:'assistant',since:'2026-01-01'}).map(row=>row.harness)).toEqual(['doubao-cli']);
});

test('an explicit offline office snapshot round trips dated and undated messages without enabling SSH',async()=>{
  const path=legacy();
  scan('qwenwork');
  const log=join(root,'trajectory.jsonl');
  write(log,[{role:'user',content:'undated'}]);
  load(log,'doubao-work');
  rmSync(path);
  const file=join(root,'chats.hcapsule');
  const messages=(dir:string)=>searchHistory([],{role:'user'},dir).items.map(({harness,text,time})=>({harness,text,time}));
  const before=messages(home);
  expect(cli('recall','export','--harness','qwenwork,doubao-work','-o',file)).toMatchObject({sessions:2,messages:3,encrypted:false});
  const body=gunzipSync(readFileSync(file));
  expect(body.toString()).not.toContain('HIDDEN');
  expect(body.toString()).not.toContain(root);
  const reader=receiveHistory((async function*(){yield body;})());
  await expect(reader.next()).rejects.toThrow('invalid-stream');
  const other=join(root,'receiver');
  expect((await importHistory(file,false,other)).imported).toBe(2);
  expect((await importHistory(file,false,other)).duplicates).toBe(2);
  expect(messages(other)).toEqual(before);
  expect(searchHistory(['undated'],{},other).items).toHaveLength(1);
  expect(searchHistory(['会议'],{since:'2026-01-01'},other).items).toHaveLength(1);
  writeFileSync(join(home,'history',find('会议')[0].path),'corrupt');
  const broken=join(root,'broken.hcapsule');
  expect(run('recall','export','--harness','qwenwork','-o',broken).status).toBe(1);
  expect(()=>readFileSync(broken)).toThrow();
});
test('all local accounts export by default and explicit profile exports stay narrow',()=>{
  buddy();
  const ids=['first','second'].map(name=>digest('workbuddy',name).slice(0,12));
  const both=cli('recall','--local').sources[0].clients.workbuddy;
  expect(both.accounts).toBe(2);
  expect(both.profileIds.sort()).toEqual([...ids].sort());
  for(const mode of [[],['--index']]){
    const path=join(root,'both'+mode.length+'.hcapsule');
    expect(cli('recall','export',...mode,'-o',path).sessions).toBe(2);
    const text=gunzipSync(readFileSync(path)).toString();
    expect(text).toContain('预算');
    expect(text).toContain('other two');
  }
  const file=join(root,'one.hcapsule');
  const args=['recall','export','--harness','workbuddy','-o',file];
  expect(cli(...args,'--index').history.sources[0].clients.workbuddy.accounts).toBe(2);
  rmSync(file);
  expect(cli(...args,'--profile',ids[1])).toMatchObject({sessions:1,messages:1});
  expect(gunzipSync(readFileSync(file)).toString()).not.toContain('预算');
});

test('office re-export writes overlapping imported and local sessions once while refreshing both accounts',async()=>{
  buddy();
  const first=join(root,'first.hcapsule');
  cli('recall','export','-o',first);
  home=join(root,'second-device');
  expect(cli('recall','import',first).imported).toBe(2);
  for(const mode of [[],['--index'],['--harness','workbuddy']]){
    const file=join(root,'copy-'+mode.length+'.hcapsule');
    const result=cli('recall','export',...mode,'-o',file);
    const receiver=join(root,'receiver-'+mode.length);
    expect(await importHistory(file,false,receiver)).toMatchObject({imported:2,duplicates:0});
    expect(result).toMatchObject({sessions:2,messages:4,partial:1,officeAccounts:{workbuddy:2}});
    expect(searchHistory(['other two'],{},receiver).items).toHaveLength(1);
    expect(searchHistory(['预算'],{},receiver).items).toHaveLength(2);
    if(mode.includes('--index'))expect(result.history.sources[0].clients.workbuddy).toMatchObject({sessions:2,accounts:2});
  }
});

test('office re-export refuses different versions of one session without leaving a broken archive',()=>{
  const {path}=buddy();
  const first=join(root,'first.hcapsule'),copy=join(root,'copy.hcapsule');
  cli('recall','export','-o',first);
  home=join(root,'second-device');
  cli('recall','import',first);
  writeFileSync(path,readFileSync(path,'utf8').replace('答复','修订'));
  for(const mode of [[],['--index']]){
    const result=run('recall','export',...mode,'-o',copy);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Multiple versions of one office session');
    expect(existsSync(copy)).toBe(false);
  }
  expect(find('答复',{role:'assistant'})).toHaveLength(1);
});

test('a partial QwenWork refresh cannot erase a known conversation or mix different log owners',()=>{
  const file=legacy();
  scan('qwenwork');
  const first={type:'user',sessionId:'session',uuid:'one',message:{content:'PRIVATE'}};
  write(file,[{...first,account_id:'a'},{...first,account_id:'b',uuid:'two'}]);
  expect(run('recall','--local','--harness','qwenwork').status).toBe(1);
  write(file,[{...first,isMeta:true}]);
  expect(run('recall','--local','--harness','qwenwork').status).toBe(1);
  expect(find('会议')).toHaveLength(1);
  expect(find('PRIVATE')).toHaveLength(0);
});
test('undated and invalid dates remain searchable, and mixed sequence fields retain encounter order',()=>{
  const file=join(root,'page.json');
  const row={type:'message',role:'user',content:'继续'};
  writeFileSync(file,JSON.stringify({conversation_id:'office',turns:[{turn_id:'one',items:[
    {...row,item_id:'a',sequence:1,created_at:'2026-02-30T12:00:00Z'},
    {...row,item_id:'b',content:'后续',created_at:'2026-12-01T12:00:00'},
    {...row,item_id:'c',content:'外部成员',is_from_me:false}]}]}));
  expect(load(file,'doubao-work').messages).toBe(2);
  expect(find('',{session:find('继续')[0].id}).map(m=>m.text)).toEqual(['继续','后续']);
  expect(find('',{role:'user'}).map(row=>row.time)).toEqual([null,null]);
});

function indexWebSample(){
  const path=join(root,'example.capchat');
  writeFileSync(path,JSON.stringify({format:'capsule.browser.v1',client:'gemini',conversation:'7'.repeat(64),messages:[
    {role:'user',text:'web sample',postedOn:'2026-05-03'},
    {role:'assistant',text:'undated reply'},
  ]}));
  return load(path,'gemini');
}

test('scoped native and account refreshes leave each other and dated web history intact',()=>{
  const {file}=buddy();
  const account=(name:string)=>scan('workbuddy','--profile',digest('workbuddy',name).slice(0,12));
  account('first');
  account('second');
  indexWebSample();
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  const log=join(project,'sample.jsonl');
  write(log,[{type:'session',version:3,id:'test'},
    {type:'message',id:'a',message:{role:'user',content:'local sample'}}]);
  scan('pi');
  rmSync(log);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE user_id='first'");
  account('first');
  expect(find('预算')).toHaveLength(0);
  expect(find('local sample')).toHaveLength(1);
  expect(find('other two')).toHaveLength(1);
  expect(find('web sample',{year:'2026'})).toHaveLength(1);
  scan('pi');
  expect(find('local sample')).toHaveLength(0);
  expect(find('other two')).toHaveLength(1);
  expect(find('web sample')).toHaveLength(1);
  expect(historyStatus(home)).toMatchObject({status:'scoped',web:{gemini:{dated:1,undated:1}}});
});

test('all includes indexed office imports and a mixed offline archive preserves identities, dates and repeat imports',async()=>{
  indexWebSample();
  const input=join(root,'pairs.json');
  writeFileSync(input,JSON.stringify([{query:'office sample',response:'office reply'}]));
  load(input,'doubao');
  const event={type:'user.message',id:'sevt_sample',content:[{type:'text',text:'enterprise sample'}]};
  writeFileSync(input,JSON.stringify({data:[event],next_page:null}));
  expect(load(input,'dumate').messages).toBe(1);
  const path=join(root,'selected.hcapsule'),standard=join(root,'standard.hcapsule');
  expect(cli('recall','export','--index','--harness','all','-o',standard)).toMatchObject({sessions:3});
  const all=join(root,'all-receiver');
  expect(await importHistory(standard,false,all)).toMatchObject({imported:3});
  expect(searchHistory([],{harness:'dumate'},all).items[0].text).toBe('enterprise sample');
  expect(gunzipSync(readFileSync(standard)).toString()).toContain('office sample');
  expect(cli('recall','export','--harness','gemini,doubao','--index','-o',path)).toMatchObject({sessions:2,messages:4});
  const copy=join(root,'receiver');
  expect(await importHistory(path,false,copy)).toMatchObject({imported:2,duplicates:0});
  expect(await importHistory(path,false,copy)).toMatchObject({imported:0,duplicates:2});
  expect(searchHistory([],{harness:'doubao'},copy).items[0]).toMatchObject({harness:'doubao-cli',time:null});
  expect(searchHistory([],{year:'2026'},copy).items.map(m=>m.text)).toEqual(['web sample']);
  expect(historyStatus(copy,new Date(),2026)).toMatchObject({lastLocalScanAt:null,annual:{clients:{gemini:{messages:1}}}});
  const bytes=gunzipSync(readFileSync(path));
  const ssh=receiveHistory((async function*(){yield bytes;})());
  await expect(ssh.next()).rejects.toThrow('invalid-stream');
});

test('invalid selectors fail before collection or publishing an archive',()=>{
  const file=join(root,'blocked.hcapsule'),id='a'.repeat(12);
  for(const args of [
    ['--local','--harness','workbuddy','--web-range','year'],
    ['--local','--harness','codex','--profile',id],
    ['--local','--harness','workbuddy','--profile',id,'--profile',id],
    ['--host','unused','--harness','workbuddy'],
    ['export','--harness','all','--profile',id,'-o',file],
    ['export','--harness','gemini,doubao','--profile',id,'--index','-o',file],
    ['export','--harness','workbuddy','--harness','gemini','-o',file],
  ])expect(run('recall',...args).status).not.toBe(0);
  expect(historyStatus(home).status).toBe('missing');
  expect(()=>readFileSync(file)).toThrow();
});
