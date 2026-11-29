import {submitDshImport,importReceipt,dshReceiptPath,type DshReceipt} from './dsh-inbox.ts';
import {randomUUID} from 'node:crypto';
import {constants,copyFileSync,cpSync,linkSync,lstatSync,mkdirSync,mkdtempSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {restoreDestination} from './cli-paths.ts';
import {claudeProjectDirectory} from './claude-transcript.ts';
import {codexSessionPath} from './codex-rollout.ts';
import {load,type LoadOptions} from './image.ts';
import {inside} from './paths.ts';
import type {Store} from './store.ts';
import type {Harness} from './types.ts';
import {canonicalDirectory,worktreeRoots} from './worktree-roots.ts';

function receiverHome(host:Harness):string {
  const paths={
    codex:[process.env.CODEX_HOME,'.codex'],claude:[process.env.CLAUDE_CONFIG_DIR,'.claude'],
    pi:[process.env.PI_CODING_AGENT_DIR,'.pi/agent'],dsh:[process.env.DSH_HOME,'.dsh'],
  };
  const [configured,defaultPath]=paths[host];
  return resolve(configured || join(homedir(),defaultPath!));
}

// Copy on the receiver filesystem, then link without replacing any existing file.
// A failed or interrupted copy never appears in the receiver's session listing.
function publishTranscript(source:string,destination:string,home:string) {
  mkdirSync(home,{recursive:true,mode:0o700});
  const tmp=mkdtempSync(join(home,'.capsule-import-'));
  try{
    const staged=join(tmp,'log');
    copyFileSync(source,staged,constants.COPYFILE_EXCL);
    mkdirSync(dirname(destination),{recursive:true,mode:0o700});
    linkSync(staged,destination);
  }finally{rmSync(tmp,{recursive:true,force:true});}
}

export interface DshDirectRequest {
  workspace:string;
  session:string;
  sessionId:string;
  cross:boolean;
  submittedAt:number;
}
export type RegisterDsh = (request:DshDirectRequest)=>Promise<DshReceipt>;

export async function desktopRestore(store:Store,selector:string,harness:Harness|undefined,project:string,
  into:string|undefined,here:boolean,options:LoadOptions & {registerDsh?:RegisterDsh}={}) {
  const image=store.image(store.resolve(selector)),host=harness??image.harness;
  const directory=options.attach && into ? resolve(into) : restoreDestination(selector),home=receiverHome(host);
  const sessionId=(host==='dsh'?'session-':'')+randomUUID(),timestamp=new Date().toISOString();
  const attached=options.attach;
  const newProject=!!into&&!attached;
  if(newProject && lstatSync(resolve(into!),{throwIfNoEntry:false}))throw new Error('Destination already exists');
  if(!newProject&&!attached&&!here&&!worktreeRoots(project).has(canonicalDirectory(image.cwd)??''))
    throw new Error('The capsule belongs to another project. Use --here to bind this directory, or --into an unused directory.');
  const cwd=newProject?resolve(realpathSync(dirname(resolve(into!))),basename(resolve(into!))):realpathSync(attached??project);
  if(inside(home,cwd)||inside(cwd,home)||inside(store.root,cwd)||inside(cwd,store.root))
    throw new Error('Choose a project separate from the session home and capsule store');
  let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
  const restored=load(store,selector,directory,host,{...options,desktop:{cwd,home,sessionId,keepWorkspace:!newProject&&!attached,timestamp},
    onAttachRollback:(rollback,release)=>{undo=rollback;commit=release;}});
  let submitted=false;
  let published:string|undefined,workspaceInode:ReturnType<typeof lstatSync>|undefined;
  try{
    if(newProject){
      const staging=mkdtempSync(join(dirname(cwd),'.capsule-workspace-'));
      try{
        const workspace=join(staging,'project');
        const source=join(directory,'workspace');
        if(lstatSync(source).dev===lstatSync(staging).dev)renameSync(source,workspace);
        else cpSync(source,workspace,{recursive:true,verbatimSymlinks:true,preserveTimestamps:true,mode:constants.COPYFILE_FICLONE});
        mkdirSync(cwd,{mode:0o700});workspaceInode=lstatSync(cwd);
        renameSync(workspace,cwd);workspaceInode=lstatSync(cwd);
        rmSync(source,{recursive:true,force:true});
      }finally{rmSync(staging,{recursive:true,force:true});}
    }
    const root=join(home,'sessions');
    if(host==='dsh'){
      const cross=!!restored.handoff;
      let registration:DshReceipt, registrationReceipt:string|undefined;
      if(options.registerDsh){
        registration=await options.registerDsh({workspace:cwd,session:restored.session,sessionId,cross,submittedAt:Date.now()});
        if(registration.status!=='registered')throw new Error(registration.error??'DSH did not register the session');
        submitted=true;commit?.();
      }else{
        const job=submitDshImport(home,sessionId,cwd,restored.session,cross);
        submitted=true;commit?.();
        registration=await importReceipt(job,sessionId,cwd);
        registrationReceipt=dshReceiptPath(job);
      }
      const result={...restored,...(registration.session?{session:registration.session}:{}),
        ...(registration.provider?{sourceModel:restored.model,model:{provider:registration.provider,model:registration.model}}:{}),
        registration,...(registrationReceipt?{registrationReceipt}:{})};
      writeFileSync(join(directory,'recovery.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
      return result;
    }
    const destination=host==='codex'?join(home,codexSessionPath(sessionId,timestamp).slice('state/codex/'.length)):
      host==='claude'?join(home,'projects',claudeProjectDirectory(cwd),sessionId+'.jsonl'):
      join(root,'--'+cwd.replace(/^[/\\]/,'').replace(/[/\\:]/g,'-')+'--',timestamp.replace(/[:.]/g,'-')+'_'+sessionId+'.jsonl');
    publishTranscript(restored.session,destination,home);published=destination;
    restored.session=destination;
    writeFileSync(join(directory,'recovery.json'),JSON.stringify(restored,null,2)+'\n',{mode:0o600});
    commit?.();return restored;
  }catch(error){
    if(submitted)throw error; // Desktop owns the import and its bound workspace.
    if(published)rmSync(published,{force:true});
    const stat=workspaceInode&&lstatSync(cwd,{throwIfNoEntry:false});
    if(stat&&stat.ino===workspaceInode?.ino&&stat.dev===workspaceInode.dev)rmSync(cwd,{recursive:true});
    if(undo)undo();else rmSync(directory,{recursive:true,force:true});
    throw error;
  }
}
