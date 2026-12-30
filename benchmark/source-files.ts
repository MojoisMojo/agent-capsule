import {readdirSync} from 'node:fs';
import {join} from 'node:path';

export const registrySources=[
  'src/registry.ts','src/registry-server.ts','src/registry-wire.ts','src/distribution.ts','src/harnesses/formats.ts',
  'src/store.ts','src/image.ts','src/tree.ts','src/workspace/file-stream.ts','src/storage/objects/chunks.ts','src/session-io.ts','src/cli.ts',
  'benchmark/probes/registry.ts','benchmark/probes/registry-case.ts','test/registry.test.ts',
];

export const gitPackSources=[
  'src/tree.ts','src/workspace/file-stream.ts','src/store.ts','src/storage/objects/chunks.ts',
  'benchmark/probes/git-pack.ts','benchmark/probes/git-pack-case.ts',
];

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
