import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../../capsule-paths.ts';
import type {LoadOptions} from '../../image.ts';
import {json,read,writeAtomic} from '../../integration-files.ts';
import {inside} from '../../paths.ts';
import {assertReceivingProject,captureReceivingProject,physicalPath,receivingProject,type ReceivingProjectProof} from '../../workspace/receiving-project.ts';
import {assertStamp,stamp,type SourceStamp} from '../../session-io.ts';
import {DatabaseSync} from '../../sqlite.ts';
import type {Store} from '../../store.ts';
import {getHarnessAdapter} from '../registry.ts';
import {harnessHome,type Harness} from '../catalog.ts';
import {claimT3} from './claim.ts';
import {t3Delivery,t3Provider,type T3Receipt} from './target.ts';

interface Published {
  image:string;directory:string;workspace:string;session:string;sessionId:string;harness:Harness;
  t3code?:T3Receipt;
}
interface Entry<R> {
  version:1;
  key:string;
  conversion:string;
  project:ReceivingProjectProof;
  transcript:SourceStamp;
  recovery:R;
}

function digest(value:unknown){
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// The publication and the RPC have different commit points. Keep the native
// receipt even if T3 is offline, and journal uncertainty before sending import.
export async function receiveT3<R extends Published>(store:Store,id:string,destination:string,
  options:LoadOptions & {liveHandoff?:boolean},publish:()=>Promise<R>):Promise<R & {reused?:boolean}>{
  const image=store.image(id);
  const provider=t3Provider(image.harness,options.t3Provider);
  const home=physicalPath(harnessHome(provider));
  const workspace=receivingProject(destination,store.root).project;
  const identity=options.liveHandoff?['live',image.harness,image.cwd,image.native,image.view,image.artifacts,image.leafId]:id;
  const key=digest([identity,provider,home,physicalPath(harnessHome('t3code')),workspace]);
  const conversion=digest([options.rewriteBuiltins!==false,options.availableTargetTools?.slice().sort(),
    options.attach?options.onConflict??'fail':'skip-workspace']);
  const root=join(capsuleHome(),'t3code-receipts');
  mkdirSync(root,{recursive:true,mode:0o700});
  const file=join(root,key+'.json');
  // A private Capsule lock (released by the OS on crash), never a T3 database.
  const lock=new DatabaseSync(join(root,key+'.sqlite'));
  try{
    try{lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');}
    catch{throw new Error('This T3 Code delivery is already running. Retry when it finishes.');}
    const previous=read(file);
    let entry:Entry<R>;
    if(previous!==undefined){
      entry=JSON.parse(previous);
      if(entry?.version!==1||entry.key!==key||!entry.recovery)
        throw new Error('Interrupted T3 Code publication. Review the native session before retrying.');
      if(entry.conversion!==conversion)
        throw new Error('T3 Code already received this history with different conversion or workspace options.');
    }else{
      writeAtomic(file,json({version:1,key,phase:'publishing'}));
      let recovery:R;
      try{recovery=await publish();}
      catch(error){rmSync(file,{force:true});throw error;}
      entry={version:1,key,conversion,recovery,project:captureReceivingProject(workspace,store.root),transcript:stamp(recovery.session)};
      writeAtomic(file,json(entry));
    }
    const r=entry.recovery;
    const verify=()=>{
      assertReceivingProject(entry.project,store.root);
      if(entry.project.project!==workspace||r.workspace!==workspace||r.harness!==provider||r.t3code?.provider!==provider||
        (!options.liveHandoff&&r.image!==id)||!inside(home,physicalPath(r.session))||
        !lstatSync(r.session,{throwIfNoEntry:false})?.isFile()||getHarnessAdapter(provider).caller!.fileId(r.session)!==r.sessionId)
        throw new Error('T3 Code delivery no longer matches the project or native session.');
      try{assertStamp(r.session,entry.transcript);}
      catch{throw new Error('The T3 Code native session has changed. Review it before importing.');}
    };
    verify();
    const receipt=join(r.directory,'recovery.json');
    const persist=(state:T3Receipt)=>{
      if(read(receipt)!==json(r))throw new Error('T3 Code recovery changed. Review it before retrying.');
      r.t3code=state;
      writeAtomic(file,json(entry));
      writeAtomic(receipt,json(r));
    };
    if(r.t3code?.status==='manual'){
      const result=await claimT3(t3Delivery(provider,true).t3code!,{
        workspace,projectId:options.t3ImportProject,mtime:Number(BigInt(entry.transcript.mtimeNs)/1000000n),
        beforeImport:state=>{verify();persist(state);},
      });
      persist(result);
    }else if(options.t3ImportProject&&r.t3code?.projectId!==options.t3ImportProject){
      throw new Error('A T3 Code import was already attempted for another project.');
    }
    return {...r,...(previous!==undefined?{reused:true}:{})};
  }finally{lock.close();}
}
