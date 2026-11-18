import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export const seed:Record<string,string>={'old.txt':'first\nvalue\nsecond\nvalue\nending\n','delete.txt':'obsolete\n','blocked':'regular file\n'};
const envelope=(lines:string[])=>['*** Begin Patch',...lines,'*** End Patch'].join('\n');
export const cases={
  composite:"<<'EOF'\n"+envelope(['*** Add File: nested/greeting.txt','+hello','*** Update File: old.txt','*** Move to: nested/new.txt',
    '@@ second','-value','+replacement','@@','-ending','+done','*** End of File','*** Delete File: delete.txt'])+'\nEOF',
  partial:envelope(['*** Add File: committed.txt','+completed first','*** Add File: blocked/child.txt','+cannot write through a file']),
  preflight:envelope(['*** Add File: never-created.txt','+excluded by preflight','*** Update File: old.txt','@@','-missing-context','+changed']),
};
export type Fixture=keyof typeof cases;
export type Native='codex'|'pi'|'dsh';
export type Call={name:string;args:Record<string,any>};

export function expected(scenario:Fixture):Record<string,string>{
  if(scenario==='composite')return {blocked:seed.blocked,'nested/greeting.txt':'hello\n','nested/new.txt':'first\nvalue\nsecond\nreplacement\ndone\n'};
  if(scenario==='partial')return {...seed,'committed.txt':'completed first\n'};
  return seed;
}
export const digest=(value:string|Uint8Array)=>createHash('sha256').update(value).digest('hex');
export const hashes=(files:Record<string,string>)=>Object.fromEntries(Object.entries(files).map(([name,s])=>[name,digest(s)]));
export function seedWorkspace(dir:string){
  mkdirSync(dir,{recursive:true});
  for(const [path,text] of Object.entries(seed))writeFileSync(join(dir,path),text);
}
export function workspaceBytes(root:string,prefix=''):Record<string,string>{
  const result:Record<string,string>={};
  for(const entry of readdirSync(join(root,prefix),{withFileTypes:true})){
    const name=join(prefix,entry.name);
    if(entry.isDirectory())Object.assign(result,workspaceBytes(root,name));
    else result[name]=digest(readFileSync(join(root,name)));
  }
  return result;
}
