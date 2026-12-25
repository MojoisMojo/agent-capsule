import {nativeAdmission} from '../../json-admission.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {captureLinearPi} from '../../pi-linear-spool.ts';
import {bucketSessions,entries} from '../session-files.ts';
import {piSessionDirectory} from './session-dir.ts';
import {canonicalDirectory,worktreeRoots} from '../../worktree-roots.ts';
import {inspectNativeLog} from '../native-discovery.ts';
import {captureWorkerSpool} from '../worker-spool.ts';
import {projectPi} from './project.ts';
import {encodeId} from '../layout.ts';
import type {HarnessAdapter} from '../types.ts';

export const piAdapter:HarnessAdapter<'pi'>={
  id:'pi', dialect:harnessDialects.pi, visibleMessages:desktopMessages,
  captureFiles:'single-log',
  ...nativeAdmission('pi'),
  *files(home,_includeSkipped,context){
    const standard=bucketSessions(join(home,'sessions'),'pi');
    if(!context){yield* standard;return;}
    const scanned=new Set<string>();
    for(const workspace of worktreeRoots(context.workspace)){
      const custom=piSessionDirectory(home,context.env,context.userHome,workspace);
      const directory=canonicalDirectory(custom);
      if(!directory || scanned.has(directory))continue;
      scanned.add(directory);
      for(const entry of entries(directory)){
        if(entry.isFile() && entry.name.endsWith('.jsonl'))yield join(directory,entry.name);
      }
    }
    for(const path of standard)if(!scanned.size || !scanned.has(canonicalDirectory(dirname(path))??''))yield path;
  },
  discover:(...args)=>inspectNativeLog('pi',...args),
  parse({session,directory,leafId,runtime}){
    if(!runtime && !leafId && !session.endsWith('.zstd')){
      const spool=captureLinearPi(session,directory);
      if(spool)return spool;
    }
    return captureWorkerSpool('pi',session,directory,leafId,runtime);
  },
  sourceId(first){if(!first.id)throw new Error('Image has no native session header');return String(first.id);},
  caller:null,
  receiver:{
    *replay({rows,sessionId,leafId,imageId}){
      let first=true,found=false;
      for(const row of rows()){
        if(first)row.id=sessionId;
        else if(row.id===leafId)found=true;
        first=false;
        yield row;
      }
      if(!leafId)return;
      if(!found)throw new Error('Image leaf does not exist in native history');
      yield {type:'custom',id:`agenti-leaf-${imageId.slice(0,24)}`,parentId:leafId,
        timestamp:'2000-01-01T00:00:00.000Z',customType:'agenti/selected-leaf',data:{leafId}};
    },
    newId:randomUUID,useId:id=>id,project:projectPi,
    sessionPath:({sessionId})=>join('state',encodeId(sessionId)+'.jsonl'),
    desktop:{kind:'file',path:({cwd,sessionId,timestamp})=>join('sessions','--'+cwd.replace(/^[/\\]/,'').replace(/[/\\:]/g,'-')+'--',timestamp.replace(/[:.]/g,'-')+'_'+sessionId+'.jsonl')},
  },
};
