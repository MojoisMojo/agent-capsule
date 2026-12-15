import {harnessHome} from './harnesses/catalog.ts';
import {progress} from './progress.ts';
import {getReceiver} from './harnesses/registry.ts';
import {submitDshImport,importReceipt,dshReceiptPath,dshImportRoute,type DshReceipt,type DshProfile} from './dsh-inbox.ts';
import {constants,copyFileSync,cpSync,linkSync,lstatSync,mkdirSync,mkdtempSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {restoreDestination} from './cli-paths.ts';
import {load,type LoadOptions} from './image.ts';
import {inside} from './paths.ts';
import type {Store} from './store.ts';
import type {Harness} from './types.ts';
import {canonicalDirectory,worktreeRoots} from './worktree-roots.ts';
import {indexCodexSession} from './codex-index.ts';
import {registerRestoredHistory} from './restore-history.ts';
import {assertReceivingProject,captureReceivingProject,receivingProject} from './receiving-project.ts';

// Copy on the receiver filesystem, then link without replacing any existing file.
// A failed or interrupted copy never appears in the receiver's session listing.
interface PublishedTranscript {path:string;dev:number;ino:number}
function publishTranscript(source:string,destination:string,home:string):PublishedTranscript {
  mkdirSync(home,{recursive:true,mode:0o700});
  const tmp=mkdtempSync(join(home,'.capsule-import-'));
  try{
    const staged=join(tmp,'log');
    copyFileSync(source,staged,constants.COPYFILE_EXCL);
    mkdirSync(dirname(destination),{recursive:true,mode:0o700});
    if(!inside(realpathSync(home),realpathSync(dirname(destination))))throw new Error('Native transcript destination escapes receiver home');
    linkSync(staged,destination);
    const stat=lstatSync(destination);return {path:destination,dev:stat.dev,ino:stat.ino};
  }finally{rmSync(tmp,{recursive:true,force:true});}
}

export interface DshDirectRequest {
  profile?:DshProfile;
  workspace:string;
  session:string;
  sessionId:string;
  cross:boolean;
  submittedAt:number;
}
export type RegisterDsh = (request:DshDirectRequest)=>Promise<DshReceipt>;

export async function desktopRestore(store:Store,selector:string,harness:Harness|undefined,project:string,
  into:string|undefined,here:boolean,options:LoadOptions & {registerDsh?:RegisterDsh;dshProfile?:DshProfile;waitForDshReceipt?:boolean}={}) {
  const image=store.image(store.resolve(selector)),host=harness??image.harness;
  const receiver=getReceiver(host);
  const home=harnessHome(host);
  const sessionId=receiver.newId(),timestamp=new Date().toISOString();
  const attached=options.attach;
  const newProject=!!into&&!attached;
  if(newProject && lstatSync(resolve(into!),{throwIfNoEntry:false}))throw new Error('Destination already exists');
  if(!newProject&&!attached&&!here&&!worktreeRoots(project).has(canonicalDirectory(image.cwd)??''))
    throw new Error('The capsule belongs to another project. Use --here to bind this directory, or --into an unused directory.');
  const cwd=newProject?resolve(realpathSync(dirname(resolve(into!))),basename(resolve(into!))):realpathSync(attached??project);
  const proof=newProject?undefined:captureReceivingProject(cwd,store.root);
  const verifyDestination=()=>{
    if(proof)return assertReceivingProject(proof,store.root);
    const target=receivingProject(cwd,store.root);
    if(target.existing||target.project!==cwd)throw new Error('Destination changed during restore');
  };
  if(newProject)verifyDestination();
  const directory=options.attach && into ? resolve(into) : restoreDestination(selector);
  let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
  const restored=load(store,selector,directory,host,{...options,desktop:{cwd,home,sessionId,keepWorkspace:!newProject&&!attached,timestamp,verifyDestination},
    onAttachRollback:(rollback,release)=>{undo=rollback;commit=release;}});
  let submitted=false;
  const published:PublishedTranscript[]=[];
  progress('publish');
  let workspaceInode:ReturnType<typeof lstatSync>|undefined;
  try{
    verifyDestination();
    if(newProject){
      const staging=mkdtempSync(join(dirname(cwd),'.capsule-workspace-'));
      try{
        const workspace=join(staging,'project');
        const source=join(directory,'workspace');
        if(lstatSync(source).dev===lstatSync(staging).dev)renameSync(source,workspace);
        else cpSync(source,workspace,{recursive:true,verbatimSymlinks:true,preserveTimestamps:true,mode:constants.COPYFILE_FICLONE});
        verifyDestination();
        mkdirSync(cwd,{mode:0o700});workspaceInode=lstatSync(cwd);
        renameSync(workspace,cwd);workspaceInode=lstatSync(cwd);
        rmSync(source,{recursive:true,force:true});
      }finally{rmSync(staging,{recursive:true,force:true});}
    }
    if(receiver.desktop.kind==='plugin'){
      progress('register');
      // The plugin can register and immediately continue before the submitter
      // receives its acknowledgement. Bind its archive identity first.
      registerRestoredHistory(restored);
      const cross=!!restored.handoff;
      let registration:DshReceipt, registrationReceipt:string|undefined;
      if(options.registerDsh){
        registration=await options.registerDsh({profile:options.dshProfile,workspace:cwd,session:restored.session,sessionId,cross,submittedAt:Date.now()});
        if(registration.status!=='registered')throw new Error(registration.error??'DSH did not register the session');
        submitted=true;commit?.();
      }else{
        const {profile,notice}=dshImportRoute(home,options.dshProfile);
        const job=submitDshImport(home,sessionId,cwd,restored.session,cross,profile);
        submitted=true;commit?.();
        registration=await importReceipt(job,sessionId,cwd,{wait:options.waitForDshReceipt,destination:profile});
        if(notice)registration.notice=notice;
        registrationReceipt=dshReceiptPath(job);
      }
      const result={...restored,...(registration.session?{session:registration.session}:{}),
        ...(registration.provider?{sourceModel:restored.model,model:{provider:registration.provider,model:registration.model}}:{}),
        registration,...(registrationReceipt?{registrationReceipt}:{})};
      writeFileSync(join(directory,'recovery.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
      registerRestoredHistory(result);
      return result;
    }
    const destination=join(home,receiver.desktop.path({cwd,sessionId,timestamp}));
    if(host==='codex')for(const dependency of restored.codexDependencies??[])
      published.push(publishTranscript(dependency.source,join(home,dependency.relative),home));
    published.push(publishTranscript(restored.session,destination,home));
    restored.session=destination;
    if(host==='codex')progress('index');
    const result=host==='codex' ? {...restored,codexIndex:await indexCodexSession(home,sessionId,cwd,restored.codexTitle)} : restored;
    writeFileSync(join(directory,'recovery.json'),JSON.stringify(result,null,2)+'\n',{mode:0o600});
    registerRestoredHistory(result);
    commit?.();return result;
  }catch(error){
    if(submitted)throw error; // Desktop owns the import and its bound workspace.
    for(const item of published.reverse()){
      const current=lstatSync(item.path,{throwIfNoEntry:false});
      if(current?.dev===item.dev&&current.ino===item.ino)rmSync(item.path,{force:true});
    }
    const stat=workspaceInode&&lstatSync(cwd,{throwIfNoEntry:false});
    if(stat&&stat.ino===workspaceInode?.ino&&stat.dev===workspaceInode.dev)rmSync(cwd,{recursive:true});
    if(undo)undo();else rmSync(directory,{recursive:true,force:true});
    throw error;
  }
}
