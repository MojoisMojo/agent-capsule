import {spawnSync} from 'node:child_process';
import {expect,test} from 'bun:test';
import {appendFileSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered} from '../src/session-discovery.ts';
import {writeJsonRows} from '../src/session-io.ts';
import {sourceNative,question,answer,followup,finalAnswer} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';
import {projection,t3Fixture} from './t3code-fixture.ts';

function link(f:ReturnType<typeof t3Fixture>,host:'codex'|'claude',custom=false){
  const rows=sourceNative(host,f.cwd),driver=host==='codex'?'codex':'claudeAgent';
  const id=host==='codex'?(rows[0].payload as {id:string}).id:String(rows[0].sessionId);
  const root=join(f.root,custom?'alternate':'.'+host);
  const directory=host==='codex'?join(root,'sessions','2026','01','01'):join(root,'projects',claudeProjectDirectory(f.cwd));
  mkdirSync(directory,{recursive:true});
  const session=join(directory,(host==='codex'?'rollout-demo-':'')+id+'.jsonl');
  if(host==='codex'){
    const event=(type:string)=>({type:'event_msg',timestamp:rows[0].timestamp,payload:{type}});
    rows.splice(1,0,event('task_started'));
    rows.splice(-3,0,event('task_complete'),event('task_started'));
    rows.push(event('task_complete'));
  }
  writeJsonRows(session,rows);
  if(custom)writeFileSync(join(f.directory,'settings.json'),JSON.stringify({
    providerInstances:{alternate:{driver,config:{homePath:root}}},
  }));
  for(const table of ['threads','runs'])f.db.prepare('UPDATE '+projection+table+' SET provider_instance_id=?').run(custom?'alternate':driver);
  const data={nativeThreadRef:{driver,nativeId:id,strength:'strong'}};
  f.db.prepare('UPDATE '+projection+'provider_threads SET driver=?,provider_instance_id=?,payload_json=?')
    .run(driver,custom?'alternate':driver,JSON.stringify(data));
  return {session,id,data};
}

for(const host of ['codex','claude'] as const){
  test('T3 '+host+' verified native continuation is linked once and saved through the existing adapter',async()=>{
    const f=t3Fixture();
    try{
      f.add('thread-a',{},[question,answer,followup,finalAnswer]);
      const {session,id}=link(f,host);
      const rows=await discoverSessions(f.cwd,{env:f.env});
      expect(rows.map(r=>r.harness)).toEqual(['t3code']);
      const row=pickDiscovered(rows,id);
      expect(row.nativeProvider).toBe(host);
      expect(row.id).toBe('thread-a');
      const run=(args:string[])=>{
        const result=spawnSync(process.execPath,[join(import.meta.dir,'../src/cli.ts'),...args,'--json'],{
          cwd:f.cwd,env:{PATH:process.env.PATH,...f.env},encoding:'utf8',
        });
        expect(result.status,result.stderr).toBe(0);
        return JSON.parse(result.stdout);
      };
      const listed=run(['sessions','t3code','--dir',f.cwd]);
      expect(listed.sessions[0]).toMatchObject({id:'thread-a',harness:'t3code',nativeProvider:host,nativeId:id});
      const archive=join(f.root,'bridge.capsule');
      const result=run(['save','1','-t','native','-o',archive]);
      expect(new Store(join(f.env.CAPSULE_HOME,'store')).image(result.image)).toMatchObject({harness:host,content:{chat:'full'}});
      const store=new Store(join(f.root,'store'));
      const saved=save(store,{...row,record:row.record,content:{chat:'full',skills:'none',paths:'keep'}});
      const image=store.image(saved.image);
      expect(image.harness).toBe(host);
      const records=Buffer.concat(image.native.map(chunk=>readFileSync(store.objectPath(chunk)))).toString();
      expect(records).toContain('console ready');
      expect(records).toContain(id);
      expect((await discoverSessions(f.cwd,{env:f.env,harness:host}))[0].id).toBe(id);
      appendFileSync(session,'\n');
      expect(()=>assertSessionUnchanged(row)).toThrow('changed');
    }finally{f.close();}
  });
}

test('T3 bridge requires a matching profile, full visible history and a strong identity',async()=>{
  const f=t3Fixture();
  try{
    f.add('thread-a',{},[question,answer,followup,finalAnswer]);
    const {data}=link(f,'codex',true);
    const resolve=async()=>(await discoverSessions(f.cwd,{env:f.env,harness:'t3code'}))[0];
    const strong=await resolve();
    expect(strong.nativeProvider).toBe('codex');
    f.db.prepare('UPDATE '+projection+'provider_threads SET payload_json=?')
      .run(JSON.stringify({nativeThreadRef:{...data.nativeThreadRef,strength:'weak'}}));
    expect(()=>assertSessionUnchanged(strong)).toThrow('changed');
    expect((await resolve()).nativeProvider).toBeUndefined();
    f.db.prepare('UPDATE '+projection+'provider_threads SET payload_json=?').run(JSON.stringify(data));
    f.db.exec("UPDATE "+projection+"messages SET payload_json='{\"text\":\"different\"}' WHERE message_id='thread-a-m1'");
    expect((await resolve()).nativeProvider).toBeUndefined();
    f.db.prepare('UPDATE '+projection+"messages SET payload_json=? WHERE message_id='thread-a-m1'").run(JSON.stringify({text:answer}));
    expect((await resolve()).nativeProvider).toBe('codex');
    f.db.exec("UPDATE "+projection+"runs SET provider_instance_id='other'");
    expect((await resolve()).nativeProvider).toBeUndefined();
    f.db.exec("UPDATE "+projection+"runs SET provider_instance_id='alternate'");
    f.db.prepare('UPDATE '+projection+'provider_threads SET payload_json=?').run(JSON.stringify({...data,appThreadId:'different'}));
    expect((await resolve()).nativeProvider).toBeUndefined();
    f.db.prepare('UPDATE '+projection+'provider_threads SET payload_json=?').run(JSON.stringify(data));
    const restored=await resolve();
    expect(restored.nativeProvider).toBe('codex');
    writeFileSync(join(f.directory,'settings.json'),'{}');
    expect(()=>assertSessionUnchanged(restored)).toThrow('changed');
    expect((await resolve()).nativeProvider).toBeUndefined();
  }finally{f.close();}
});
