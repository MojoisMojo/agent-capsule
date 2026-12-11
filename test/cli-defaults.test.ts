import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {readdirSync,copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync} from 'node:fs';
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
    const listed = output('sessions','--json');
    expect(listed.sessions.map((row:any)=>row.status)).toEqual(['ready','skipped']);
    expect(listed.workspace).toBe(project);
    expect(existsSync(app)).toBe(false);
    expect(invoke('pack','--pick','2').stderr).toContain('open turn');
    const saved = output('save','--strict-single');
    expect(saved.ref).toBe('project-latest');
    expect(saved.source.session).toBe(join(state,'rollout-complete.jsonl'));
    expect(saved.loadCommand).toBe('capsule open project-latest');
    expect(saved.openCommand).toBe('cap open project-latest');
    const [receiptName] = readdirSync(join(app,'store','.session-checkpoints'));
    const receiptFile = join(app,'store','.session-checkpoints',receiptName);
    const originalReceipt = readFileSync(receiptFile,'utf8');
    expect(JSON.parse(originalReceipt).image).toBe(saved.image);
    // A discarded or damaged local hint must force a real capture and recover.
    writeFileSync(receiptFile,'{}');
    const afterDamage = output('save');
    expect(afterDamage.image).toBe(saved.image);
    expect(JSON.parse(readFileSync(receiptFile,'utf8')).image).toBe(saved.image);
    const fullyScanned = output('save','--no-stat-cache');
    expect(fullyScanned.image).toBe(saved.image);
    expect(fullyScanned.statCache.hits).toBe(0);
    expect(fullyScanned.sessionCache).toBe('off');
    await Bun.sleep(1100);
    output('save'); // The first observation may have been in the source timestamp's own tick.
    expect(output('save').sessionCache).toBe('hit');
    writeFileSync(join(project,'extra.txt'),'A workspace-only change.\n');
    expect(output('save').sessionCache).toBe('hit');
    expect(output('save').sessionCache).toBe('hit');
    rmSync(join(project,'extra.txt'));

    expect(statSync(join(app,'store')).mode & 0o777).toBe(0o700);
    const recovery = output('load',saved.ref,'--to','codex');
    expect(readFileSync(join(recovery.workspace,'AGENTS.md'),'utf8')).toContain('Check the evidence');
    expect(recovery.resume).toContain('CODEX_HOME='+shellWord(recovery.codexHome));
    expect(recovery.resume.endsWith('codex resume '+recovery.sessionId)).toBe(true);
    expect(existsSync(recovery.session)).toBe(true);
    const relay = output('migrate',saved.ref,'--to','pi');
    expect(relay.resume).toContain('pi --session '+shellWord(relay.restored.session));
    expect(existsSync(relay.restored.session)).toBe(true);
    expect(relay.resume).toContain('PI_CODING_AGENT_DIR='+shellWord(relay.restored.piHome));
    const isolated=output('load',saved.ref,'--to','pi','--isolated-state');
    expect(isolated.piHome).toBeUndefined();expect(isolated.resume).not.toContain('PI_CODING_AGENT_DIR=');
    const check = output('doctor');
    expect(check.store.valid).toBe(true);
    expect(check.sandbox.boundaryTested).toBe(false);
    expect(invoke('save','--pick').status).toBe(1);
    expect(invoke('load',saved.ref,'--target','pi','--to','codex').status).toBe(1);
    expect(invoke('save','name','--ref','other').status).toBe(1);
  } finally { rmSync(root,{recursive:true,force:true}); }
},30000);

test('an existing image digest takes priority over a same-named archive unless a file path is explicit',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-image-selector-'));
  try{
    const project=join(root,'project');mkdirSync(project);
    const env:Record<string,string>={PATH:process.env.PATH??'',LANG:'C.UTF-8',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
    for(const [key,name]of [['HOME','home'],['CODEX_HOME','codex'],['PI_CODING_AGENT_DIR','pi'],['DSH_HOME','dsh'],
      ['CLAUDE_CONFIG_DIR','claude'],['CAPSULE_HOME','capsule'],['CAPSULE_ANTIGRAVITY_HOME','antigravity']]){
      env[key]=join(root,name);mkdirSync(env[key]);
    }
    const store=join(root,'store');
    const run=(...args:string[])=>{
      const result=spawnSync(process.execPath,[cli,...args,'--store',store,'--json'],{cwd:project,env,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);return JSON.parse(result.stdout);
    };
    const source=(name:string)=>{
      const session=join(root,name+'.jsonl'),timestamp='2025-01-01T00:00:00Z';
      const rows=[{type:'session',version:3,id:name,cwd:project,timestamp},
        {type:'message',id:'user',parentId:null,timestamp,message:{role:'user',content:[{type:'text',text:'Remember synthetic '+name+'.'}]}},
        {type:'message',id:'assistant',parentId:'user',timestamp,message:{role:'assistant',stopReason:'stop',content:[{type:'text',text:'Synthetic '+name+' recorded.'}]}}];
      writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));return session;
    };
    const alpha=run('save','alpha','--harness','pi','--session',source('alpha'),'--workspace',project,'--workspace-mode','none');
    const beta=run('save','beta','--harness','pi','--session',source('beta'),'--workspace',project,'--workspace-mode','none','-o',join(project,alpha.image));
    const opened=run('open',alpha.image,'--to','pi','--isolated-state','--into',join(root,'stored-image'));
    expect(opened.image).toBe(alpha.image);expect(readFileSync(opened.session,'utf8')).toContain('Synthetic alpha recorded.');
    const file=run('open','./'+alpha.image,'--to','pi','--isolated-state','--into',join(root,'explicit-file'));
    expect(file.image).toBe(beta.image);expect(readFileSync(file.session,'utf8')).toContain('Synthetic beta recorded.');
    const unknown='a'.repeat(64);copyFileSync(join(project,alpha.image),join(project,unknown));
    expect(run('open',unknown,'--to','pi','--isolated-state','--into',join(root,'unknown-file')).image).toBe(beta.image);
  }finally{rmSync(root,{recursive:true,force:true});}
},30000);
