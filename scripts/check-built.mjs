// Compare a clean rebuild with the shipped entries without rewriting the checkout.
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,mkdirSync,readdirSync,readFileSync,rmSync,symlinkSync,existsSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {values}=parseArgs({options:{root:{type:'string'}}});
const root=values.root?resolve(values.root):fileURLToPath(new URL('..',import.meta.url));
const temporary=mkdtempSync(join(tmpdir(),'capsule-build-check-'));
try{
  for(const path of ['src','integrations','scripts','locale','package.json','tsconfig.json'])
    cpSync(join(root,path),join(temporary,path),{recursive:true,verbatimSymlinks:true});
  mkdirSync(join(temporary,'lib'));
  symlinkSync(join(root,'node_modules'),join(temporary,'node_modules'),'dir');
  const result=spawnSync(process.env.CAPSULE_BUN_BIN||'bun',['scripts/build.ts'],{
    cwd:temporary,env:process.env,stdio:'inherit',timeout:180000,
  });
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error('Full build failed; check the pinned Pi/DSH runtime paths.');
  // The checked-in Darwin metadata helper is built separately from C. This
  // gate covers every generated JS/declaration entry, including obsolete ones.
  const entries=directory=>readdirSync(directory).filter(name=>/\.(?:js|d\.ts)$/.test(name));
  const generated=entries(join(temporary,'lib'));
  const stale=[...new Set([...generated,...entries(join(root,'lib'))])].filter(name=>{
    const shipped=join(root,'lib',name),rebuilt=join(temporary,'lib',name);
    return !existsSync(shipped)||!existsSync(rebuilt)||
      !readFileSync(shipped).equals(readFileSync(rebuilt))||
      (statSync(shipped).mode&0o111)!==(statSync(rebuilt).mode&0o111);
  });
  if(stale.length){
    console.error('Generated files differ from source:\n'+stale.map(name=>'  lib/'+name).join('\n'));
    console.error('Run bun run build with the pinned runtime paths and commit the generated files.');
    process.exitCode=1;
  }else console.log('All generated CLI, capture and plugin entries match the full build.');
}finally{rmSync(temporary,{recursive:true,force:true});}
