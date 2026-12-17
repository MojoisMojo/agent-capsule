import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {Store,load,saveCapture,type Capture} from '../src/index.ts';
import {treePaths} from '../src/inspect.ts';
import {createBundle,unbundle} from '../src/bundle.ts';
import {desktopRestore} from '../src/desktop-restore.ts';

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

test('Git restores two local commits, both diffs and filtered untracked files offline, without local settings',async()=>{
  const {root,workspace,store,capture,options,put,git,repo,commit}=fixture();
  git('init','-q','-b','feature');
  put('tracked.txt','initial\n');
  const base=commit('base');
  git('update-ref','refs/remotes/origin/feature',base);
  git('config','remote.origin.fetch','+refs/heads/*:refs/remotes/origin/*');
  git('config','branch.feature.remote','origin');
  git('config','branch.feature.merge','refs/heads/feature');
  put('tracked.txt','one\n');commit('one');
  put('tracked.txt','two\n');const head=commit('two');
  put('tracked.txt','staged\n');git('add','tracked.txt');put('tracked.txt','working\n');
  put('extra.txt');put('omit.txt');put('.env');put('ignored');put('.capsuleignore','ignored\n');put('node_modules/ignored');
  const marker='personal-setting-fixture';
  for(const key of ['user.name','user.email','credential.helper','http.extraheader','user.signingkey','gpg.program'])git('config',key,marker);
  put('.git/hooks/pre-commit',marker);
  const saved=saveCapture(store,capture,{...options,workspaceMode:'git',exclude:['omit.txt']});
  const image=store.image(saved.image);
  expect(image.gitState).toMatchObject({head,base,basis:'upstream',branch:'refs/heads/feature'});
  for(const change of [{head:'invalid'},{branch:'refs/remotes/other'},{basis:'self-contained'}]){
    const malformed=store.putJson({...image,gitState:{...image.gitState,...change}});
    expect(()=>store.publish('malformed',malformed)).toThrow('Invalid Git snapshot');
  }
  expect([...treePaths(store,image.git!)].map(x=>x.path)).toEqual(['base.bundle','local.bundle','staged.patch','unstaged.patch']);
  for(const id of store.reachable(saved.image))expect(store.get(id).includes(marker)).toBe(false);
  const archive=join(root,'sample.capsule');
  await createBundle(store,'sample',archive);
  const target=new Store(join(root,'receiver'));
  await unbundle(target,archive,{ref:'copy'});
  const restored=load(target,'copy',join(root,'restored'));
  const check=repo(restored.workspace);
  expect(check('rev-parse','HEAD')).toBe(head);
  expect(check('branch','--show-current')).toBe('feature');
  expect(check('rev-list','--count',base+'..HEAD')).toBe('2');
  for(const diff of [[],['--cached']])expect(check('diff',...diff)).toBe(git('diff',...diff));
  expect(readFileSync(join(restored.workspace,'extra.txt'),'utf8')).toBe('fixture\n');
  for(const path of ['ignored','.env','node_modules','omit.txt','.git/hooks/pre-commit'])expect(existsSync(join(restored.workspace,path))).toBe(false);
  expect(target.fsck().valid).toBe(true);
  await expect(desktopRestore(store,'sample','pi',workspace,undefined,true)).rejects.toThrow('Dirty Git worktree');
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  expect(existsSync(process.env.PI_CODING_AGENT_DIR!)).toBe(false);
  expect(readFileSync(join(workspace,'tracked.txt'),'utf8')).toBe('working\n');
});

test('Git with no tracking branch carries reachable HEAD and guards incompatible receivers',async()=>{
  const {root,workspace,store,capture,options,put,git,repo,commit}=fixture();
  git('init','-q','-b','topic');put('tracked.txt');const head=commit('initial');
  const saved=saveCapture(store,capture,{...options,workspaceMode:'git'});
  expect(store.image(saved.image).gitState?.basis).toBe('self-contained');
  expect(repo(load(store,'sample',join(root,'new')).workspace)('rev-parse','HEAD')).toBe(head);
  git('switch','-qc','unrelated');
  await expect(desktopRestore(store,'sample','pi',workspace,undefined,true)).rejects.toThrow('Incompatible Git branch');
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  expect(existsSync(process.env.PI_CODING_AGENT_DIR!)).toBe(false);
});
