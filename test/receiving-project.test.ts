import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {desktopRestore} from '../src/desktop-restore.ts';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {writeJsonRows} from '../src/session-io.ts';
import {nativeSessionFiles} from '../src/session-discovery.ts';
import {assertReceivingProject,captureReceivingProject,planReceivingProject} from '../src/workspace/receiving-project.ts';

const cleanup:(()=>void)[]=[];
afterEach(()=>{while(cleanup.length)cleanup.pop()!();});
function fixture(){
  const root=mkdtempSync(join(tmpdir(),'capsule-receiving-proof-'));
  const previous=new Map<string,string|undefined>();
  for(const [key,name]of [['HOME','home'],['CODEX_HOME','codex'],['PI_CODING_AGENT_DIR','pi'],['DSH_HOME','dsh'],
    ['CLAUDE_CONFIG_DIR','claude'],['CAPSULE_HOME','capsule'],['CAPSULE_ANTIGRAVITY_HOME','antigravity']]){
    previous.set(key,process.env[key]);process.env[key]=join(root,'profiles',name);mkdirSync(process.env[key]!,{recursive:true});
  }
  cleanup.push(()=>{for(const [key,value]of previous)value===undefined?delete process.env[key]:process.env[key]=value;rmSync(root,{recursive:true,force:true});});
  const project=join(root,'source');mkdirSync(project);
  const session=join(root,'source.jsonl');
  writeJsonRows(session,convertSessionRows({},[{role:'user',content:'Review synthetic receiving-project evidence.'},
    {role:'assistant',content:'Synthetic review complete.'}],{},'pi',project,'receiving-proof',[]));
  const store=new Store(join(root,'store'));
  const saved=save(store,{harness:'pi',session,workspace:project,workspaceMode:'none',statCache:false});
  return {root,project,session,store,image:saved.image};
}

test('native imports reject every other client state tree before publishing a session',async()=>{
  const f=fixture();
  for(const key of ['CODEX_HOME','DSH_HOME','CLAUDE_CONFIG_DIR','CAPSULE_ANTIGRAVITY_HOME','CAPSULE_HOME']){
    const target=process.env[key]!,sentinel=join(target,'receiver-sentinel');writeFileSync(sentinel,'Keep receiving state.\n');
    await expect(desktopRestore(f.store,f.image,'pi',target,undefined,true)).rejects.toThrow('separate');
    expect(readFileSync(sentinel,'utf8')).toBe('Keep receiving state.\n');
    expect([...nativeSessionFiles('pi',process.env,process.env.HOME!)]).toHaveLength(0);
    const alias=join(f.root,'alias-'+key);symlinkSync(target,alias);
    await expect(desktopRestore(f.store,f.image,'pi',alias,undefined,true)).rejects.toThrow('separate');
    const child=join(target,'nested-project');mkdirSync(child);
    await expect(desktopRestore(f.store,f.image,'pi',child,undefined,true)).rejects.toThrow('separate');
    expect(existsSync(join(process.env.CAPSULE_HOME!,'restores'))).toBe(false);
  }
});

test('project proofs allow working-file edits and bind a selected directory alias to its original project',()=>{
  const f=fixture(),project=join(f.root,'receiving');mkdirSync(project);
  const alias=join(f.root,'selected-alias');symlinkSync(project,alias);
  const proof=captureReceivingProject(alias,f.store.root);
  expect(proof.project).toBe(project);
  writeFileSync(join(project,'business.txt'),'A new receiving edit.\n');
  expect(()=>assertReceivingProject(proof,f.store.root)).not.toThrow();
});

test('project proofs reject protected aliases, another project, replacements and missing directories',()=>{
  for(const change of ['profile','project','replace','missing']){
    const f=fixture(),project=join(f.root,'receiving');mkdirSync(project);
    const proof=captureReceivingProject(project,f.store.root),saved=project+'-original';renameSync(project,saved);
    if(change==='profile')symlinkSync(process.env.DSH_HOME!,project);
    if(change==='project')symlinkSync(f.project,project);
    if(change==='replace')mkdirSync(project);
    expect(()=>assertReceivingProject(proof,f.store.root)).toThrow('Receiving project changed');
  }
});

test('native imports still receive into an ordinary project without changing its files',async()=>{
  const f=fixture(),project=join(f.root,'receiving');mkdirSync(project);
  const file=join(project,'business.txt');writeFileSync(file,'Keep receiving files.\n');
  const restored=await desktopRestore(f.store,f.image,'pi',project,undefined,true);
  expect(restored.workspace).toBe(project);expect(readFileSync(file,'utf8')).toBe('Keep receiving files.\n');
  expect([...nativeSessionFiles('pi',process.env,process.env.HOME!)]).toHaveLength(1);
});

test('an existing project replaced during conversion cannot receive the session or overlay',async()=>{
  for(const attach of [false,true]){
    const f=fixture(),project=join(f.root,'target');mkdirSync(project);
    let replaced=false;
    await expect(desktopRestore(f.store,f.image,'pi',project,undefined,true,{
      ...(attach?{attach:project}:{}),
      onViewMessage(){
        if(replaced)return;
        replaced=true;renameSync(project,project+'-original');mkdirSync(project);
        writeFileSync(join(project,'notes'),'Stay here.');
      },
    })).rejects.toThrow('Receiving project changed');
    expect(readFileSync(join(project,'notes'),'utf8')).toBe('Stay here.');
    expect(existsSync(join(project,'.agent-go-attach.lock'))).toBe(false);
    expect([...nativeSessionFiles('pi',process.env,process.env.HOME!)]).toHaveLength(0);
  }
});

test('a planned destination rejects a new occupant, a rebound alias or a different parent',()=>{
  const f=fixture(),parent=join(f.root,'parent'),alias=join(f.root,'alias');
  mkdirSync(parent);
  symlinkSync(parent,alias);
  const existing=planReceivingProject(alias,f.store.root);
  const next=planReceivingProject(join(alias,'next'),f.store.root);
  const fresh=planReceivingProject(join(parent,'fresh'),f.store.root);
  existing.verify();next.verify();fresh.verify();
  mkdirSync(next.project);
  expect(()=>next.verify()).toThrow('changed');
  rmSync(alias);symlinkSync(f.project,alias);
  expect(()=>existing.verify()).toThrow('changed');
  renameSync(parent,parent+'-old');mkdirSync(parent);
  expect(()=>fresh.verify()).toThrow('parent changed');
});


test('Pi native restore publishes to the configured flat session directory and is discoverable',async()=>{
  const f=fixture(),project=join(f.root,'receiving');mkdirSync(project);
  const custom=join(project,'session-history');
  mkdirSync(join(project,'.pi'));
  writeFileSync(join(project,'.pi','settings.json'),JSON.stringify({sessionDir:'session-history'}));
  const restored=await desktopRestore(f.store,f.image,'pi',project,undefined,true);
  expect(dirname(restored.session)).toBe(custom);
  expect([...nativeSessionFiles('pi',process.env,process.env.HOME!,false,project)]).toEqual([restored.session]);
  expect(restored.piHome).toBe(process.env.PI_CODING_AGENT_DIR!);
  expect(save(f.store,{harness:'pi',session:restored.session,workspace:project,workspaceMode:'none'}).image).toHaveLength(64);
});

test('Pi restore to a new project honors the restored project sessionDir',async()=>{
  const f=fixture(),target=join(f.root,'new-project');
  mkdirSync(join(f.project,'.pi'));
  writeFileSync(join(f.project,'.pi','settings.json'),JSON.stringify({sessionDir:'custom-flat'}));
  const {image}=save(f.store,{harness:'pi',session:f.session,workspace:f.project,workspaceMode:'full'});
  const restored=await desktopRestore(f.store,image,'pi',f.project,target,false);
  expect(existsSync(join(target,'.pi','settings.json'))).toBe(true);
  expect(dirname(restored.session)).toBe(join(target,'custom-flat'));
  expect([...nativeSessionFiles('pi',process.env,process.env.HOME!,false,target)]).toEqual([restored.session]);
});

test('an imported Pi directory cannot redirect writes outside a new project',async()=>{
  const f=fixture(),target=join(f.root,'new-project'),outside=join(f.root,'outside');
  mkdirSync(join(f.project,'.pi'));
  writeFileSync(join(f.project,'.pi','settings.json'),JSON.stringify({sessionDir:'../outside'}));
  const {image}=save(f.store,{harness:'pi',session:f.session,workspace:f.project,workspaceMode:'full'});
  await expect(desktopRestore(f.store,image,'pi',f.project,target,false)).rejects.toThrow('sessionDir');
  expect(existsSync(outside)).toBe(false);
  expect(existsSync(target)).toBe(false);
  const override=join(f.root,'chosen');
  const prior=process.env.PI_CODING_AGENT_SESSION_DIR;
  process.env.PI_CODING_AGENT_SESSION_DIR=override;
  try{
    const restored=await desktopRestore(f.store,image,'pi',f.project,target,false);
    expect(dirname(restored.session)).toBe(override);
  }finally{
    if(prior===undefined)delete process.env.PI_CODING_AGENT_SESSION_DIR;
    else process.env.PI_CODING_AGENT_SESSION_DIR=prior;
  }
});
