import {expect,onTestFinished,test} from 'bun:test';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {argumentsFor} from '../integrations/pi-roam/actions.ts';
import {appendHistory,drafts,history,marker,type Draft} from '../integrations/pi-roam/history.ts';
import {acknowledgement,drain,enqueue,inbox,listen,type Bridge} from '../integrations/pi-roam/inbox.ts';
import {activeTranscript} from '../src/harnesses/pi-roam/durable.ts';

const lines=[{role:'user',text:'question'},{role:'assistant',text:'answer'}];
const image='b'.repeat(64);

function fixture(){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'roam-inbox-')));
  onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
  const workspace=join(root,'project'),instance=join(root,'instance');
  mkdirSync(workspace);
  const queue=inbox(root,instance);
  const submit=()=>enqueue(queue,image,workspace,lines);
  const sessions=new Map<string,Draft[]>();
  const bridge:Bridge={
    async create(){
      const id='session-'+sessions.size;
      sessions.set(id,[]);
      return id;
    },
    async commit(session,{key,lines}){
      const entries=sessions.get(session)!;
      await appendHistory({
        first:async()=>entries[0],idle:async()=>true,
        append:async entry=>{entries.push(entry);},
      },key,lines);
    },
  };
  return {root,workspace,queue,submit,sessions,bridge};
}

test('Roam plugin exposes only owner commands and a server-only worker contract',()=>{
  const read=(path:string)=>readFileSync(join(import.meta.dir,'../integrations/pi-roam',path),'utf8');
  expect(JSON.parse(read('plugin.json'))).toMatchObject({name:'agentcapsule.capsule',requires:expect.arrayContaining(['pi.harness','pi.sessions'])});
  expect(read('plugin.ts')).toContain('plugin("agentcapsule.capsule")');
  expect(read('contract.ts')).toContain("oneOf('sessions','save','export','inspect','load')");
  expect(read('server.ts')).toContain('admit:admitOwner');
  expect(read('server.ts')).toContain('shared:false');
  expect(read('server.ts')).toContain('ThisDevice.name');
  expect(read('worker.ts')).toContain("principal.kind==='server'");
  expect(read('worker.ts')).toContain('conversation.commit');
  expect(read('web.tsx')).toContain('useCommand(');
  for(const label of ['Sessions','Save','Export','Inspect','Load'])expect(read('web.tsx')).toContain('Capsule '+label);
  for(const path of ['server.ts','worker.ts','web.tsx','actions.ts','history.ts'])
    expect(read(path)).not.toMatch(/\bsubmit\s*\(|\.runModel\(|sqlite|outbox|SlashRewrites/i);
  expect(argumentsFor('sessions','')).toEqual(['sessions','pi-roam']);
  expect(argumentsFor('save','sample@default:1')).toEqual(['save','sample@default:1','--harness','pi-roam','-c','text']);
  expect(argumentsFor('inspect','local')).toEqual(['inspect','local']);
  expect(argumentsFor('export','local').slice(0,3)).toEqual(['export','local','-o']);
  expect(argumentsFor('load','local').slice(0,4)).toEqual(['load','local','--to','pi-roam']);
  for(const value of ['--store','../outside','remote:ref','name && command'])expect(()=>argumentsFor('load',value)).toThrow();
  expect(()=>argumentsFor('save','1')).toThrow();
});

test('Durable import keeps the active reset and text but cannot accept tasks or unfinished history',async()=>{
  const records=drafts(image,[{role:'user',text:'summary',summary:true},...lines],1);
  expect(records.map(row=>row.kind)).toEqual([marker,'pi.reset','pi.user','pi.assistant']);
  const stored=records.map((row,i)=>({...row,id:i+1,...('head' in row && row.head?{head:i+1}:{})}));
  const messages=activeTranscript(JSON.parse(JSON.stringify(stored))).messages;
  expect(messages[0].capsuleCompactionContext).toBe(true);
  expect(messages.map(row=>row.role)).toEqual(['user','user','assistant']);
  for(const invalid of [[lines[0]],[],[{role:'system',text:'instruction'},...lines],
    [lines[0],{...lines[1],toolCall:{}}],[{...lines[0],approval:true},lines[1]],
    [{...lines[0],credentials:{}},lines[1]],[{...lines[0],task:{}},lines[1]]])
    expect(()=>history(invalid)).toThrow();
  for(const first of [undefined,{kind:'pi.user'},{kind:marker,data:{key:'other'}}]){
    let count=0;
    await expect(appendHistory({first:async()=>first,idle:async()=>false,append:async()=>{count++;}},image,lines)).rejects.toThrow();
    expect(count).toBe(0);
  }
});

test('offline requests are private, instance scoped and consumed on plugin start',async()=>{
  const {root,queue,workspace,submit,sessions,bridge}=fixture();
  const job=submit();
  expect(submit().key).toBe(job.key);
  expect((await acknowledgement(job)).status).toBe('queued');
  expect(lstatSync(job.request).mode&0o777).toBe(0o600);
  await drain(inbox(root,join(root,'other')),bridge);
  expect(sessions.size).toBe(0);
  const stop=new AbortController();
  const running=listen(queue,bridge,stop.signal);
  try{
    expect(await acknowledgement(job)).toMatchObject({status:'registered',workspace,sessionId:'session-0'});
    expect(existsSync(job.request)).toBe(false);
    expect((await acknowledgement(submit())).sessionId).toBe('session-0');
    expect(sessions.size).toBe(1);
  }finally{stop.abort();await running;}
});

test('online import retries a lost worker reply without allocating or appending twice',async()=>{
  const {queue,submit,sessions,bridge}=fixture();
  let attempts=0;
  const commit=bridge.commit;
  bridge.commit=async(id,job)=>{
    await commit(id,job);
    if(++attempts===1)throw new Error('reply lost');
  };
  const stop=new AbortController();
  const running=listen(queue,bridge,stop.signal);
  try{
    const request=submit();
    const receipt=await acknowledgement(request);
    expect(receipt.status).toBe('registered');
    expect(sessions.size).toBe(1);
    expect(attempts).toBe(2);
    expect(sessions.get(receipt.sessionId!)?.map(row=>row.kind)).toEqual([marker,'pi.user','pi.assistant']);
  }finally{stop.abort();await running;}
});

test('restart resumes the original allocation and blocks ambiguous session creation',async()=>{
  const {queue,submit,bridge,sessions}=fixture();
  const request=submit(),stop=new AbortController();
  await drain(queue,{...bridge,async commit(){stop.abort();throw new Error('interrupted');}},stop.signal);
  expect((await acknowledgement(request)).status).toBe('queued');
  await Promise.all([drain(queue,bridge),drain(queue,bridge)]);
  expect(sessions.size).toBe(1);
  expect((await acknowledgement(request)).status).toBe('registered');
  const other=fixture(),unknown=other.submit();
  await drain(other.queue,{...other.bridge,async create(){throw new Error('unknown outcome');}});
  await drain(other.queue,other.bridge);
  expect((await acknowledgement(unknown)).status).toBe('failed');
  expect(other.sessions.size).toBe(0);
});

test('workspace replacement, symlinks and tampered requests fail before session creation',async()=>{
  for(const attack of ['replace','tamper','link']){
    const {queue,workspace,submit,bridge,sessions}=fixture();
    const job=submit();
    if(attack==='tamper')writeFileSync(job.request,readFileSync(job.request,'utf8').replace('question','other'));
    else{
      renameSync(workspace,workspace+'-old');
      if(attack==='link')symlinkSync(workspace+'-old',workspace);
      else mkdirSync(workspace);
    }
    await drain(queue,bridge);
    expect((await acknowledgement(job)).status).toBe('failed');
    expect(sessions.size).toBe(0);
  }
});
