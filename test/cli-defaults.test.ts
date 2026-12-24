import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {chmodSync,readdirSync,copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {shellWord} from '../src/cli-paths.ts';

const cli = resolve(import.meta.dir,'../src/cli.ts');
const setup = resolve(import.meta.dir,'../examples/quickstart/setup.ts');

test('a nested project discovers its completed rollout, saves to a private store and restores with a usable resume command', async () => {
  const root = realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'agent-go-dx-')));
  try {
    const home = join(root,'home');
    const project = join(root,'project');
    const sub = join(project,'src');
    const state = join(home,'.codex','sessions','2025','01','01');
    const app = join(root,"developer's agent state");
    const env = {HOME:home, TMPDIR:root, PATH:process.env.PATH, CODEX_HOME:join(home,'.codex'), AGENT_GO_HOME:app};
    const fixture = spawnSync(process.execPath,[setup,root],{env,encoding:'utf8'});
    expect(fixture.status).toBe(0);
    mkdirSync(sub); mkdirSync(state,{recursive:true});
    copyFileSync(join(root,'rollout.jsonl'),join(state,'rollout-complete.jsonl'));
    const invoke = (...args:string[]) => spawnSync(process.execPath,[cli,...args],{cwd:sub,env,encoding:'utf8'});
    const output = (...args:string[]) => {
      const child = invoke(...args);
      if (child.status !== 0) throw new Error(child.stderr);
      return JSON.parse(child.stdout);
    };
    // A newer but open native log must not be selected, even if its mtime is latest.
    const rows = readFileSync(join(root,'rollout.jsonl'),'utf8').trimEnd().split('\n');
    writeFileSync(join(state,'rollout-in-progress.jsonl'),rows.slice(0,-1).join('\n')+'\n');
    // Force distinct mtimes even on fast filesystems. Both copies carry the
    // same thread ID, but the newer one has no completed checkpoint.
    utimesSync(join(state,'rollout-complete.jsonl'),1,1);
    const listed = output('sessions','--json');
    expect(listed.total).toBe(1);
    expect(listed.sessions.map((row:any)=>row.status)).toEqual(['ready']);
    expect(listed.workspace).toBe(project);
    // Listing records the numbering snapshot but must not create the image store.
    expect(existsSync(join(app, 'store'))).toBe(false);
    // The unlisted open turn cannot be selected by rediscovering a different list.
    expect(invoke('save','--pick','2').stderr).toContain('number shown');
    const saved = output('save','-t','project-latest');
    expect(saved.ref).toBe('project-latest');
    expect(saved.source.session).toBe(join(state,'rollout-complete.jsonl'));
    expect(saved.loadCommand).toBe('capsule load project-latest');
    expect(saved.openCommand).toBe('cap load project-latest');
    const [receiptName] = readdirSync(join(app,'store','.session-checkpoints'));
    const receiptFile = join(app,'store','.session-checkpoints',receiptName);
    const originalReceipt = readFileSync(receiptFile,'utf8');
    expect(JSON.parse(originalReceipt).image).toBe(saved.image);
    // A discarded or damaged local hint must force a real capture and recover.
    writeFileSync(receiptFile,'{}');
    const afterDamage = output('save','-t','project-latest');
    expect(afterDamage.image).toBe(saved.image);
    expect(JSON.parse(readFileSync(receiptFile,'utf8')).image).toBe(saved.image);
    const fullyScanned = output('save','-t','project-latest','--no-stat-cache');
    expect(fullyScanned.image).toBe(saved.image);
    expect(fullyScanned.statCache.hits).toBe(0);
    expect(fullyScanned.sessionCache).toBe('off');
    await Bun.sleep(1100);
    output('save','-t','project-latest'); // The first observation may have been in the source timestamp's own tick.
    expect(output('save','-t','project-latest').sessionCache).toBe('hit');
    writeFileSync(join(project,'extra.txt'),'A workspace-only change.\n');
    expect(output('save','-t','project-latest').sessionCache).toBe('hit');
    expect(output('save','-t','project-latest').sessionCache).toBe('hit');
    rmSync(join(project,'extra.txt'));

    expect(statSync(join(app,'store')).mode & 0o777).toBe(0o700);
    const recovery = output('load',saved.ref,'--to','codex');
    expect(readFileSync(join(recovery.workspace,'AGENTS.md'),'utf8')).toContain('Check the evidence');
    expect(recovery.resume).toContain('CODEX_HOME='+shellWord(recovery.codexHome));
    expect(recovery.resume.endsWith('codex resume '+recovery.sessionId)).toBe(true);
    expect(existsSync(recovery.session)).toBe(true);
    const relay = output('load',saved.ref,'--to','pi');
    expect(relay.resume).toContain('pi --session '+shellWord(relay.session));
    expect(relay.resume).toContain('PI_CODING_AGENT_DIR='+shellWord(relay.piHome));
    expect(existsSync(relay.session)).toBe(true);
    const isolated = output('load',saved.ref,'--to','pi','--isolated-state');
    expect(isolated.piHome).toBeUndefined();
    expect(isolated.resume).not.toContain('PI_CODING_AGENT_DIR=');
    const check = output('doctor');
    expect(check.store).toMatchObject({valid:true,initialized:true});
    expect(check.sandbox.boundaryTested).toBe(false);
    expect(invoke('save','--pick').status).toBe(1);
    expect(invoke('load',saved.ref,'--target','pi','--to','codex').status).toBe(1);
    expect(invoke('save','-t','name','--base','other').status).toBe(1);
  } finally { rmSync(root,{recursive:true,force:true}); }
},30000);

test('doctor accepts an uninitialized store without writing to a read-only HOME',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'doctor-first-run-')));
  const home=join(root,'home');
  mkdirSync(home,{mode:0o555});
  try{
    const env={HOME:home,TMPDIR:root,PATH:join(root,'empty-path')};
    const run=(...args:string[])=>spawnSync(process.execPath,[cli,'doctor',...args],{env,cwd:root,encoding:'utf8'});
    for(const path of [undefined,join(home,'custom-store')]){
      const args=path?['--store',path]:[];
      const first=run(...args,'--json');
      expect(first.status,first.stderr).toBe(0);
      expect(JSON.parse(first.stdout).store).toMatchObject({
        path:path??join(home,'.capsule','store'),initialized:false,valid:true,
        refs:{},objects:0,unreferenced:0,locks:[],temporaryRefs:[],seal:{status:'absent'},errors:[],
      });
      expect(run(...args).status).toBe(0);
      expect(readdirSync(home)).toEqual([]);
    }
    // The absence of a store is distinct from damage to an existing store.
    const store=join(root,'broken');
    mkdirSync(join(store,'refs'),{recursive:true});
    writeFileSync(join(store,'refs','bad'),'invalid');
    const corrupt=run('--store',store,'--json');
    expect(corrupt.status).toBe(1);
    expect(JSON.parse(corrupt.stdout).store).toMatchObject({initialized:true,valid:false});
  }finally{
    chmodSync(home,0o700);
    rmSync(root,{recursive:true,force:true});
  }
});

test('numbered saves follow an appending open turn only while the same completed prefix survives',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'active-number-')));
  try{
    const home=join(root,'home'),cwd=join(root,'project'),directory=join(home,'.codex','sessions','2025','01','01');
    const env={HOME:home,TMPDIR:root,PATH:process.env.PATH,CODEX_HOME:join(home,'.codex'),CAPSULE_HOME:join(home,'.capsule')};
    expect(spawnSync(process.execPath,[setup,root],{env}).status).toBe(0);
    mkdirSync(directory,{recursive:true});
    const original=readFileSync(join(root,'rollout.jsonl'),'utf8'),file=join(directory,'rollout-active.jsonl');
    const event=(type:string,message?:string)=>JSON.stringify({type:'event_msg',timestamp:new Date(0).toISOString(),payload:{type,message}})+'\n';
    const open=original+event('task_started')+event('user_message','Unanswered question');
    const invoke=(...args:string[])=>spawnSync(process.execPath,[cli,...args],{cwd,env,encoding:'utf8'});
    writeFileSync(file,open);
    const list=invoke('sessions','--json');
    expect(JSON.parse(list.stdout).sessions[0]).toMatchObject({previousTurn:true,status:'ready'});
    writeFileSync(file,event('token_count'),{flag:'a'});
    const saved=invoke('save','1','-t','previous','-w','none','--json');
    expect(saved.status,saved.stderr).toBe(0);
    expect(JSON.parse(saved.stdout).notes.join(' ')).toContain('last completed turn');
    const loaded=invoke('load','previous','--to','codex','--isolated-state','--into',join(root,'copy'),'--json');
    expect(loaded.status,loaded.stderr).toBe(0);
    expect(readFileSync(JSON.parse(loaded.stdout).session,'utf8')).not.toContain('Unanswered question');
    writeFileSync(file,open.replace('evidence','contents')+event('token_count'));
    expect(invoke('save','1','-t','rewritten').status).not.toBe(0);
    writeFileSync(file,open+event('task_complete')+event('task_started'));
    expect(invoke('save','1','-t','advanced').status).not.toBe(0);

    const first=original.split('\n')[0]+'\n'+event('task_started')+event('user_message','First question');
    writeFileSync(file,first);
    expect(JSON.parse(invoke('sessions','--json').stdout).sessions[0]).toMatchObject({unanswered:true,status:'ready'});
    writeFileSync(file,event('token_count'),{flag:'a'});
    const prompt=invoke('save','1','-w','none','-t','prompt','--json');
    expect(prompt.status,prompt.stderr).toBe(0);
    expect(JSON.parse(prompt.stdout).notes.join(' ')).toContain('last submitted question');
    writeFileSync(file,event('user_message','Another question'),{flag:'a'});
    expect(invoke('save','1','-t','new-question').status).not.toBe(0);
  }finally{rmSync(root,{recursive:true,force:true});}
},15000);
