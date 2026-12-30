import {expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {load,save} from '../src/image.ts';
import {MIGRATION_STATE_TYPE} from '../src/migration-state.ts';
import {rowsFromFile,writeJsonRows} from '../src/session-io.ts';
import {Store} from '../src/store.ts';
import type {Harness,RecordValue} from '../src/types.ts';

const todos=[{content:'Proofread the dependency table',status:'pending' as const}];
const model='deepseek-v4-flash';
const upstream=(env:string,path:string)=>{
  const root=process.env[env];
  if(!root)throw new Error('The platform context oracle requires '+env);
  return import(pathToFileURL(join(root,path)).href);
};

// Changing only the manifest platform forces the actual restore path locally.
// These tests exercise native encoders; physical two-machine timing is a separate probe.
for(const target of ['pi','dsh','codex','claude'] as Harness[]) {
  test('restore delivers a changed platform to '+target+' without a fabricated assistant answer',async()=>{
    const root=mkdtempSync(join(tmpdir(),'capsule-platform-context-'));
    try{
      const cwd=join(root,'project');mkdirSync(cwd);
      const source=join(root,'pi.jsonl'),sid=randomUUID(),store=new Store(join(root,'store'));
      const rows=[...convertSessionRows({},[
        {role:'user',content:'Check the release.'},{role:'assistant',content:'Ready.'},
      ],{},'pi',cwd,sid,[])];
      rows.push({type:'custom',id:randomUUID(),parentId:rows.at(-1)!.id,timestamp:new Date(0).toISOString(),
        customType:MIGRATION_STATE_TYPE,data:{version:1,todos}});
      writeJsonRows(source,rows);
      const captured=save(store,{harness:'pi',session:source,workspace:cwd,statCache:false});
      const image=store.image(captured.image),remote=store.putJson({...image,platform:{os:process.platform==='linux'?'darwin':'linux',arch:process.arch}});
      const restored=load(store,remote,join(root,'cross'),target);
      const notice=restored.platform.notice!;
      expect(notice).toBeString();
      const transcript=[...rowsFromFile(restored.session)];
      const notes=transcript.filter(row=>JSON.stringify(row).includes(notice));
      expect(notes).toHaveLength(1);
      const note=notes[0];
      if(target==='pi'){
        expect(note).toMatchObject({type:'custom_message',display:false,content:[{type:'text',text:notice}]});
        const {SessionManager}=await upstream('AGENT_GO_PI_RUNTIME','packages/coding-agent/src/core/session-manager.ts');
        const messages=SessionManager.open(restored.session).buildSessionProjection().messages;
        expect(messages.filter((m:RecordValue)=>m.role==='custom')).toMatchObject([{display:false,content:[{text:notice}]}]);
      } else if (target==='codex'){
        expect(note.payload).toMatchObject({type:'message',role:'developer'});
        const task=transcript.find(row=>JSON.stringify(row).includes(todos[0].content));
        expect(task?.payload).toMatchObject({type:'message',role:'user'});
        expect(transcript.some(row=>row.payload?.type==='user_message' && JSON.stringify(row).includes(todos[0].content))).toBe(false);
      } else if (target==='claude'){
        expect(note).toMatchObject({type:'user',isMeta:true,message:{role:'user'}});
        expect(note.message.content[0].text).toContain(JSON.stringify(todos));
        expect(transcript.some(r=>r.uuid===note.parentUuid)).toBe(true);
        expect(transcript.at(-1)).toMatchObject({type:'assistant',parentUuid:note.uuid});
        expect(save(store,{harness:target,session:restored.session,workspace:restored.workspace,statCache:false}).image).toBeTruthy();
      } else {
        expect(note).toMatchObject({type:'user/message',surfaceOp:'append',data:{role:'user',source:{kind:'plugin:capsule'}}});
        expect(transcript.at(-1)?.type).toBe('turn/end');
        expect(transcript.filter(r=>r.type==='todo/write').at(-1)?.data.todos).toEqual(todos);
        const rt='AGENT_GO_DSH_RUNTIME';
        const {SessionLogScanner}=await upstream(rt,'packages/session/session-persistence-jsonl/src/format.ts');
        const {Session}=await upstream(rt,'packages/core/session/src/index.ts');
        const {resolveAdapterOptions}=await upstream(rt,'packages/llm/llm-deepseek/src/config.ts');
        const {serialize}=await upstream(rt,'packages/llm/llm-deepseek/src/serialize.ts');
        const bytes=readFileSync(restored.session),headEnd=bytes.indexOf(10)+1;
        const scanner=new SessionLogScanner(bytes.subarray(0,headEnd),'strict');
        scanner.write(bytes.subarray(headEnd));
        const scanned=scanner.finish();
        const session=Session.create(transcript[0].id,scanned.events,scanned.meta,scanned.inheritedEventCount);
        const context=session.deriveMessages();
        const connection=resolveAdapterOptions({models:[{id:model,systemPromptUpdate:'in-history'}]});
        const wire=serialize({provider:'deepseek-official',model,messages:context},connection,context,new Map(),()=>undefined);
        expect(wire.messages.filter((m:RecordValue)=>m.role==='assistant')).toMatchObject([{content:[{text:'Ready.'}]}]);
        const hidden=wire.messages.filter((m:RecordValue)=>m.role==='user').find((m:RecordValue)=>JSON.stringify(m).includes(notice));
        expect(JSON.stringify(hidden)).toContain(todos[0].content);
        const localDSH=save(store,{harness:'dsh',session:restored.session,workspace:restored.workspace,statCache:false});
        const otherPlatform=store.putJson({...store.image(localDSH.image),platform:store.image(remote).platform});
        const sameHarness=load(store,otherPlatform,join(root,'dsh-to-dsh'),'dsh');
        const native=[...rowsFromFile(sameHarness.session)];
        expect(native.at(-1)?.type).toBe('turn/end');
        expect(native.filter(r=>r.type==='todo/write').at(-1)?.data.todos).toEqual(todos);
        expect(native.filter(r=>r.type==='assistant/message')).toHaveLength(1);
      }
      const local=load(store,captured.image,join(root,'same-os'),target);
      expect(local.platform.changed).toBe(false);
      expect(readFileSync(local.session,'utf8')).not.toContain('[Capsule host change]');
      if(target!=='pi')expect(readFileSync(local.session,'utf8')).toContain(todos[0].content);
    }finally{rmSync(root,{recursive:true,force:true});}
  });
}
