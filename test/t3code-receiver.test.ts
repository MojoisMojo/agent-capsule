import {test,expect} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {writeNativeFixture,question,finalAnswer} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';
import {t3Fixture} from './t3code-fixture.ts';

function fixture(source:'pi'|'dsh'|'claude'|'codex'='pi'){
  const f=t3Fixture();
  f.add();
  const files=[f.session,f.session+'-wal'];
  const before=files.map(path=>readFileSync(path));
  const session=writeNativeFixture(source,f.root,f.cwd);
  const store=new Store(join(f.env.CAPSULE_HOME,'store'));
  const {image}=save(store,{harness:source,session,workspace:f.cwd,statCache:false});
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH,...f.env};
  async function cli(...args:string[]){
    const child=Bun.spawn([process.execPath,join(import.meta.dir,'../src/cli.ts'),...args,'--json'],
      {cwd:f.cwd,env,stdout:'pipe',stderr:'pipe'});
    const [code,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    if(code!==0)throw new Error(stderr||stdout);
    return JSON.parse(stdout);
  }
  return {...f,cli,env,image,sessionPath:session,close(){
    try{expect(files.map(path=>readFileSync(path))).toEqual(before);}finally{f.close();}
  }};
}

for(const [source,provider] of [['pi','codex'],['dsh','claude'],['claude','claude'],['codex','codex']] as const){
  test('T3 offline '+source+' publishes a resumable '+provider+' log and leaves projections intact',async()=>{
    const f=fixture(source);
    try{
      const options=source==='dsh'?['--t3-provider','claude']:[];
      const r=source==='pi'?(await f.cli('move','--image',f.image,'--to','t3code')).restored:
        await f.cli('load',f.image,'--to','t3code',...options);
      expect(r).toMatchObject({workspace:f.cwd,harness:provider,requestedHarness:'t3code',t3code:{provider,status:'manual'}});
      expect(r.t3code.instructions).toContain('import local');
      expect(r.resumeArgv).toContain(r.sessionId);
      expect(r.session.startsWith(join(f.root,'.'+provider))).toBe(true);
      expect(JSON.parse(readFileSync(join(r.directory,'recovery.json'),'utf8')).t3code).toEqual(r.t3code);
      const chat=nativeSurface(provider,rowsFromFile(r.session));
      if(source===provider)expect(chat.conversation.some(m=>m.role==='user'&&m.text.endsWith(question))).toBe(true);
      else expect(chat.conversation).toContainEqual({role:'user',text:question});
      expect(chat.conversation.at(-1)).toEqual({role:'assistant',text:finalAnswer});
    }finally{f.close();}
  },15000);
}

test('T3 isolated state and invalid options leave active profiles alone',async()=>{
  const f=fixture();
  try{
    const args=['load',f.image,'--to','t3code'];
    await expect(f.cli(...args,'--t3-provider','other')).rejects.toThrow('--t3-provider');
    await expect(f.cli('load',f.image,'--to','claude','--t3-provider','codex')).rejects.toThrow('--to t3code');
    const r=await f.cli(...args,'--t3-provider','claude','--isolated-state');
    expect(r.t3code).toMatchObject({status:'isolated',provider:'claude'});
    expect(r.session.startsWith(r.directory)).toBe(true);
    expect(existsSync(join(f.root,'.claude'))).toBe(false);
    expect(existsSync(join(f.root,'.codex'))).toBe(false);
  }finally{f.close();}
});

test('T3 can bind a registered linked checkout while protecting the profile',async()=>{
  const f=fixture();
  try{
    const parent=join(f.home,'worktrees'),checkout=join(parent,'feature');
    mkdirSync(parent);
    const git=(...args:string[])=>execFileSync('git',args,{cwd:f.cwd,env:f.env,stdio:'pipe'});
    git('init','-q');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-m','initial');
    git('worktree','add','-b','fixture',checkout);
    const move=(into:string)=>f.cli('move','--image',f.image,'--to','t3code','--into',into);
    for(const path of [parent,join(parent,'other'),f.directory,f.home])await expect(move(path)).rejects.toThrow('receiving profiles');
    const {restored}=await move(checkout);
    expect(restored.workspace).toBe(checkout);
    expect([...rowsFromFile(restored.session)][0].payload.cwd).toBe(checkout);
  }finally{f.close();}
},15000);
