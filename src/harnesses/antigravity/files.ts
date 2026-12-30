import {existsSync,lstatSync,opendirSync,realpathSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {conversationIdPattern} from './index-db.ts';

export const mirror=['.system_generated','logs','transcript_full.jsonl'] as const;

export function* antigravitySessionFiles(home:string,_includeSkipped:boolean):Generator<string>{
  const brain=join(home,'brain');
  if(!existsSync(brain)||!lstatSync(brain).isDirectory())return;
  const dir=opendirSync(brain);
  try{
    for(let entry=dir.readSync();entry;entry=dir.readSync()){
      if(!entry.isDirectory()||!conversationIdPattern.test(entry.name))continue;
      const path=join(brain,entry.name,...mirror);
      if(existsSync(path))yield path;
      else if(_includeSkipped){
        const compact=join(dirname(path),'transcript.jsonl');
        if(existsSync(compact)&&realpathSync(compact)===join(realpathSync(home),'brain',entry.name,...mirror.slice(0,-1),'transcript.jsonl'))yield compact;
        else{
          // A chunk is a discovery witness, never a complete capture source.
          for(const name of ['transcript_full','transcript']){
            const chunks=join(dirname(path),'chunks',name);
            if(!lstatSync(chunks,{throwIfNoEntry:false})?.isDirectory() || realpathSync(chunks)!==join(realpathSync(home),'brain',entry.name,...mirror.slice(0,-1),'chunks',name))continue;
            let first:string|undefined;
            const entries=opendirSync(chunks);
            try{
              for(let chunk=entries.readSync();chunk;chunk=entries.readSync()){
                if(chunk.isFile()&&/^(0|[1-9]\d*)\.jsonl$/.test(chunk.name)&&
                  (first===undefined||Number(chunk.name.slice(0,-6))<Number(first.slice(0,-6))))first=chunk.name;
              }
            }finally{entries.closeSync();}
            if(first){yield join(chunks,first);break;}
          }
        }
      }
    }
  }finally{dir.closeSync();}
}
