import {readdirSync} from 'node:fs';
import {join} from 'node:path';

// Current runs cover nested modules. Published reports keep the paths of their pinned revision.
export function productSources(root:string):string[]{
  const files:string[]=[];
  function visit(directory:string){
    for(const entry of readdirSync(join(root,directory),{withFileTypes:true})){
      const path=directory+'/'+entry.name;
      if(entry.isDirectory())visit(path);
      else if(entry.isFile() && entry.name.endsWith('.ts'))files.push(path);
    }
  }
  visit('src');
  return files.sort();
}
