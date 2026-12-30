import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {load,save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {closeGraphSeal} from '../src/storage/graph/seal.ts';
import {rowsFromFile,writeJsonRows} from '../src/session-io.ts';
import {registeredHarnesses,restorableHarnesses} from '../src/harnesses/catalog.ts';
import {t3Input} from './t3code-fixture.ts';
import {writeNativeFixture} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {writeComplexRollout} from './regression-corpus/RC-004-dsh-deepseek-system-update-resume/fixture.ts';
import {paginatedRollout,turns,customReceiverConfig} from './regression-corpus/RC-005-codex-custom-provider-and-paginated-history/fixture.ts';
import {gitEnvironment} from './regression-corpus/RC-007-cross-platform-git-degraded-env/fixture.ts';

const cli=resolve(import.meta.dir,'../src/cli.ts');
const fresh=()=>realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-corpus-')));
const run=(args:string[],cwd:string,env:NodeJS.ProcessEnv)=>spawnSync(process.execPath,[cli,...args,'--json'],{cwd,env,encoding:'utf8',timeout:15000});
function success(args:string[],cwd:string,env:NodeJS.ProcessEnv) {
  const child=run(args,cwd,env);
  expect(child.status,child.stderr||child.error?.message).toBe(0);
  return JSON.parse(child.stdout);
}

for(const target of restorableHarnesses.filter(host=>host!=='codex')){
  test('RC-003 Codex JS shell and chunk frames appear only in the '+target+' native tool lane',()=>{
    const dir=fresh();
    const store=new Store(join(dir,'store'));
    try {
      const cwd=join(dir,'project');
      const answer=writeComplexRollout(dir,cwd);
      const {image}=save(store,{harness:'codex',workspace:cwd,session:join(dir,'rollout-deepseek-fixture.jsonl')});
      const restored=load(store,image,join(dir,'receiver'),target,target==='t3code'?{t3Provider:'claude'}:{});
      const native=target==='t3code'?'claude':target;
      expect(restored.harness).toBe(native);
      const surface=nativeSurface(native,rowsFromFile(restored.session));
      expect(surface.conversation.filter(m=>m.role==='assistant').map(m=>m.text))
        .toEqual(['我先查看控制台状态。',answer,'没有运行测试。']);
      if(target==='pi-roam'){
        expect(readFileSync(restored.session,'utf8')).not.toMatch(/console-online|verified-path|toolCall|toolResult/);
        return;
      }
      const shells=surface.calls.filter(c=>c.name===(native==='claude'?'Bash':'bash'));
      expect(shells).toHaveLength(2);
      const results=shells.map(c=>surface.results.find(r=>r.id===c.id)?.text);
      expect(results).toEqual(['console-online\nlocal-status-ok\n','verified-path']);
    }finally{closeGraphSeal(store.root);rmSync(dir,{recursive:true,force:true});}
  },10000);
}

// Each newly registered reader must handle the same project without inspecting
// business files. Poisoned Git metadata also detects accidental Git traversal.
for(const host of registeredHarnesses){
  test('RC-001/007 '+host+' in-place move leaves unreadable workspace and unavailable Git untouched',()=>{
    const root=fresh(),project=join(root,'project'),blocked=join(project,'business');
    try{
      const env:NodeJS.ProcessEnv=gitEnvironment(root,'missing');
      mkdirSync(blocked,{recursive:true});
      writeFileSync(join(blocked,'data.bin'),'private fixture');
      writeFileSync(join(project,'.git'),'gitdir: missing-fixture-git-dir\n');
      chmodSync(blocked,0);
      const args=host==='t3code'?[]:['--session',writeNativeFixture(host,root,project)];
      if(host==='t3code'){t3Input(root,project);env.T3CODE_HOME=join(root,'profile');}
      const restored=success(['move',...args,'--harness',host,'--to','pi'],project,env).restored;
      const store=new Store(join(root,'home','.capsule','store'));
      const image=store.image(restored.image);
      expect([image.harness,image.workspaceMode,restored.workspace]).toEqual([host,'none',project]);
      expect(store.json<{entries:unknown[]}>(image.workspace).entries).toEqual([]);
      expect(existsSync(restored.session)).toBe(true);
    }finally{if(existsSync(blocked))chmodSync(blocked,0o700);rmSync(root,{recursive:true,force:true});}
  },15000);
}

for(const mode of ['missing','ownership','no-global-config'] as const){
  test('RC-007 '+mode+' preserves project discovery, in-place handoff and checkout data',()=>{
    const root=fresh(),project=join(root,'project');
    try{
      const env=gitEnvironment(root,mode);
      const home=join(root,'home');
      mkdirSync(project);
      execFileSync('git',['init','-q','--template=',project],{env:{...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
      writeFileSync(join(project,'.gitignore'),'private-draft.txt\n');
      writeFileSync(join(project,'private-draft.txt'),'Local draft that must stay on this device.');
      const state=join(home,'.codex','sessions','2000','01','01');
      mkdirSync(state,{recursive:true});
      const rows=paginatedRollout(project);
      writeJsonRows(join(state,'rollout-git-fixture.jsonl'),rows);
      expect(success(['sessions'],project,env).sessions.filter((s:any)=>s.status==='ready')).toHaveLength(1);
      expect(success(['doctor'],project,env).store.valid).toBe(true);
      const {image}=success(['save','-t','checkpoint','--workspace','none'],project,env);
      const saved=new Store(join(home,'.capsule','store')).image(image);
      expect(saved.workspaceMode).toBe('none');
      expect(success(['load',image,'--to','pi','--here'],project,env).workspace).toBe(project);
      const ejected=success(['move','--harness','codex','--to','pi'],project,env);
      expect(ejected.restored.workspace).toBe(project);
      if(mode==='no-global-config'){
        const packed=success(['save','-t','full','-w','all','--harness','codex'],project,env);
        expect(packed.image).toBeTruthy();
        const restored=load(new Store(join(home,'.capsule','store')),packed.image,join(root,'restored'),'codex');
        expect(existsSync(join(restored.workspace,'private-draft.txt'))).toBe(false);
      }else{
        for(const args of [['save','-t','full','-w','all','--harness','codex'],['plan']]){
          const rejected=run(args,project,env);
          expect(rejected.status).toBe(1);
          expect(JSON.parse(rejected.stderr).error).toMatch(/Git/);
        }
        expect(new Store(join(home,'.capsule','store')).readRef('full')).toBeNull();
      }
      expect(readFileSync(join(project,'private-draft.txt'),'utf8')).toContain('must stay');
    }finally{rmSync(root,{recursive:true,force:true});}
  },20000);
}

test('RC-005 rematerializes every paginated item and selects the receiver provider',()=>{
  const root=fresh();
  try{
    const project=join(root,'project'),home=join(root,'home'),codex=join(home,'.codex');
    mkdirSync(codex,{recursive:true});mkdirSync(project);
    writeFileSync(join(codex,'config.toml'),customReceiverConfig);
    const env={...process.env,HOME:home,CODEX_HOME:codex,CAPSULE_HOME:join(home,'.capsule')};
    const rows=paginatedRollout(project), session=join(root,'rollout.jsonl');writeJsonRows(session,rows);
    const {image}=success(['save','-w','all','--harness','codex','--session',session],project,env);
    const restored=success(['load',image,'--to','codex','--here'],project,env);
    const output=[...rowsFromFile(restored.session)].map(r=>r.payload as any);
    expect(output[0]).toMatchObject({model_provider:'vault-provider',history_mode:'legacy',source:'cli'});
    expect(output.filter(r=>r.type==='user_message').map(r=>r.message)).toEqual(turns.map(p=>p[0]));
    expect(output.filter(r=>r.type==='agent_message').map(r=>r.message)).toEqual(turns.map(p=>p[1]));
    if(process.env.CAPSULE_CORPUS_NATIVE==='1'){
      const binary=process.env.CAPSULE_CODEX_BIN;
      if(!binary)throw new Error('Set CAPSULE_CODEX_BIN to the official Codex app-server executable for RC-005.');
      const reader=join(import.meta.dir,'regression-corpus/RC-005-codex-custom-provider-and-paginated-history/read-history.py');
      const host=spawnSync('python3',[reader,binary,restored.sessionId,project,JSON.stringify(turns)],{env,encoding:'utf8',timeout:30000});
      expect(host.status,host.stderr||host.error?.message).toBe(0);
      expect(JSON.parse(host.stdout)).toMatchObject({sidebar:true,turns:3,pages:3,nativeHistory:'turn-pages',resumed:true});
      console.info('RC-005 official app-server:',host.stdout.trim());
    }
  }finally{rmSync(root,{recursive:true,force:true});}
},40000);

// Six to nine CLI launches can exceed Bun's default five seconds on macOS CI.
test('RC-008 a case-only rename keeps the sole image reachable through the original ref file',()=>{
  const root=fresh(),project=join(root,'project');
  try{
    mkdirSync(project);
    const env=gitEnvironment(root,'no-global-config');
    const session=writeNativeFixture('codex',root,project);
    const saved=success(['save','--harness','codex','--session',session,'--dir',project,'-w','none','-t','Demo'],project,env);
    const before=statSync(saved.savedPath);
    const original=success(['store','fsck'],project,env);
    expect(success(['image','rename','Demo','demo','-f'],project,env).overwritten).toBe(false);
    const check=success(['store','fsck'],project,env);
    expect(check.valid).toBe(true);
    expect(check.refs).toEqual({demo:saved.image});
    expect(check.unreferenced).toBe(original.unreferenced);
    // Also catch copy-and-unlink on case-sensitive Linux runners.
    const lower=join(env.CAPSULE_HOME,'store','refs','demo');
    expect(statSync(lower).ino).toBe(before.ino);
    expect(success(['image','rename','demo','Demo'],project,env).overwritten).toBe(false);
    expect(success(['store','fsck'],project,env).refs).toEqual({Demo:saved.image});
    if(!existsSync(lower)){
      // Same spelling modulo case and even the same image ID, but two files.
      writeFileSync(lower,saved.image+'\n',{flag:'wx'});
      expect(run(['image','rename','Demo','demo'],project,env).status).toBe(1);
      expect(success(['store','fsck'],project,env).refs).toEqual({Demo:saved.image,demo:saved.image});
      expect(success(['image','rename','Demo','demo','-f'],project,env).overwritten).toBe(true);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
},20000);
