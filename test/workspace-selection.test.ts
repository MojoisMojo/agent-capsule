import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {Store,load,saveCapture,type Capture} from '../src/index.ts';
import {restoreTree} from '../src/tree.ts';
import {treePaths} from '../src/inspect.ts';
import {createBundle,unbundle} from '../src/bundle.ts';
import {planWorkspace} from '../src/plan.ts';
import {desktopRestore} from '../src/desktop-restore.ts';
import {captureWorkspace} from '../src/workspace/capture.ts';
import {withSourceStatCache} from '../src/workspace/stat-cache.ts';
import type {RecordValue} from '../src/types.ts';

const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const release of cleanup.splice(0).reverse())release();});
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'workspace-selection-')));
  const home=join(root,'home');
  const isolated={HOME:home,CAPSULE_HOME:join(home,'.capsule'),PI_CODING_AGENT_DIR:join(home,'.pi','agent')};
  const previous=Object.keys(isolated).map(key=>[key,process.env[key]] as const);
  cleanup.push(()=>{
    for(const [key,value] of previous){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(root,{force:true,recursive:true});
  });
  mkdirSync(home);
  Object.assign(process.env,isolated);
  const workspace=join(root,'project'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
  mkdirSync(workspace);
  const put=(file:string,text='fixture\n')=>{
    const path=join(workspace,file);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,text);
  };
  const capture:Capture={harness:'pi',harnessVersion:'1.5.2',model:{provider:'fixture',modelId:'example'},notes:[],
    native:JSON.stringify({type:'session',version:3,id:'fixture',cwd:workspace,timestamp:'2025-01-01T00:00:00Z'})+'\n',
    context:{messages:[{role:'user',content:'Inspect the synthetic example',timestamp:1}]}};
  writeFileSync(session,capture.native);
  const options={workspace,session,ref:'sample'};
  const repo=(cwd:string)=>(...args:string[])=>execFileSync('git',['-C',cwd,...args],{
    encoding:'utf8',env:{PATH:process.env.PATH,HOME:home,GIT_CONFIG_NOSYSTEM:'1'},stdio:['ignore','pipe','pipe']}).trimEnd();
  const git=repo(workspace);
  function commit(message:string){
    git('add','tracked.txt');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm',message);
    return git('rev-parse','HEAD');
  }
  return {root,workspace,store,capture,options,put,git,repo,commit};
}

test('one workspace combines member files without matching Skill calls across sessions', () => {
  const {root, workspace, store, put} = fixture();
  for (const file of ['a', 'b', 'unused', 'skills/local/SKILL.md']) put(file);
  function skill(name: string) {
    const dir = join(root, 'home', '.agents', 'skills', name);
    mkdirSync(dir, {recursive: true});
    const file = join(dir, 'SKILL.md');
    writeFileSync(file, 'fixture');
    return file;
  }
  const call = (id: string, path: string): RecordValue => ({
    role: 'assistant', content: [{type: 'toolCall', name: 'read', id, arguments: {path}}],
  });
  const result = (toolCallId: string): RecordValue => ({role: 'toolResult', toolCallId});
  const members = [
    [call('file', 'a'), call('split', skill('incomplete'))],
    [result('split'), call('file', 'b'), call('ok', skill('confirmed')), result('ok')],
  ];
  const project = withSourceStatCache(store, 'off', cache => captureWorkspace(store, {
    workspaceMode: 'used', content: {chat: 'full', skills: 'auto', paths: 'keep'},
  }, {
    cwd: workspace, historyOnly: false, cache, expected: undefined, report: {count: 0, excluded: []}, notes: [],
    evidence: (_, read) => members.map(rows => read(rows)),
  }));
  const paths = (id: string) => [...treePaths(store, id)].map(item => item.path).sort();
  expect(paths(project.workspaceId)).toEqual(['a', 'b']);
  expect(paths(project.resourcesId!)).toEqual(['skills/confirmed/SKILL.md', 'skills/local/SKILL.md']);
  expect(project.globalSkills).toEqual(['confirmed']);
});

test('used reads tool arguments and patches, includes skills and applies exclusions after selection',()=>{
  const {root,workspace,store,capture,options,put}=fixture();
  const skills=['AGENTS.md','CLAUDE.md','skills/local/SKILL.md','.agents/skills/demo/SKILL.md'];
  for(const name of [...skills,'src/a','src/b','src/c','src/extra','unused','.env','omitted','node_modules/generated','ignored'])put(name);
  put('.capsuleignore','ignored\n');
  writeFileSync(join(root,'outside'),'private fixture');
  symlinkSync(join(root,'outside'),join(workspace,'link'));
  const call=(name:string,args:Record<string,string>)=>({type:'toolCall',name,arguments:args});
  capture.context.messages=[{role:'user',content:'unused'}, {role:'assistant',content:[
    call('read',{path:'./src/a'}),call('edit',{file_path:join(workspace,'src/b')}),
    call('apply_patch',{input:'*** Begin Patch\n*** Update File: src/c\n*** End Patch'}),
    call('read',{path:'link'}),call('read',{path:'../outside'}),call('read',{path:'.env'}),
    call('read',{path:'ignored'}),call('write',{path:'omitted'}),call('read',{path:'node_modules/generated'}),
  ]}];
  const paths=(workspaceMode:'used'|'skills'|'skeleton')=>{
    const {image}=saveCapture(store,capture,{...options,workspaceMode,include:['./src//extra'],exclude:['./omitted/']});
    return [...treePaths(store,store.image(image).workspace)].map(item=>item.path).sort();
  };
  expect(paths('skills')).toEqual([...skills,'src/extra'].sort());
  expect(paths('skeleton')).toEqual(paths('skills'));
  expect(paths('used')).toEqual([...skills,'src/a','src/b','src/c','src/extra'].sort());
  expect(()=>saveCapture(store,capture,{...options,workspaceMode:'git'})).toThrow('-w used');
  for(const path of ['../outside','src/../unused','./.git/config','.',join(root,'outside')])
    expect(()=>saveCapture(store,capture,{...options,include:[path]})).toThrow();
});

test('Git restores only the local delta into a clean base clone without copying personal settings',async()=>{
  const {root,workspace,store,capture,options,put,git,repo,commit}=fixture();
  git('init','-q','-b','feature');
  put('tracked.txt','initial\n');
  for(const path of ['AGENTS.md','src/unchanged','src/explicit','protected','excluded'])put(path);
  git('add','.');
  const base=commit('base');
  const clone=join(root,'clone');
  git('clone','-q','--no-local',workspace,clone);
  git('update-ref','refs/remotes/origin/feature',base);
  git('config','remote.origin.fetch','+refs/heads/*:refs/remotes/origin/*');
  git('config','branch.feature.remote','origin');
  git('config','branch.feature.merge','refs/heads/feature');
  put('tracked.txt','one\n');commit('one');
  put('tracked.txt','two\n');const head=commit('two');
  put('tracked.txt','staged\n');git('add','tracked.txt');put('tracked.txt','working\n');
  put('extra.txt');put('omit.txt');put('.env');put('ignored');put('node_modules/ignored');
  put('protected','omitted-by-policy\n');put('excluded','omitted-by-option\n');
  put('.capsuleignore','ignored\nprotected\n');
  put('src/untracked','new data\n');
  const marker='personal-setting-fixture';
  for(const key of ['user.name','user.email','credential.helper','http.extraheader','user.signingkey','gpg.program'])git('config',key,marker);
  put('.git/hooks/pre-commit',marker);
  put('auth.json',marker);git('add','auth.json');
  const delta={...options,workspaceMode:'git' as const,include:['./src/explicit'],exclude:['omit.txt','excluded']};
  const saved=saveCapture(store,capture,delta);
  const image=store.image(saved.image);
  expect(image.gitState).toMatchObject({head,base,basis:'upstream',branch:'refs/heads/feature'});
  for(const change of [{head:'invalid'},{branch:'refs/remotes/other'},{basis:'self-contained'}]){
    const malformed=store.putJson({...image,gitState:{...image.gitState,...change}});
    expect(()=>store.publish('malformed',malformed)).toThrow('Invalid Git snapshot');
  }
  const paths=['.capsuleignore','extra.txt','src/explicit','src/untracked'];
  expect([...treePaths(store,image.workspace)].map(x=>x.path)).toEqual(paths);
  expect(planWorkspace({...delta,estimateCAS:true}).workspace.files.map(x=>x.path)).toEqual(paths);
  expect([...treePaths(store,image.git!)].map(x=>x.path)).toEqual(['local.bundle','staged.patch','unstaged.patch']);
  expect(image.gitState?.origins).toEqual([]);
  const payload=join(root,'payload');
  restoreTree(store,image.git!,payload);
  const header=readFileSync(join(payload,'local.bundle')).toString('latin1').split('\n\n',1)[0];
  expect(header).toContain('\n-'+base+' ');
  expect(header).toContain('\n'+head+' refs/heads/local');
  expect(()=>repo(clone)('cat-file','-e',head)).toThrow();
  for(const id of store.reachable(saved.image))expect(store.get(id).includes(marker)).toBe(false);
  const archive=join(root,'sample.capsule');
  await createBundle(store,'sample',archive);
  const target=new Store(join(root,'receiver'));
  await unbundle(target,archive,{ref:'copy'});
  expect(()=>load(target,'copy',join(root,'missing'))).toThrow(/Missing Git base.*[Cc]lone or fetch.*-w all/);
  expect(existsSync(join(root,'missing'))).toBe(false);
  expect(repo(clone)('rev-parse','HEAD')).toBe(base);
  let undo:(()=>void)|undefined;
  const restored=load(target,'copy',join(root,'restored'),'pi',{attach:clone,onAttachRollback:rollback=>{undo=rollback;}});
  expect(restored.workspace).toBe(clone);
  const check=repo(restored.workspace);
  expect(check('rev-parse','HEAD')).toBe(head);
  expect(check('branch','--show-current')).toBe('feature');
  expect(check('rev-list','--count',base+'..HEAD')).toBe('2');
  for(const diff of [[],['--cached']])expect(check('diff',...diff)).toBe(git('diff',...diff,'--','tracked.txt'));
  for(const path of ['protected','excluded','AGENTS.md','src/unchanged','src/explicit'])
    expect(readFileSync(join(clone,path),'utf8')).toBe('fixture\n');
  expect(readFileSync(join(clone,'src/untracked'),'utf8')).toBe('new data\n');
  expect(readFileSync(join(restored.workspace,'extra.txt'),'utf8')).toBe('fixture\n');
  for(const path of ['ignored','.env','auth.json','node_modules','omit.txt','.git/hooks/pre-commit'])expect(existsSync(join(restored.workspace,path))).toBe(false);
  expect(target.fsck().valid).toBe(true);
  expect(undo).toBeDefined();
  undo!();
  expect(check('rev-parse','HEAD')).toBe(base);
  expect(check('status','--porcelain')).toBe('');
  expect(readFileSync(join(clone,'tracked.txt'),'utf8')).toBe('initial\n');
  expect(existsSync(join(clone,'src/untracked'))).toBe(false);
  await expect(desktopRestore(store,'sample','pi',workspace,undefined,true)).rejects.toThrow('Dirty Git worktree');
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  expect(existsSync(process.env.PI_CODING_AGENT_DIR!)).toBe(false);
  expect(readFileSync(join(workspace,'tracked.txt'),'utf8')).toBe('working\n');
});

test('Git without a tracking branch requires HEAD and guards incompatible receivers',async()=>{
  const {root,workspace,store,capture,options,put,git,commit}=fixture();
  git('init','-q','-b','topic');put('tracked.txt');const head=commit('initial');
  const saved=saveCapture(store,capture,{...options,workspaceMode:'git'});
  const image=store.image(saved.image);
  expect(image.gitState).toMatchObject({basis:'head',head,base:head});
  expect([...treePaths(store,image.git!)].map(x=>x.path)).toEqual(['staged.patch','unstaged.patch']);
  expect([...treePaths(store,image.workspace)]).toEqual([]);
  expect(()=>load(store,'sample',join(root,'new'))).toThrow('Missing Git base');
  await expect(desktopRestore(store,'sample','pi',workspace,join(root,'offline'),false)).rejects.toThrow('Missing Git base');
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  git('switch','-qc','unrelated');
  await expect(desktopRestore(store,'sample','pi',workspace,undefined,true)).rejects.toThrow('Incompatible Git branch');
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  expect(existsSync(process.env.PI_CODING_AGENT_DIR!)).toBe(false);
});

test('Git records only sanitized network origins and rejects unsafe imported remotes',()=>{
  const {root,store,capture,options,put,git,commit}=fixture();
  git('init','-q','-b','topic');put('tracked.txt');commit('base');
  const privateValue='private-fixture';
  for(const url of [
    'https://'+privateValue+'@example.invalid/review.git?'+privateValue+'#fragment',
    privateValue+'@example.invalid:team/review.git',
    join(root,'local-copy'),'file://'+join(root,'other'),'ext::unsupported',
  ])git('config','--add','remote.origin.url',url);
  const image=store.image(saveCapture(store,capture,{...options,workspaceMode:'git'}).image);
  expect(image.gitState?.origins).toEqual(['https://example.invalid/review.git','ssh://example.invalid/team/review.git']);
  for(const url of ['file://'+join(root,'other'),'ext::unsupported','https://example.invalid/review.git?query']){
    const invalid=store.putJson({...image,gitState:{...image.gitState,origins:[url]}});
    expect(()=>store.publish('bad',invalid)).toThrow('Invalid Git origin');
  }
});

test('Git refuses to overwrite an ignored receiver file and leaves the index clean',()=>{
  const {root,workspace,store,capture,options,put,git,repo,commit}=fixture();
  git('init','-q','-b','topic');put('tracked.txt');const head=commit('base');
  const clone=join(root,'clone');
  git('clone','-q',workspace,clone);
  put('tracked.txt','staged\n');git('add','tracked.txt');put('extra','incoming\n');
  writeFileSync(join(clone,'.git/info/exclude'),'extra\n');
  writeFileSync(join(clone,'extra'),'local\n');
  saveCapture(store,capture,{...options,workspaceMode:'git'});
  expect(()=>load(store,'sample',join(root,'failed'),'pi',{attach:clone})).toThrow('overwrite');
  expect(readFileSync(join(clone,'extra'),'utf8')).toBe('local\n');
  expect(repo(clone)('status','--porcelain')).toBe('');
  expect(repo(clone)('rev-parse','HEAD')).toBe(head);
});
