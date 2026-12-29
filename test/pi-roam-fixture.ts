import {onTestFinished} from 'bun:test';
import {mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {piRoamHome} from '../src/harnesses/catalog.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import definitions from './fixtures/pi-roam-schema.json';

// Chord 4 definition metadata from the Pi Roam reset manifest at d9f5a45.
// All content and database files are synthesized for each case.
function create(path:string,worker:boolean,cleanup:(()=>void)[]){
  mkdirSync(dirname(path),{recursive:true});
  const db=new DatabaseSync(path);
  let closed=false;
  const close=()=>{if(!closed)db.close();closed=true;};
  cleanup.push(close);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE chord_store_schema(singleton INTEGER PRIMARY KEY, version INTEGER);
    INSERT INTO chord_store_schema VALUES(1,4);
    CREATE TABLE chord_meta(singleton INTEGER PRIMARY KEY,last_seq INTEGER,next_id INTEGER,outbox INTEGER,outbox_floor INTEGER);
    INSERT INTO chord_meta VALUES(1,100,200,1,0);
    CREATE TABLE chord_tables(name TEXT PRIMARY KEY,definition TEXT);
    CREATE TABLE chord_documents(id INTEGER PRIMARY KEY, owner TEXT, namespace TEXT, kind TEXT, key TEXT, history TEXT,
      created_at INTEGER, retired_at INTEGER, meta TEXT, revision INTEGER, version INTEGER, fingerprint TEXT, host TEXT);
    CREATE TABLE chord_revisions(document_id INTEGER,seq INTEGER,kind TEXT,version INTEGER,content TEXT,PRIMARY KEY(document_id,seq));
    CREATE TABLE chord_outbox(writes TEXT);
    INSERT INTO chord_outbox VALUES('excluded-outbox');`);
  const tables=definitions.filter(t=>t.table.startsWith('pi.harness.')===worker);
  for(const def of tables){
    db.prepare('INSERT INTO chord_tables VALUES(?,?)').run(def.table,JSON.stringify(def));
    const columns=['"$v" INTEGER'];
    for(const [name,col] of Object.entries(def.columns)){
      columns.push('"'+name+'" '+(['str','json'].includes(col.type)?'TEXT':'INTEGER'));
      if(col.type==='json')columns.push('"'+name+'$v" INTEGER');
    }
    db.exec('CREATE TABLE "'+def.table+'" ('+columns.join(',')+',PRIMARY KEY ('+def.key.join(',')+')) STRICT');
  }
  function put(name:string,values:Record<string,unknown>){
    const def=tables.find(t=>t.table.endsWith(':'+name))!;
    const row:Record<string,string|number>={$v:def.version};
    for(const [key,col] of Object.entries(def.columns)){
      const value=values[key];
      if(col.type==='json'){
        row[key]=JSON.stringify(value===undefined?null:value);
        row[key+'$v']=1;
      }else row[key]=typeof value==='string'||typeof value==='number'?value:col.type==='str'?'':0;
    }
    db.prepare('INSERT OR REPLACE INTO "'+def.table+'" ("'+Object.keys(row).join('","')+'") VALUES ('+Object.keys(row).map(()=>'?').join(',')+')').run(...Object.values(row));
  }
  return {db,put,close,path};
}

export function fixture(workspace?:string){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'roam-')));
  const cleanup:(()=>void)[]=[];
  onTestFinished(()=>{
    try{for(const close of cleanup)close();}
    finally{rmSync(root,{recursive:true,force:true});}
  });
  const home=join(root,'home'),project=workspace??join(root,'project'),pis=piRoamHome({},home);
  if(!workspace)mkdirSync(project);
  const instance=join(pis,'default');
  const server=create(join(instance,'server','store.sqlite'),false,cleanup);
  function addSession(session:string,local=true,folder=project){
    const machine=local?'here':'elsewhere',location={machine,folder},run={kind:'idle'},agentThing='thing-'+session;
    server.put('pi.things.things',{thing:machine,kind:local?'pi.environments.this-device':'pi.ssh.machine',name:'This device'});
    server.put('pi.things.things',{thing:agentThing,kind:'pi.sessions.agent'});
    server.put('pi.sessions.agents',{agentThing,session,main:'10',machine,location,run,lastMessageAt:100,answeredAt:100,seq:2});
    server.put('pi.sessions.conversations',{agentThing,conversation:'10',location,run,lastActivityAt:100});
    const worker=create(join(instance,'workers',session,'store.sqlite'),true,cleanup);
    const {db,put}=worker;
    function documents(conversation:number){
      for(const [key,kind,version,content] of [[conversation+1,'pi.live',4,'{}'],[conversation+2,'pi.inbox',1,'{"items":[]}']] as const){
        put('record_ids',{id:key,record_type:'document'});
        db.prepare("INSERT INTO chord_documents VALUES(?,'pi.harness.durable',?,?,'','latest',1,NULL,NULL,1,?,'',NULL)")
          .run(key,'conversation:'+conversation,kind,version);
        db.prepare("INSERT INTO chord_revisions VALUES(?,1,'base',?,?)").run(key,version,content);
      }
    }
    documents(10);
    function append(id:number,conversationId:number,values:Record<string,unknown>){
      put('entries',{id,conversation_id:conversationId,commit_seq:id,record:{id,conversationId,...values}});
      put('record_ids',{id,record_type:'entry'});
      if(values.head)put('entry_heads',{id,conversation_id:conversationId});
    }
    for(const id of [1,10]){
      put('record_ids',{id,record_type:'conversation'});
      put('conversations',{id,record:id===1?{id}:{id,parent:{conversationId:1,at:6}}});
    }
    const input=(content:string)=>({kind:'pi.user',model:[{role:'user',content}]});
    const answer=(text:string)=>({kind:'pi.assistant',model:[{role:'assistant',content:[{type:'text',text}],stopReason:'stop'}]});
    append(2,1,input('excluded-old'));
    append(3,1,{kind:'pi.reset',head:3});
    append(4,1,input('excluded-before-summary'));
    append(5,1,input('inherited'));
    append(6,1,answer('parent answer'));
    append(7,1,input('excluded-late'));
    append(13,10,{kind:'pi.compaction',head:5,model:[{role:'user',content:'kept summary'}]});
    append(14,10,{kind:'pi.harness.input',model:[{role:'user',content:['excluded-sender','question '+session].map(text=>({type:'text',text}))}],
      data:{author:{kind:'person'}}});
    append(15,10,{kind:'pi.assistant',model:[{role:'assistant',content:[{type:'toolCall',id:'read',
      name:'read',arguments:{path:'read.txt',extra:'excluded-argument'}}],stopReason:'toolUse'}]});
    append(16,10,{kind:'pi.tool-result',model:[{role:'toolResult',toolCallId:'read',content:'excluded-result'}]});
    append(17,10,answer('final answer'));
    put('record_ids',{id:18,record_type:'task'});
    put('record_ids',{id:19,record_type:'submission'});
    put('tasks',{id:18,conversation_id:10,kind:'generation',status:'terminal',record:{id:18,conversationId:10,kind:'generation',
      background:false,abortRequested:false,state:{status:'terminal',outcome:'excluded-task'}}});
    put('submissions',{id:19,conversation_id:10,status:'done',record:{id:19,conversationId:10,status:'done',type:'input',entry:14,answer:17}});
    function fork(key=30,parent:{conversationId:number;at:number}|null={conversationId:10,at:17}){
      // setMain registers ownerless conversations without the subagent fork flag.
      server.put('pi.sessions.conversations',{agentThing,conversation:String(key),location,run,forked:0,lastActivityAt:100});
      put('record_ids',{id:key,record_type:'conversation'});
      put('conversations',{id:key,record:{id:key,...(parent?{parent}:{})}});
      documents(key);
      append(key+3,key,input('branch prompt '+key));
      append(key+4,key,answer('branch answer '+key));
    }
    return {...worker,append,answer,fork};
  }
  const worker=addSession('sample');
  return {root,home,pis,instance,project,server,worker,addSession,onCleanup:(close:()=>void)=>cleanup.push(close)};
}
