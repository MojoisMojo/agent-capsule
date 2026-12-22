import {test,expect} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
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
    expect(cli(f,'doctor').harnesses.find((h:{name:string})=>h.name==='t3code')).toMatchObject({canReceive:false,schema:'compatible'});
    const saved=cli(f,'save','1','-t','demo');
    const store=new Store(join(f.env.CAPSULE_HOME,'store')),image=store.image(saved.image);
    expect(image.content?.chat).toBe('text');
    const archive=join(f.root,'test.capsule');
    cli(f,'export','demo','-o',archive);
    expect(()=>cli(f,'save','thread-a','-c','calls')).toThrow('only -c text');
    expect(()=>cli(f,'load','demo','--to','t3code')).toThrow('CAPSULE_RECEIVER_UNVERIFIED');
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
    f.db.prepare("UPDATE "+projection+"messages SET payload_json=? WHERE role='user'").run(JSON.stringify({text:'Read',attachments}));
    const [row]=await discoverSessions(f.cwd,{env:f.env,harness:'t3code'});
    const store=new Store(join(f.root,'store'));
    const saved=save(store,{...row,record:row.record,workspace:f.cwd});
    expect(saved.notes.join(' ')).toContain('omitted 2');
    expect(store.image(saved.image).artifacts).toBeTruthy();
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
