import {dirname,join} from 'node:path';
import {bucketSessions,entries} from '../session-files.ts';
import {piSessionDirectory} from './session-dir.ts';
import {canonicalDirectory,worktreeRoots} from '../../worktree-roots.ts';
import type {SessionFiles} from '../types.ts';

export const piSessionFiles:SessionFiles=function*(home,_includeSkipped,context){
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
};
