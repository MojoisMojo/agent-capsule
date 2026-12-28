// Run from a contributor checkout with its dependencies installed.
// One local directory link keeps every host on the same prebuilt lib/ bytes.
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,readlinkSync,realpathSync,renameSync,rmSync,symlinkSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import manifest from '../package.json' with {type:'json'};
import {capsuleHome} from '../src/capsule-paths.ts';
import {hostLocation} from '../src/host-locations.ts';

const root=realpathSync(resolve(import.meta.dir,'..'));
const name='agent-capsule';
const entries=['cli.js','pi.js','dsh.js','native-io.js','host-setup.js','update-check.js'];
function command(program:string,args:string[]){
  return execFileSync(program,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
}
function verify(path:string,target:string){
  if(realpathSync(path)!==realpathSync(target))throw new Error('Expected '+path+' to resolve to '+target);
}
async function install(){
  const {dshDesktopRunning,setupCapsule}=await import('../src/host-setup.ts');
  const revision=command('git',['rev-parse','HEAD']);
  // lib/ is generated and no longer tracked. A fresh checkout therefore has to
  // build before linking; an existing build is reused as-is for fast iteration.
  const artifacts=[...entries,'history-reader.js','recall-worker.js','ssh-bootstrap.cjs','capture-worker.js','projection-pi.js','projection-dsh.js'];
  if(artifacts.some(file=>!existsSync(join(root,'lib',file)))){
    console.log('Build artifacts missing; running bun run build first.');
    execFileSync(process.execPath,['scripts/build.ts'],{cwd:root,stdio:'inherit'});
  }
  const digests=Object.fromEntries(entries.map(file=>[file,createHash('sha256').update(readFileSync(join(root,'lib',file))).digest('hex')]));
  const prefix=command('npm',['prefix','-g']);
  const global=join(prefix,'lib','node_modules',name);
  const binaries=Object.keys(manifest.bin);
  const previous=existsSync(join(global,'package.json')) ? JSON.parse(readFileSync(join(global,'package.json'),'utf8')) : undefined;
  if(lstatSync(global,{throwIfNoEntry:false}) && previous?.name!==name)throw new Error('Unrecognized global package at '+global);
  const binDir=join(prefix,'bin');
  mkdirSync(binDir,{recursive:true});
  for(const name of binaries){
    const path=join(binDir,name),stat=lstatSync(path,{throwIfNoEntry:false});
    if(!stat)continue;
    const expected=resolve(global,previous?.bin?.[name] ?? 'lib/cli.js');
    if(!stat.isSymbolicLink() || (resolve(binDir,readlinkSync(path))!==expected && realpathSync(path)!==join(root,'lib/cli.js')))
      throw new Error('Another command already owns '+path);
  }
  // Keep the previous installed package recoverable, including any npm-owned
  // private dependency tree. A symlink replacement never touches its target.
  const modules=dirname(global);
  mkdirSync(modules,{recursive:true});
  const original=lstatSync(global,{throwIfNoEntry:false});
  const previousTarget=original?.isSymbolicLink()?readlinkSync(global):undefined;
  const staged=join(modules,'.capsule-link-'+randomUUID());
  const changes:string[]=[];
  let backup:string|undefined,switched=false;
  try{
    if(!original || realpathSync(global)!==root){
      symlinkSync(root,staged,'dir');
      if(original?.isDirectory()){
        const saved=join(dirname(modules),'.capsule-previous-'+randomUUID());
        renameSync(global,saved);
        backup=saved;
      }
      renameSync(staged,global);switched=true;
    }
    verify(global,root);
    for(const binary of binaries){
      const path=join(binDir,binary);
      if(!lstatSync(path,{throwIfNoEntry:false})){
        symlinkSync(join(global,'lib/cli.js'),path);
        changes.push(path);
      }
      verify(path,join(root,'lib/cli.js'));
    }
  }catch(error){
    for(const path of changes)rmSync(path);
    if(switched && previousTarget!==undefined){
      symlinkSync(previousTarget,staged,'dir');renameSync(staged,global);
    }else if(switched)rmSync(global);
    if(backup)renameSync(backup,global);
    throw error;
  }finally{rmSync(staged,{force:true});}
  if(backup)console.log('Previous global package directory '+backup);
  const hosts=setupCapsule({dshDesktop:true,pi:true,skills:true,antigravity:hostLocation('antigravity').detected,developmentCheckout:true});
  const {version}=JSON.parse(command(hosts.command,['--version','--json']));
  if(version!==manifest.version)throw new Error('Installed skill launcher expected Capsule '+manifest.version+', got '+version+'. Run bun run build and retry.');
  console.log('Capsule checkout '+revision+'\nGlobal CLI '+join(prefix,'bin','cap')+'\nSkill launcher '+hosts.command);
  console.log('Codex and Claude skills ready.');
  if(hosts.antigravity.status!=='skipped')console.log('Antigravity /cap skill '+hosts.antigravity.status+'. Open a new chat, or run /skills reload in the CLI.');
  const dsh=hostLocation('dsh').state;
  const running=dshDesktopRunning(dsh);
  if(hosts.dshDesktop.status==='locked')console.error('DSH Desktop locked. '+hosts.dshDesktop.reason+' Rerun bun run dev:install.');
  else if(hosts.dshDesktop.disabled)console.log(hosts.dshDesktop.reason);
  else{
    verify(join(dsh,'profiles/desktop/node_modules',name,'lib/dsh.js'),join(root,'lib/dsh.js'));
    console.log('DSH Desktop plugin '+hosts.dshDesktop.status+'. '+(hosts.dshDesktop.reason??''));
    console.log(running?'DSH Desktop is running. Press Cmd+Q and reopen it to load this build.':'DSH Desktop is stopped. Open it to load this build.');
  }
  if(hosts.pi.status==='locked')console.error('Pi settings locked. Close the concurrent install and rerun bun run dev:install.');
  else if(hosts.pi.disabled)console.log(hosts.pi.reason);
  else{
    const settings=JSON.parse(readFileSync(join(hostLocation('pi').state,'settings.json'),'utf8'));
    if(!settings.packages?.some((item:string|{source:string})=>(typeof item==='string'?item:item.source)===root))
      throw new Error('Pi did not register this checkout');
    console.log('Pi extension '+hosts.pi.status+'. Run /reload in an open Pi session.');
  }
  console.log('Local bundle SHA-256 '+JSON.stringify(digests));
  if(hosts.dshDesktop.status==='locked' || hosts.pi.status==='locked')process.exitCode=2;
}
if(import.meta.main){
  try{
    // The last installed checkout may predate a dependency added by git pull.
    // Resolve that before switching any launchers, including on a fresh clone.
    const ready=Object.entries(manifest.dependencies).every(([dependency,version])=>{
      const path=join(root,'node_modules',dependency,'package.json');
      return existsSync(path) && JSON.parse(readFileSync(path,'utf8')).version===version;
    });
    if(!ready)execFileSync(process.execPath,['install','--frozen-lockfile','--ignore-scripts'],{cwd:root,stdio:'inherit'});
    const {DatabaseSync}=await import('../src/sqlite.ts');
    const home=capsuleHome();
    mkdirSync(home,{recursive:true,mode:0o700});
    const guard=new DatabaseSync(join(home,'dev-install.sqlite'));
    try{guard.exec('BEGIN EXCLUSIVE');await install();}finally{guard.close();}
  }catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
}
