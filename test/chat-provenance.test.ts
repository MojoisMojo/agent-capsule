import {expect, test} from 'bun:test';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {save, saveCapture, load} from '../src/image.ts';
import {captureSession} from '../src/adapter.ts';
import {Store} from '../src/store.ts';

const summary='Earlier measurements found a 12 ms wait.';
const same='resume';

function piSession(cwd:string) {
  const timestamp='2026-01-01T00:00:00.000Z';
  const entries=[
    {type:'message',message:{role:'user',content:'earlier input',timestamp:0}},
    {type:'compaction',summary,firstKeptEntryId:'2',tokensBefore:50},
    {type:'custom_message',customType:'extension',content:same,display:false},
    {type:'custom_message',customType:'legacy-extension',content:'invisible legacy text'},
    {type:'message',message:{role:'user',content:same,timestamp:0}},
    {type:'custom_message',customType:'visible-note',content:'visible note',display:true},
    {type:'message',message:{role:'assistant',content:[{type:'text',text:'Ready.'}],provider:'fixture',model:'demo'}},
  ];
  return [{type:'session',version:3,id:'pi-provenance',timestamp,cwd},
    ...entries.map((entry,index)=>({...entry,id:String(index),parentId:index?String(index-1):null,timestamp}))];
}

function dshSession(cwd:string) {
  const text=(text:string)=>[{type:'text',text}];
  const user=(id:string,kind:string,value:string)=>({id,role:'user',source:{kind},content:text(value)});
  const start={type:'turn/start',data:{turn:1}};
  const closed={type:'turn/end',data:{turn:1,reason:{kind:'completed'}}};
  const identity={compactionId:'shrink',sourceCommandId:'compact-command'};
  const step={turn:2,step:1};
  const entries=[start,
    {type:'user/message',surfaceOp:'append',data:user('old','user','earlier input')},
    {type:'compaction/start',data:{...identity,turn:1}},
    {type:'compaction/summary',data:{...identity,summary:text(summary),shadowedRange:{start:1,end:1},
      shadowedSeqs:[1],shadowedTokenCount:20,provider:'fixture',model:'demo'}},
    {type:'user/message',surfaceOp:{op:'replace',startSeq:1,endSeq:1},sourceEventSeqs:[1,2,3],
      data:{...user('checkpoint','compact-checkpoint',summary),source:{kind:'compact-checkpoint',...identity}}},
    {type:'compaction/end',data:{...identity,turn:1}},closed,
    {type:'turn/start',data:{turn:2}},{type:'step/start',data:step},
    {type:'user/message',surfaceOp:'append',data:user('generated','runtime-context',same)},
    {type:'user/message',surfaceOp:'append',data:user('human','user',same)},
    {type:'assistant/message',surfaceOp:'append',data:{...step,stream:[],message:{id:'answer',role:'assistant',
      source:{kind:'model',provider:'fixture',model:'demo'},content:text('Ready.')}}},
    {type:'step/end',data:step},{...closed,data:{...closed.data,turn:2}},
  ];
  return [{type:'session',version:4,id:'dsh-provenance',createdAt:0,isSeeded:false,delegationDepth:0,cwd},
    ...entries.map((event,seq)=>({...event,seq,time:seq}))];
}

for(const source of ['pi','dsh'] as const) {
  test(source+' keeps human, hidden and condensed rows separate across receivers',()=>{
    const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-visibility-'));
    try {
      const workspace=join(root,'work'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
      mkdirSync(workspace);
      const entries=source==='pi'?piSession(workspace):dshSession(workspace);
      writeFileSync(session,entries.map(e=>JSON.stringify(e)).join('\n')+'\n');
      const saved=save(store,{harness:source,session,workspace,workspaceMode:'none'}), image=store.image(saved.image);
      const memory=captureSession(source,undefined,session);
      expect(JSON.stringify(memory.context.messages)).not.toMatch(/capsule(?:Host|Compaction)Context/);
      const second=saveCapture(store,memory,{session,workspace,workspaceMode:'none'});
      expect(store.image(second.image).view).toEqual(image.view);
      const hidden=image.view.hiddenUserRows!;
      expect(hidden.length).toBe(source==='pi'?2:1);
      expect(image.view.summaryRows?.length).toBe(1);
      const authored=image.view.messages.filter((id,i)=>!hidden.includes(i) && JSON.stringify(store.json(id)).includes(same));
      expect(authored.length).toBe(1);
      for(const target of ['pi','dsh','claude','codex'] as const) {
        if(target===source)continue;
        const result=load(store,saved.image,join(root,target),target);
        const rows=readFileSync(result.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
        let condensed:any,human:any[];
        if(target==='pi') {
          condensed=rows.find(r=>r.type==='custom_message' && r.display===false);
          human=rows.filter(r=>r.type==='message' && r.message.role==='user');
        }else if(target==='dsh') {
          condensed=rows.find(r=>r.type==='user/message' && r.data.source.kind==='capsule.compaction-summary');
          human=rows.filter(r=>r.type==='user/message' && r.data.source.kind==='user');
        }else if(target==='claude') {
          condensed=rows.find(r=>r.type==='user' && r.isMeta && r.capsuleCompactionContext);
          human=rows.filter(r=>r.type==='user' && !r.isMeta);
        }else {
          condensed=rows.find(r=>r.type==='response_item' && r.payload.role==='user' && r.payload.capsuleCompactionContext);
          human=rows.filter(r=>r.type==='event_msg' && r.payload.type==='user_message');
        }
        expect(JSON.stringify(condensed)).toContain(summary);
        expect(human.filter(r=>JSON.stringify(r).includes(same))).toHaveLength(1);
        expect(JSON.stringify(human)).not.toContain(summary);
        expect(JSON.stringify(rows)).not.toContain('invisible legacy text');
        if(source==='pi')expect(JSON.stringify(human)).toContain('visible note');
        if(target!=='claude') {
          // The next capture must retain its provenance after the first hop.
          const captured=save(store,{harness:target,workspace:result.workspace,session:result.session,workspaceMode:'none'});
          expect(store.image(captured.image).view.summaryRows).toHaveLength(1);
        }
      }
    } finally {rmSync(root,{recursive:true,force:true});}
  });
}
