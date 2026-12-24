import {rowsFromFile} from '../src/session-io.ts';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {DatabaseSync} from '../src/sqlite.ts';
import {worktreeRoots} from '../src/worktree-roots.ts';
import {completeFrames} from '../src/zstd-frames.ts';
import {captureSessionSpool} from '../src/adapter.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync,
  symlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import { CODEX_VERSION, codexId } from '../src/codex-rollout.ts';
import { assertSessionUnchanged, discoverSessions, nativeSessionFiles, recentSessions, resolveWorkspace, selectDiscovered, sessionList } from '../src/session-discovery.ts';

const roots: string[] = [];
const iso = (ms: number) => new Date(ms).toISOString();
function fixture() {
  const root = realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'discovery-')));
  roots.push(root);
  const home = join(root, 'empty-home');
  const project = join(root, 'checkout');
  mkdirSync(project);
  const env = { PI_CODING_AGENT_DIR: join(root, 'pi'), DSH_HOME: join(root, 'dsh'), CODEX_HOME: join(root, 'codex') };
  return { root, project, home, env };
}
afterEach(() => {
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});
const piHeader = (cwd: string, id: string) => ({ type: 'session', version: 3, id, cwd, timestamp: iso(1) });
const piUser = (id: string, parentId: string | null) =>
  ({ type: 'message', id, parentId, message: { role: 'user', content: 'task', timestamp: 1 } });
const piAnswer = (id: string, parentId: string, ms: number) =>
  ({ type: 'message', id, parentId, timestamp: iso(ms), message: {
    role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'done' }], timestamp: ms,
  } });
function put(path: string, rows: any[], compressed = false): string {
  mkdirSync(dirname(path), { recursive: true });
  const lines = rows.map(row => JSON.stringify(row) + '\n');
  // DSH writes consecutive complete Zstandard frames.
  writeFileSync(path, compressed ? Buffer.concat(lines.map(line => zstdCompressSync(Buffer.from(line)))) : lines.join(''));
  return path;
}
const piBucket = (s: string) => '--' + s.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--';
function piPath(f: ReturnType<typeof fixture>, id: string, cwd = f.project) {
  return join(f.env.PI_CODING_AGENT_DIR, 'sessions', piBucket(cwd), id + '.jsonl');
}
function dshRows(cwd: string, id: string, end: number) {
  return [
    { type: 'session', version: 4, id, cwd, createdAt: 1, isSeeded: false, delegationDepth: 0 },
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'turn/end', seq: 1, time: end, data: { turn: 1, reason: { kind: 'completed' } } },
  ];
}
function codexRows(cwd: string, id: string, end: number) {
  return [
    { type: 'session_meta', timestamp: iso(1), payload: { id: codexId(id), cwd, timestamp: iso(1),
      originator: 'codex_exec', cli_version: CODEX_VERSION } },
    { type: 'event_msg', timestamp: iso(2), payload: { type: 'task_started' } },
    { type: 'event_msg', timestamp: iso(end), payload: { type: 'task_complete' } },
  ];
}
function codexPath(f: ReturnType<typeof fixture>, id: string) {
  return join(f.env.CODEX_HOME, 'sessions', '2025', '01', '01', 'rollout-' + id + '.jsonl');
}

test('Codex discovery excludes subdirectories unless explicitly selected as the workspace', async () => {
  const f = fixture();
  const child = join(f.project, 'package');
  const nested = join(child, 'src');
  mkdirSync(nested, {recursive: true});
  for (const [id, cwd] of [['root', f.project], ['child', child], ['nested', nested]])
    put(codexPath(f, id), codexRows(cwd, id, 30));
  for (const includeSkipped of [false, true]) {
    const options = {...f, harness: 'codex' as const, includeSkipped};
    expect((await discoverSessions(f.project, options)).map(row => row.id)).toEqual([codexId('root')]);
    expect((await discoverSessions(child, options)).map(row => row.id)).toEqual([codexId('child')]);
    expect((await discoverSessions(nested, options)).map(row => row.id)).toEqual([codexId('nested')]);
  }
});

test('Codex declared workspace roots require an exact match and still bind a foreign cwd', async () => {
  const f = fixture();
  const child = join(f.project, 'package');
  const foreign = join(f.root, 'foreign');
  mkdirSync(child); mkdirSync(foreign);
  const add = (id: string, cwd: string, declared: string[]) => {
    const rows = codexRows(cwd, id, 30);
    Object.assign(rows[0].payload, {runtime_workspace_roots: declared});
    put(codexPath(f, id), rows);
  };
  add('child-declared', foreign, [child]);
  add('root-declared', foreign, [f.project]);
  add('child-cwd', child, [f.project]);
  add('root-cwd', f.project, [child]);
  const matches = await discoverSessions(f.project, {...f, harness: 'codex'});
  expect(matches.map(row => row.id).sort()).toEqual(['root-declared', 'child-cwd', 'root-cwd'].map(codexId).sort());
  expect(matches.find(row => row.id === codexId('root-declared'))).toMatchObject({
    workspace: f.project, nativeCwd: foreign, association: 'runtime_workspace_roots',
  });
  expect(matches.find(row => row.id === codexId('child-cwd'))).toMatchObject({
    workspace: f.project, nativeCwd: child, association: 'runtime_workspace_roots',
  });
  expect(matches.find(row => row.id === codexId('root-cwd'))).toMatchObject({
    workspace: f.project, nativeCwd: f.project, association: 'cwd',
  });
});

test('Codex discovers and captures compressed rollouts through the newest checkpoint',async()=>{
  const f=fixture(),rows:any[]=codexRows(f.project,'compressed',30);
  const response=(payload:object)=>({type:'response_item',timestamp:iso(4),payload});
  const current={type:'message',role:'user',content:[{type:'input_text',text:'Current summary'}]};
  rows.splice(2,0,response({type:'function_call_output',call_id:'covered',output:'earlier'}),
    {type:'compacted',timestamp:iso(5),payload:{message:'',window_number:1,resume_metadata:{},replacement_history:[current]}},
    response({type:'web_search_call',status:'completed',action:{type:'search',queries:['one','two']}}));
  const path=put(codexPath(f,'compressed')+'.zst',rows,true);
  const discover=()=>discoverSessions(f.project,{...f,harness:'codex',includeSkipped:true});
  const matches=await discover();
  expect(matches).toHaveLength(1);
  expect(matches[0]).toMatchObject({session:path,completedAtMs:30});
  const capture=()=>captureSessionSpool('codex',undefined,path);
  const spool=capture();
  try{
    expect(readFileSync(spool.nativePath,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line))).toEqual(rows);
    expect(JSON.parse(readFileSync(spool.messagesPath,'utf8')).content[0].text).toBe('Current summary');
  }finally{rmSync(spool.directory,{recursive:true,force:true});}
  appendFileSync(path,zstdCompressSync(Buffer.from('truncated')).subarray(0,6));
  expect(()=>assertSessionUnchanged(matches[0])).toThrow();
  expect((await discover()).some(row=>!row.skipped)).toBe(false);
  expect(capture).toThrow();
});

test('latest closed native turn wins across all hosts, independent of mtime, with deterministic strict and filtered selection', async () => {
  const f = fixture();
  const pi = put(piPath(f, 'pi'), [piHeader(f.project, 'pi'), piUser('u', null), piAnswer('a', 'u', 10)]);
  const dsh = join(f.env.DSH_HOME, 'sessions', piBucket(f.project), 'dsh', 'session.v4.jsonl.zstd');
  put(dsh, dshRows(f.project, 'dsh', 20), true);
  put(codexPath(f, 'codex'), codexRows(f.project, 'codex', 30));
  utimesSync(pi, new Date(), new Date());
  const all = await discoverSessions(f.project, f);
  expect(all.map(s => [s.harness, s.completedAtMs])).toEqual([['codex',30], ['dsh',20], ['pi',10]]);
  expect(selectDiscovered(all).id).toBe(codexId('codex'));
  expect(() => selectDiscovered(all, true)).toThrow('Multiple');
  expect(selectDiscovered(await discoverSessions(f.project, {...f, harness: 'dsh'}), true).session).toBe(dsh);
  expect(() => selectDiscovered([])).toThrow('No completed');
  expect(() => assertSessionUnchanged(all[2])).not.toThrow();
  appendFileSync(pi, JSON.stringify(piUser('u2', 'a')) + '\n');
  expect(() => assertSessionUnchanged(all[2])).toThrow('changed');
  expect((await discoverSessions(f.project, f)).at(-1)).toMatchObject({harness:'pi',previousTurn:true,completedAtMs:10});
});

test('Pi follows the physical leaf through branches and metadata and recovers the last finished ancestor', async () => {
  const f = fixture();
  const path = piPath(f, 'walk');
  const large = piAnswer('other', 'u2', 200);
  large.message.content[0].text = '界'.repeat(90000);
  const head = [piHeader(f.project, 'walk'), piUser('u', null), piAnswer('a','u',42), piUser('u2','a'), large];
  const leaf = (parentId: string) => ({type: 'label', id: 'label', parentId, timestamp: iso(300)});
  put(path, [...head, leaf('a')]);
  expect((await discoverSessions(f.project, f))[0].completedAtMs).toBe(42);
  put(path,[...head,leaf('u2')]);
  expect((await discoverSessions(f.project,f))[0]).toMatchObject({completedAtMs:42,previousTurn:true});
  put(path,[...head,leaf('missing')]);
  expect(await discoverSessions(f.project, f)).toEqual([]);
  put(path,[...head,leaf('other')]);
  appendFileSync(path, '{"partial":');
  expect(await discoverSessions(f.project, f)).toEqual([]);
});

test('header cwd controls identity across symlinks and colliding project buckets, remaining records need not be read for a foreign Codex header', async () => {
  const f = fixture();
  const alias = join(f.root, 'alias');
  symlinkSync(f.project, alias, 'dir');
  const other = join(f.root, 'other');
  mkdirSync(other);
  put(piPath(f, 'alias', alias), [piHeader(alias,'alias'),piUser('u',null),piAnswer('a','u',10)]);
  put(piPath(f, 'collision'), [piHeader(other,'collision'),piUser('u',null),piAnswer('a','u',80)]);
  const foreign = put(codexPath(f,'unrelated'), codexRows(other, 'unrelated',100));
  appendFileSync(foreign,'unread garbage');
  expect((await discoverSessions(alias,f)).map(s => [s.id,s.workspace,s.nativeCwd])).toEqual([['alias', f.project, alias]]);
  expect((await discoverSessions(f.project,f)).map(s => s.id)).toEqual(['alias']);
});

test('DSH skips foreign compressed histories without aborting the current project scan', () => {
  const f=fixture(),other=join(f.root,'other');
  mkdirSync(other);
  const bucket=join(f.env.DSH_HOME,'sessions',piBucket(f.project));
  put(join(bucket,'current','session.v4.jsonl.zstd'),dshRows(f.project,'current',20),true);
  for(let i=0;i<20;i++){
    const rows=dshRows(other,'other-'+i,30);
    const path=join(bucket,'other-'+i,'session.v4.jsonl.zstd');
    mkdirSync(dirname(path),{recursive:true});
    const body=[...rows,{text:'x'.repeat(10000+i*1000)}].map(row=>JSON.stringify(row)+'\n').join('');
    writeFileSync(path,zstdCompressSync(Buffer.from(body)));
  }
  // A late stream error can crash the CLI after the row has been skipped.
  for(const runtime of [process.execPath,process.env.AGENT_GO_NODE24].filter((bin):bin is string=>!!bin)){
    const result=spawnSync(runtime,[join(import.meta.dir,'../lib/cli.js'),'sessions','--dir',f.project,
      '--harness','dsh','--include-internal','--json'],{encoding:'utf8',env:{...process.env,...f.env,HOME:f.home,CAPSULE_HOME:join(f.root,'store')}});
    expect(result.status,result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).sessions.map((row:any)=>[row.id,row.status])).toEqual([['current','ready']]);
  }
});

test('DSH SQLite migration invalidates only the retained log for that session, even after selection', async () => {
  const f=fixture(),root=join(f.env.DSH_HOME,'sessions'),bucket=join(root,piBucket(f.project));
  const id='migrated',segments=join(root,'.segments'),database=join(segments,'sessions.sqlite');
  const file=put(join(bucket,id,'session.v4.jsonl.zstd'),dshRows(f.project,id,50),true);
  put(join(bucket,'local','session.v4.jsonl'),dshRows(f.project,'local',20));
  const discover=(includeSkipped=false)=>discoverSessions(f.project,{...f,harness:'dsh',includeSkipped});
  const selected=selectDiscovered(await discover());
  expect(selected.session).toBe(file);
  mkdirSync(segments);
  const db=new DatabaseSync(database);
  try {
    db.exec('PRAGMA journal_mode=WAL; CREATE TABLE sessions(session_id TEXT UNIQUE)');
    db.prepare('INSERT INTO sessions VALUES (?)').run(id);
    // The database commit precedes the routing marker. JSONL remains byte-identical.
    expect((await discover()).map(row=>row.id)).toEqual(['local']);
    expect(()=>assertSessionUnchanged(selected)).toThrow(/SQLite/);
    expect((await discover(true)).find(row=>row.id===id)?.skipped).toContain('/cap save');
    expect(()=>captureSessionSpool('dsh',undefined,file)).toThrow(/SQLite/);
  } finally { db.close(); }
  writeFileSync(join(segments,createHash('sha256').update(id).digest('hex')+'.json'),JSON.stringify({id,database}));
  renameSync(database,database+'.offline');
  expect((await discover()).map(row=>row.id)).toEqual(['local']);
  writeFileSync(database,'not a database');
  expect((await discover(true)).every(row=>row.skipped?.includes('SQLite'))).toBe(true);
});

test('DSH migration blocks default, remembered, ID and cached explicit saves of the old log',()=>{
  const f=fixture(),root=join(f.env.DSH_HOME,'sessions'),id='session-retained';
  const rows=dshRows(f.project,id,50);
  const file=put(join(root,piBucket(f.project),id,'session.v4.jsonl'),[rows[0],rows[1],
    {type:'user/message',seq:1,time:2,surfaceOp:'append',data:{id:'prompt',role:'user',source:{kind:'user'},content:[{type:'text',text:'First task'}]}},
    {...rows[2],seq:2}]);
  const cli=(...args:string[])=>spawnSync(process.execPath,[join(import.meta.dir,'../lib/cli.js'),...args,'--dir',f.project,'--json'],{
    encoding:'utf8',cwd:f.project,env:{...process.env,...f.env,HOME:f.home,CAPSULE_HOME:join(f.root,'home')}});
  const list=cli('sessions','--harness','dsh');
  expect(list.status,list.stderr).toBe(0);
  expect(JSON.parse(list.stdout).sessions[0]).toMatchObject({id,status:'ready'});
  const save=(...args:string[])=>cli('save',...args,'--harness','dsh','-w','none','-t','before');
  const first=save('--session',file);
  expect(first.status,first.stderr).toBe(0);
  const segments=join(root,'.segments');
  mkdirSync(segments);
  writeFileSync(join(segments,createHash('sha256').update(id).digest('hex')+'.json'),
    JSON.stringify({id,database:join(segments,'sessions.sqlite')}));
  for(const args of [[],['1'],[id],['--session',file]]){
    const result=save(...args);
    expect(result.status).not.toBe(0);
    expect(result.stderr+result.stdout).toMatch(args[0]==='1'?/no longer available/:/SQLite/);
  }
  const after=cli('sessions','--harness','dsh');
  expect(after.status,after.stderr).toBe(0);
  expect(JSON.parse(after.stdout).sessions[0]).toMatchObject({id,status:'skipped'});
});

test('DSH only considers an unambiguous current generation with a matching completed turn', async () => {
  const f = fixture();
  const bucket = join(f.env.DSH_HOME,'sessions',piBucket(f.project));
  const make = (id:string) => dshRows(f.project,id,100);
  put(join(bucket,'old','session.v3.jsonl'),make('old'));
  put(join(bucket,'open','session.v4.jsonl'),make('open').slice(0,-1));
  put(join(bucket,'upgraded','session.v4.jsonl'),make('upgraded'));
  put(join(bucket,'upgraded','session.v5.jsonl'),[{...make('upgraded')[0], version: 5}]);
  const interrupted = make('interrupted');
  interrupted[2].data!.reason!.kind = 'interrupted';
  put(join(bucket,'interrupted','session.v4.jsonl'),interrupted);
  const mismatched = make('mismatch'); mismatched[2].data!.turn = 2;
  put(join(bucket,'mismatch','session.v4.jsonl'),mismatched);
  for (const suffix of ['', '.zstd']) put(join(bucket,'mixed','session.v4.jsonl'+suffix),make('mixed'),!!suffix);
  const truncated = put(join(bucket,'truncated','session.v4.jsonl.zstd'),make('truncated'),true);
  appendFileSync(truncated, Buffer.from([0x28,0xb5,0x2f,0xfd]));
  put(join(bucket,'good','session.v4.jsonl'),make('good'));
  expect((await discoverSessions(f.project,f)).map(s => s.id)).toEqual(['good']);
});

test('Codex rejects aborted turns, dangling tools, malformed versions, and changed or replaced sources', async () => {
  const f = fixture();
  const abort = codexRows(f.project,'aborted',90);
  abort[2].payload.type = 'turn_aborted';
  put(codexPath(f,'aborted'),abort);
  const pending = codexRows(f.project,'pending',100);
  put(codexPath(f,'pending'),[...pending.slice(0,-1),{type:'response_item',timestamp:iso(5),
    payload:{type:'function_call',call_id:'tool',name:'exec_command',arguments:'{}'}},pending[2]]);
  const unsupported = codexRows(f.project,'unsupported',110); unsupported[0].payload.cli_version = '1.0..0';
  put(codexPath(f,'unsupported'),unsupported);
  put(codexPath(f,'open'),codexRows(f.project,'open',100).slice(0,-1));
  put(codexPath(f,'new-user'),[...codexRows(f.project,'new-user',100),
    {type:'event_msg',timestamp:iso(101),payload:{type:'user_message',message:'next task'}}]);
  for(const id of ['b','a']) put(codexPath(f,id),codexRows(f.project,id,10));
  const all = await discoverSessions(f.project,f);
  expect(all.map(s => s.id)).toEqual([codexId('a'),codexId('b')].sort());
  renameSync(all[0].session,all[0].session + '.old');
  put(all[0].session,codexRows(f.project,'replacement',10));
  expect(() => assertSessionUnchanged(all[0])).toThrow();
});

test('workspace resolution canonicalizes symlinks, discovers Git/worktree root, and honors explicit subdirectories', () => {
  const f = fixture();
  const sub = join(f.project,'package','src'); mkdirSync(sub,{recursive:true});
  writeFileSync(join(f.project,'package','package.json'),'{}');
  expect(resolveWorkspace(undefined,sub)).toEqual({workspace:dirname(sub),ascended:true});
  writeFileSync(join(f.project,'.git'),'gitdir: test-worktree\n');
  const alias = join(f.root,'checkout-link'); symlinkSync(f.project,alias,'dir');
  expect(resolveWorkspace(undefined,join(alias,'package','src'))).toEqual({workspace:f.project,ascended:true});
  expect(resolveWorkspace('.',sub)).toEqual({workspace:sub,ascended:false});
});

test('Claude enumeration ignores subagent logs and discovery rejects a transcript without a session identity', async () => {
  const f = fixture();
  const bucket = join(f.home, '.claude', 'projects', '-project');
  const transcript = put(join(bucket,'main.jsonl'),[{cwd: f.project, type:'assistant'}]);
  put(join(bucket,'main','subagents','worker.jsonl'),[{cwd: f.project, type:'assistant'}]);
  expect([...nativeSessionFiles('claude', f.env, f.home)]).toEqual([transcript]);
  expect(await discoverSessions(f.project, f)).toEqual([]);
});

test('save validates the native cwd alias and restores header and tool argument paths under the receiver root', async () => {
  const {save,load} = await import('../src/image.ts');
  const {Store} = await import('../src/store.ts');
  const f = fixture();
  const alias = join(f.root, 'linked-project');
  symlinkSync(f.project, alias, 'dir');
  const log = codexRows(alias, 'alias-paths', 10);
  const session = put(codexPath(f,'alias-paths'), [
    ...log.slice(0,-1),
    {type:'response_item',timestamp:iso(5),payload:{type:'function_call',call_id:'tool',name:'exec_command',
      arguments:JSON.stringify({cmd:'cat '+join(f.project,'file.txt'),workdir:alias})}},
    {type:'response_item',timestamp:iso(6),payload:{type:'function_call_output',call_id:'tool',output:'done'}},
    log[2],
  ]);
  const store = new Store(join(f.root,'store'));
  const [candidate] = await discoverSessions(f.project, f);
  const image = save(store,{harness:'codex',session,workspace:f.project,workspaceAlias:candidate.nativeCwd}).image;
  const result = load(store, image, join(f.root, 'restored'), 'codex');
  const bytes = readFileSync(result.session,'utf8');
  const rows = bytes.trim().split('\n').map(line=>JSON.parse(line));
  expect(rows[0].payload.cwd).toBe(result.workspace);
  expect(JSON.parse(rows.find(row => row.payload?.name === 'exec_command').payload.arguments)).toEqual({
    cmd:'cat '+join(result.workspace,'file.txt'),workdir:result.workspace,
  });
  expect(bytes).not.toContain(alias);
  expect(bytes).not.toContain(f.project);
  expect(() => save(store,{harness:'codex',session,workspace:f.project,workspaceAlias:f.root,ref:'wrong'})).toThrow('cwd alias');
  expect(store.readRef('wrong')).toBeNull();
});

test('Git unavailable or unable to read the worktree still allows discovery in the checkout', async () => {
  const f = fixture();
  writeFileSync(join(f.project, '.git'), 'gitdir: /absent-capsule-test-directory');
  put(codexPath(f,'local'),codexRows(f.project,'local',30));
  expect([...worktreeRoots(f.project)]).toEqual([f.project]);
  const path = process.env.PATH;
  try {
    process.env.PATH = f.home;
    expect([...worktreeRoots(f.project)]).toEqual([f.project]);
    expect((await discoverSessions(f.project,f)).map(row=>row.id)).toContain(codexId('local'));
  } finally {
    if (path === undefined) delete process.env.PATH;
    else process.env.PATH = path;
  }
});

test('DSH discovery reads RFC 8878 skippable frames and explicit capture rejects torn frames', async () => {
  const f = fixture();
  const file = join(f.env.DSH_HOME,'sessions',piBucket(f.project),'interop','session.v4.jsonl.zstd');
  put(file,dshRows(f.project,'interop',30), true);
  const skip = (magic: number, payload: Buffer) => {
    const header = Buffer.alloc(8);
    header.writeUInt32LE(magic);
    header.writeUInt32LE(payload.length,4);
    return Buffer.concat([header,payload]);
  };
  const mixed = Buffer.concat([skip(0x184d2a50,Buffer.from('metadata')),readFileSync(file),skip(0x184d2a5f,Buffer.alloc(0))]);
  writeFileSync(file,mixed);
  expect(completeFrames(file)).toBe(true);
  expect((await discoverSessions(f.project,f)).map(row=>row.id)).toContain('interop');
  for (const tail of [Buffer.from([0x28,0xb5,0x2f,0xfd]), skip(0x184d2a51,Buffer.from('abc')).subarray(0,10)]) {
    writeFileSync(file,Buffer.concat([mixed,tail]));
    expect(completeFrames(file)).toBe(false);
    expect(() => captureSessionSpool('dsh',undefined,file)).toThrow('incomplete compressed frame');
  }
});

test('an unbounded picker snapshot retains older conversations and explains skipped rows on request', async () => {
  const f=fixture();
  mkdirSync(f.home);
  const isolated={...f.env,HOME:f.home,CLAUDE_CONFIG_DIR:join(f.root,'claude'),CAPSULE_ANTIGRAVITY_HOME:join(f.root,'antigravity')};
  const previous=new Map(Object.keys(isolated).map(key=>[key,process.env[key]]));
  try{
    Object.assign(process.env,isolated);
    for(let index=0;index<52;index++){
      const path=put(codexPath(f,'fixture-'+index),codexRows(f.project,'fixture-'+index,index+10));
      utimesSync(path,index+1,index+1);
    }
    put(codexPath(f,'unfinished'),codexRows(f.project,'unfinished',100).slice(0,-1));
    const limited=await recentSessions(undefined,50);
    expect(limited).toHaveLength(50);
    expect(limited.some(row=>row.id===codexId('fixture-0'))).toBe(false);
    const complete=await recentSessions(undefined,Infinity,undefined,{includeSkipped:true});
    expect(complete).toHaveLength(53);
    const oldest=complete.find(row=>row.id===codexId('fixture-0'))!;
    expect(oldest.skipped).toBeUndefined();
    expect(()=>assertSessionUnchanged(oldest)).not.toThrow();
    const unavailable=complete.find(row=>row.id===codexId('unfinished'))!;
    expect(unavailable.skipped).toContain('open turn');
    expect(()=>selectDiscovered([unavailable])).toThrow('No completed');
    expect(sessionList([{...oldest,title:'Native fixture title'}])).toContain('Native fixture title');
  }finally{
    for(const [key,value] of previous)if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
});


test('Pi discovery resolves the custom sessionDir of each linked worktree',async()=>{
  const f=fixture(),linked=join(f.root,'linked');
  for(const args of [['init'],['-c','user.name=Fixture','-c','user.email=fixture@example.org',
    'commit','--no-gpg-sign','--allow-empty','-m','base'],['worktree','add','--detach',linked]]){
    const result=spawnSync('git',args,{cwd:f.project,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
  }
  mkdirSync(join(linked,'.pi'));
  writeFileSync(join(linked,'.pi','settings.json'),JSON.stringify({sessionDir:'custom'}));
  const path=put(join(linked,'custom','chat.jsonl'),[piHeader(linked,'linked-chat'),piUser('u',null),piAnswer('a','u',10)]);
  for(const cwd of [linked,f.project]){
    const rows=await discoverSessions(cwd,{...f,harness:'pi'});
    expect(rows.map(row=>row.session)).toEqual([path]);
    expect(rows[0].workspace).toBe(linked);
  }
  const run=(...args:string[])=>{
    const result=spawnSync(process.execPath,[join(import.meta.dir,'../src/cli.ts'),...args,'--json'],{
      cwd:f.project,env:{...f.env,HOME:f.home,PATH:process.env.PATH},encoding:'utf8',
    });
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  expect(run('sessions','pi').sessions).toMatchObject([{workspace:linked,session:path}]);
  expect(run('save','1','-w','none','-t','linked').source.session).toBe(path);
  mkdirSync(join(f.project,'.pi'));
  const alias=join(f.project,'alias');
  symlinkSync(dirname(path),alias);
  writeFileSync(join(f.project,'.pi','settings.json'),JSON.stringify({sessionDir:alias}));
  expect((await discoverSessions(f.project,{...f,harness:'pi'})).map(row=>row.session)).toEqual([path]);
  const env={...f.env,PI_CODING_AGENT_SESSION_DIR:join(f.root,'override')};
  expect(await discoverSessions(f.project,{...f,env,harness:'pi'})).toHaveLength(0);
});

test('Pi custom session directories follow environment and settings precedence and keep historical buckets',async()=>{
  const f=fixture();
  const global=join(f.root,'global'),project=join(f.project,'custom'),override=join(f.home,'override');
  const paths=[global,project,override].map((dir,index)=>put(join(dir,'session.jsonl'),
    [piHeader(f.project,'custom-'+index),piUser('u',null),piAnswer('a','u',10+index)]));
  put(join(project,'foreign.jsonl'),[piHeader(f.root,'foreign'),piUser('u',null),piAnswer('a','u',100)]);
  const standard=put(piPath(f,'standard'),[piHeader(f.project,'standard'),piUser('u',null),piAnswer('a','u',2)]);
  writeFileSync(join(f.env.PI_CODING_AGENT_DIR,'settings.json'),JSON.stringify({sessionDir:global}));
  const discover=(env:NodeJS.ProcessEnv=f.env)=>discoverSessions(f.project,{...f,env,harness:'pi'});
  expect((await discover()).map(row=>row.session)).toEqual([paths[0],standard]);
  mkdirSync(join(f.project,'.pi'));
  writeFileSync(join(f.project,'.pi','settings.json'),JSON.stringify({sessionDir:'custom'}));
  expect((await discover()).map(row=>row.session)).toEqual([paths[1],standard]);
  expect((await discover({...f.env,PI_CODING_AGENT_SESSION_DIR:'~/override'})).map(row=>row.session)).toEqual([paths[2],standard]);
  expect((await discover({...f.env,PI_CODING_AGENT_SESSION_DIR:dirname(standard)})).map(row=>row.session)).toEqual([standard]);
});

test('DSH keeps the final question only after a stop, even across compressed frames',async()=>{
  for(const compressed of [false,true]){
    for(const kind of ['open','aborted','interrupted']){
      const f=fixture(),id='dsh-previous';
      const path=join(f.env.DSH_HOME,'sessions',piBucket(f.project),id,'session.v4.jsonl'+(compressed?'.zstd':''));
      const event=(type:string,seq:number,data:object,surface=false)=>({type,seq,time:seq+1,data,...(surface?{surfaceOp:'append'}:{})});
      const user=(seq:number,text:string)=>event('user/message',seq,{id:'u'+seq,role:'user',source:{kind:'user'},content:[{type:'text',text}]},true);
      const complete=[dshRows(f.project,id,20)[0],event('turn/start',0,{turn:1}),event('step/start',1,{turn:1,step:1}),
        user(2,'First question 🌱'),event('assistant/message',3,{turn:1,step:1,stream:[],message:{
          id:'a',role:'assistant',source:{kind:'model',provider:'fixture',model:'fixture'},content:[{type:'text',text:'Answer'}]}},true),
        event('step/end',4,{turn:1,step:1}),event('turn/end',5,{turn:1,reason:{kind:'completed'}})];
      const tail=[event('turn/start',6,{turn:2}),event('step/start',7,{turn:2,step:1}),user(8,'Unfinished question')];
      if(kind!=='open')tail.push(event('step/end',9,{turn:2,step:1}),event('turn/end',10,{turn:2,reason:{kind}}));
      put(path,[...complete,...tail],compressed);
      const before=readFileSync(path);
      const [selected]=await discoverSessions(f.project,{...f,harness:'dsh'});
      const stopped=kind!=='open';
      expect(selected).toMatchObject(stopped?{completedAtMs:6,unanswered:true,lastMessage:'Unfinished question'}:
        {completedAtMs:6,previousTurn:true,lastMessage:'First question 🌱'});
      const spool=captureSessionSpool('dsh',undefined,path);
      try{
        const native=[...rowsFromFile(spool.nativePath)];
        expect(native.slice(0,complete.length)).toEqual(complete);
        expect(native.at(-1)?.data.reason.kind).toBe(stopped?'interrupted':'completed');
        expect([...rowsFromFile(spool.messagesPath)].map(row=>row.role)).toEqual(stopped?['user','assistant','user']:['user','assistant']);
        expect(spool.notes.join(' ')).toContain(stopped?'last submitted question':'last completed turn');
        expect(readFileSync(path)).toEqual(before);
      }finally{rmSync(spool.directory,{recursive:true,force:true});}
    }
  }
});

test('Pi recovers a completed ancestor on the current branch, never a newer sibling',async()=>{
  for(const branch of [true,false]){
    const f=fixture(),id='pi-previous';
    const complete=[piHeader(f.project,id),piUser('u',null),piAnswer('a','u',12)];
    const tail=[piUser('pending','a'),{...piAnswer('abort','pending',20),message:{
      role:'assistant',stopReason:'aborted',content:[],timestamp:20}}];
    const path=put(piPath(f,id),[...complete,...(branch?[piUser('sibling','a'),piAnswer('other','sibling',15)]:[]),...tail]);
    const [selected]=await discoverSessions(f.project,{...f,harness:'pi'});
    expect(selected).toMatchObject({completedAtMs:12,unanswered:true});
    const spool=captureSessionSpool('pi',undefined,path);
    try{expect([...rowsFromFile(spool.nativePath)]).toEqual([...complete,tail[0]]);}
    finally{rmSync(spool.directory,{recursive:true,force:true});}
  }
});

test('Pi and DSH save an unanswered first question without partial assistant text or runtime context',async()=>{
  for(const harness of ['pi','dsh'] as const){
    const f=fixture(),id='first';
    const path=harness==='pi'?put(piPath(f,id),[piHeader(f.project,id),piUser('u',null),
      {...piAnswer('abort','u',10),message:{role:'assistant',stopReason:'aborted',content:[{type:'text',text:'discard'}]}}]):
      put(join(f.env.DSH_HOME,'sessions',piBucket(f.project),id,'session.v4.jsonl'),[
        ...dshRows(f.project,id,2).slice(0,2),
        {type:'user/message',seq:1,time:2,surfaceOp:'append',data:{id:'u',role:'user',source:{kind:'user'},content:[{type:'text',text:'task'}]}},
        {type:'user/message',seq:2,time:3,surfaceOp:'append',data:{id:'v',role:'user',source:{kind:'runtime'},content:[{type:'text',text:'discard'}]}},
      ]);
    const [row]=await discoverSessions(f.project,{...f,harness});
    expect(row).toMatchObject({completedAtMs:0,unanswered:true,firstMessage:'task'});
    const spool=captureSessionSpool(harness,undefined,path);
    try{
      expect([...rowsFromFile(spool.messagesPath)].map(row=>row.role)).toEqual(['user']);
      expect(readFileSync(spool.nativePath,'utf8')).not.toContain('discard');
      expect(readFileSync(spool.messagesPath,'utf8')).toContain('task');
    }finally{rmSync(spool.directory,{recursive:true,force:true});}
  }
});
