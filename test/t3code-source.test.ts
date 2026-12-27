import {createHash} from 'node:crypto';
import {test,expect} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {validateDistributionGraph} from '../src/distribution.ts';
import {readThread} from '../src/harnesses/t3code/database.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {assertSessionUnchanged,discoverSessions} from '../src/session-discovery.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {projection,t3Fixture} from './t3code-fixture.ts';

function cli(f:ReturnType<typeof t3Fixture>,...args:string[]){
  const result=spawnSync(process.execPath,[join(import.meta.dir,'../src/cli.ts'),...args,'--json'],{
    cwd:f.cwd,encoding:'utf8',env:{PATH:process.env.PATH,...f.env},
  });
  if(result.status!==0)throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

test('detected T3 installs its skill by default and the skill commands capture the selected idle thread',()=>{
  const f=t3Fixture();
  try{
    f.add('thread-a');
    expect(cli(f,'setup').hosts.t3code.status).toBe('installed');
    expect(cli(f,'setup','--skills').hosts.t3code.status).toBe('already-installed');
    const [row]=cli(f,'sessions','t3code').sessions;
    expect(row.id).toBe('thread-a');
    const saved=cli(f,'save',row.id,'--harness','t3code','-w','none','-s','none');
    const image=new Store(join(f.env.CAPSULE_HOME,'store')).image(saved.image);
    expect(image).toMatchObject({harness:'t3code',workspaceMode:'none',content:{chat:'text',skills:'none'}});
  }finally{f.close();}
});

test('T3 sessions, numbered save, export and isolated text transfer to all four receivers',()=>{
  const f=t3Fixture();
  try{
    writeFileSync(join(f.cwd,'package.json'),'{}');
    f.add('thread-a',{},['One','First','Two','Second']);
    f.db.exec(`INSERT INTO `+projection+`provider_threads VALUES('thread-a','other',NULL,'closed','claudeAgent','claudeAgent','{}');
      INSERT INTO `+projection+`turn_items VALUES('thread-a','edit','thread-a-run',8,'file_change','completed','{"text":"private output"}');
      INSERT INTO `+projection+`turn_items VALUES('thread-a','mirror','thread-a-run',1,'assistant_message','completed','{"text":"First"}');
      INSERT INTO `+projection+`messages VALUES('thread-a','hidden',NULL,'system',0,'before','{"text":"internal system"}');`);
    f.add('thread-b');
    f.db.exec("UPDATE "+projection+"runs SET status='waiting' WHERE thread_id='thread-b'");
    expect(readThread(f.session,'thread-a').activities).toHaveLength(1);
    expect(cli(f,'sessions','t3code').sessions.map((s:{id:string})=>s.id)).toEqual(['thread-a']);
    expect(cli(f,'doctor').harnesses.find((h:{name:string})=>h.name==='t3code')).toMatchObject({canReceive:true,schema:'compatible'});
    const saved=cli(f,'save','1','-t','demo');
    const store=new Store(join(f.env.CAPSULE_HOME,'store')),image=store.image(saved.image);
    expect(image.content?.chat).toBe('text');
    const fake=store.putJson({role:'assistant',content:[{type:'toolCall',name:'read'}]});
    const mismatched=store.putJson({...image,view:{...image.view,messages:[image.view.messages[0],fake]}});
    expect(()=>validateDistributionGraph(store,mismatched)).toThrow('context view');
    const unknown=store.putJson({...image,harnessVersion:'t3-thread-v2'});
    expect(()=>validateDistributionGraph(store,unknown)).toThrow('projection format');
    const archive=join(f.root,'test.capsule');
    cli(f,'export','demo','-o',archive);
    expect(()=>cli(f,'save','thread-a','-c','calls')).toThrow('only -c text');
    const native=cli(f,'load','demo','--to','t3code','--isolated-state');
    expect(native).toMatchObject({harness:'codex',requestedHarness:'t3code',t3code:{status:'isolated'}});
    expect(nativeSurface('codex',rowsFromFile(native.session)).conversation.map(m=>m.text)).toEqual(['One','First','Two','Second']);
    for(const target of ['claude','codex','pi','dsh'] as const){
      const restored=cli(f,'load',archive,'--to',target,'--isolated-state','--into',join(f.root,target));
      expect(nativeSurface(target,rowsFromFile(restored.session)).conversation.map(m=>m.text)).toEqual(['One','First','Two','Second']);
      const source=readFileSync(join(restored.directory,'source-native.jsonl'),'utf8');
      expect(source).toContain('file_change');
      expect(source).not.toContain('private output');
      expect(source).not.toContain('internal system');
    }
    const subset=cli(f,'save','thread-a','-c','text','--turns','2','-t','subset','-o',join(f.root,'subset.capsule'));
    expect(store.image(subset.image).view.messages).toHaveLength(2);
    const derived=cli(f,'save','--from','demo','-t','derived');
    expect(store.image(derived.image).content?.chat).toBe('text');
    expect(()=>cli(f,'save','--from','demo','-c','full')).toThrow('only -c text');
  }finally{f.close();}
},20000);

test('T3 revision covers attachments, ignores external links and rolls back stale selection',async()=>{
  const f=t3Fixture();
  try{
    f.add();
    const dir=join(f.directory,'attachments');mkdirSync(dir);
    const file=join(dir,'attached.txt');
    writeFileSync(file,'sample');
    symlinkSync(file,join(dir,'outside.txt'));
    const attachments=['attached','outside','absent'].map(id=>({type:'file',id,name:'demo.txt',sizeBytes:6,mimeType:'text/plain'}));
    writeFileSync(join(dir,'photo.jpg'),'fixture');
    attachments.push({type:'image',id:'photo',name:'image.jpeg',sizeBytes:7,mimeType:'image/jpeg'});
    f.db.prepare("UPDATE "+projection+"messages SET payload_json=? WHERE role='user'").run(JSON.stringify({text:'Read',attachments}));
    const [row]=await discoverSessions(f.cwd,{env:f.env,harness:'t3code'});
    const store=new Store(join(f.root,'store'));
    const saved=save(store,{...row,record:row.record,workspace:f.cwd});
    expect(saved.notes.join(' ')).toContain('omitted 2');
    expect(store.image(saved.image).artifacts).toBeTruthy();
    const archive=join(f.root,'media.capsule');
    cli(f,'save','thread-a','--dir',f.cwd,'-t','media','-o',archive);
    const restored=cli(f,'load',archive,'--to','claude','--isolated-state','--into',join(f.root,'reader'));
    for(const [content,ext] of [['sample','.txt'],['fixture','.jpg']]){
      const name=createHash('sha256').update(content).digest('hex')+ext;
      expect(readFileSync(join(restored.directory,'artifacts','attachments',name),'utf8')).toBe(content);
    }
    const shared=cli(f,'save','thread-a','--dir',f.cwd,'--share','-t','public');
    const sharedStore=new Store(join(f.env.CAPSULE_HOME,'store'));
    const offline=cli(f,'save','--from','media','--share','-t','detached');
    expect(sharedStore.image(offline.image).artifacts).toBeUndefined();
    expect(sharedStore.image(shared.image).artifacts).toBeUndefined();
    expect(shared.notes.join(' ')).toContain('omits activity');
    writeFileSync(file,'edited');
    expect(()=>assertSessionUnchanged(row)).toThrow('changed');
    expect(()=>save(store,{...row,record:row.record,ref:'stale'})).toThrow();
    expect(store.readRef('stale')).toBeNull();
  }finally{f.close();}
});

test('T3 task folder forces history-only even with explicit file settings',()=>{
  const f=t3Fixture();
  try{
    f.add();
    f.db.prepare('INSERT INTO task_folders VALUES(?,?,?)').run(f.cwd,f.cwd,'[{},{}]');
    writeFileSync(join(f.cwd,'AGENTS.md'),'local');
    const saved=cli(f,'save','thread-a','-w','all','-I','AGENTS.md');
    const store=new Store(join(f.env.CAPSULE_HOME,'store')),image=store.image(saved.image);
    expect(image.workspaceMode).toBe('none');
    expect(image.resources).toBeUndefined();
    expect(store.json<{entries:unknown[]}>(image.workspace).entries).toEqual([]);
    expect(saved.notes.join(' ')).toContain('task folder');
  }finally{f.close();}
});

test('T3 saves the linked checkout and its changes when selected from the main project',()=>{
  const f=t3Fixture();
  try{
    const git=(...args:string[])=>{
      const result=spawnSync('git',['-C',f.cwd,...args],{env:{PATH:process.env.PATH,...f.env},encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);
      return result.stdout.trim();
    };
    git('init');
    writeFileSync(join(f.cwd,'example.txt'),'base');
    git('add','example.txt');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','--no-gpg-sign','-m','base');
    const worktreePath=join(f.root,'checkout');
    git('worktree','add','--detach',worktreePath);
    writeFileSync(join(worktreePath,'example.txt'),'checkout edit');
    writeFileSync(join(f.cwd,'example.txt'),'main edit');
    f.add('linked',{worktreePath});
    expect(cli(f,'sessions','t3code','--dir',f.cwd).sessions[0]).toMatchObject({id:'linked',workspace:worktreePath});
    const saved=cli(f,'save','1','-t','linked');
    const store=new Store(join(f.env.CAPSULE_HOME,'store')),image=store.image(saved.image);
    expect(image.cwd).toBe(worktreePath);
    expect(image.workspaceMode).toBe('git');
    expect(image.gitState?.head).toBe(git('rev-parse','HEAD'));
    const receiver=join(f.root,'receiver');
    git('worktree','add','--detach',receiver);
    cli(f,'load','linked','--to','codex','--isolated-state','--attach',receiver,'--into',join(f.root,'isolated'));
    expect(readFileSync(join(receiver,'example.txt'),'utf8')).toBe('checkout edit');
    expect(readFileSync(join(f.cwd,'example.txt'),'utf8')).toBe('main edit');
  }finally{f.close();}
},15000);

test('T3 incompatible projections give a diagnostic without blocking all-client discovery',async()=>{
  const f=t3Fixture();
  try{
    f.add();
    f.db.exec('UPDATE '+projection+'metadata SET schema_version=77');
    expect(()=>cli(f,'sessions','t3code')).toThrow('unsupported thread-projections version');
    expect(cli(f,'doctor').harnesses.find((h:{name:string})=>h.name==='t3code').reason).toContain('version');
    expect(await discoverSessions(f.cwd,{env:f.env})).toEqual([]);
  }finally{f.close();}
});
