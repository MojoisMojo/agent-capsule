import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {devNull,tmpdir} from 'node:os';
import {loadPolicy} from './policy.ts';
import {restoreTree,snapshotTree,workspaceGit} from './tree.ts';
import type {Store} from './store.ts';
import type {Image} from './types.ts';

type GitState=NonNullable<Image['gitState']>;

// Never inherit a caller's index, object directory or configuration when
// assembling a new repository. Only the source repository is queried in place.
function repository(cwd:string,overrides:NodeJS.ProcessEnv={}){
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH,LANG:'C',GIT_CONFIG_NOSYSTEM:'1',
    GIT_CONFIG_GLOBAL:devNull,GIT_OPTIONAL_LOCKS:'0',
    GIT_NO_REPLACE_OBJECTS:'1',GIT_TERMINAL_PROMPT:'0',...overrides};
  return (...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-c','core.hooksPath=',
    '-c','gc.auto=0','-c','core.quotePath=true',...args],
    {cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:64*1024*1024}).trimEnd();
}
function optional(git:ReturnType<typeof repository>,...args:string[]){
  try{return git(...args);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')throw error;}
}
function branchRef(git:ReturnType<typeof repository>){
  return optional(git,'symbolic-ref','-q','HEAD');
}

export function captureGitState(store:Store,cwd:string,report:Image['redactions'],exclude:string[]=[]){
  const layout=workspaceGit(cwd);
  if(!layout || layout.root!==realpathSync(cwd))throw new Error('Git mode needs a repository root. Use -w used or -w full.');
  if(loadPolicy(cwd).decide('.git','directory','git-metadata-separate').explicit)
    throw new Error('Git metadata is excluded by project policy. Use -w used.');
  const git=repository(cwd);
  const head=optional(git,'rev-parse','--verify','HEAD');
  const branch=branchRef(git);
  const format=git('rev-parse','--show-object-format');
  if(format!=='sha1'&&format!=='sha256')throw new Error('Unsupported Git object format');
  if(git('ls-files','--unmerged'))throw new Error('Resolve merge conflicts before saving Git state, or use -w used.');
  const upstream=optional(git,'rev-parse','--verify','@{upstream}');
  const remote=upstream??optional(git,'rev-parse','--verify','refs/remotes/origin/HEAD');
  const base=head && remote?optional(git,'merge-base',head,remote):undefined;
  const state:GitState={head,branch,base,format,basis:base?(upstream?'upstream':'remote-default'):'self-contained'};
  const temp=mkdtempSync(join(tmpdir(),'capsule-git-'));
  try{
    const data=join(temp,'data'),scratch=join(temp,'scratch');
    mkdirSync(data);mkdirSync(scratch);
    if(head){
      // Generate stable, synthetic refs in a private object reader. Source
      // refs, config, reflogs, hooks and unreachable objects never travel.
      const reader=repository(scratch,{GIT_ALTERNATE_OBJECT_DIRECTORIES:join(layout.common,'objects')});
      reader('init','-q','--bare','--template=','--object-format='+format);
      const bundle=(name:string,id:string,prerequisite?:string)=>{
        const ref='refs/heads/'+name;
        reader('update-ref',ref,id);
        reader('bundle','create',join(data,name+'.bundle'),ref,...(prerequisite?['^'+prerequisite]:[]));
      };
      if(base)bundle('base',base);
      if(head!==base)bundle('local',head,base);
    }
    // Keep the patches independent. The filtered file tree is authoritative
    // for worktree bytes, including line endings, permissions and redactions.
    const omit=[...new Set([...exclude,...report.excluded])].filter(p=>p!=='.git');
    const paths=omit.map(p=>':(exclude,literal)'+p);
    const diff=['diff','--no-ext-diff','--no-textconv','--no-renames','--binary','--full-index','--no-color'];
    for(const staged of [true,false]){
      const path=join(data,staged?'staged.patch':'unstaged.patch');
      git(...diff,...(staged?['--cached']:[]),'--output='+path,'--',...paths);
    }
    if(head!==optional(git,'rev-parse','--verify','HEAD') || branch!==branchRef(git))
      throw new Error('Git HEAD changed during capture');
    return {state,tree:snapshotTree(store,data,report,'git')};
  }finally{rmSync(temp,{recursive:true,force:true});}
}

export function assertGitDestination(cwd:string,state:GitState){
  if(!existsSync(join(cwd,'.git')))return;
  const git=repository(cwd);
  if(git('status','--porcelain','--untracked-files=normal'))
    throw new Error('Dirty Git worktree. Commit or stash changes, or use -d <new-dir>.');
  if(branchRef(git)!==state.branch || optional(git,'rev-parse','--verify','HEAD')!==state.head)
    throw new Error('Incompatible Git branch or commit. Use -d <new-dir> or a matching worktree.');
}

export function restoreGitState(store:Store,tree:string,state:GitState,workspace:string){
  const {head,branch,format,base}=state;
  const hash=format==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/;
  if(!['sha1','sha256'].includes(format) || head!==undefined && !hash.test(head) ||
      base!==undefined && (!head || !hash.test(base)) || !head&&!branch ||
      branch!==undefined && !branch.startsWith('refs/heads/'))throw new Error('Invalid Git snapshot');
  const data=join(workspace,'..','git-state');
  restoreTree(store,tree,data);
  const file=(name:string)=>{
    const path=join(data,name);
    if(!lstatSync(path).isFile())throw new Error('Invalid Git payload');
    return path;
  };
  const git=repository(workspace);
  if(lstatSync(join(workspace,'.git'),{throwIfNoEntry:false}))throw new Error('Unexpected Git metadata in workspace');
  git('init','-q','--template=','--object-format='+format);
  if(branch){
    git('check-ref-format',branch);
    git('symbolic-ref','HEAD',branch);
  }
  if(head){
    if(base)git('bundle','unbundle',file('base.bundle'));
    if(head!==base)git('bundle','unbundle',file('local.bundle'));
    git('cat-file','-e',head+'^{commit}');
    git('update-ref','--no-deref',branch??'HEAD',head);
    git('read-tree',head);
  }else git('read-tree','--empty');
  const staged=file('staged.patch');
  if(lstatSync(staged).size)git('apply','--cached','--whitespace=nowarn',staged);
  rmSync(data,{recursive:true});
}
