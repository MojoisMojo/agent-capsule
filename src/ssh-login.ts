import * as fs from 'node:fs';
import * as path from 'node:path';

export const remotePrefix='.local/share/agent-capsule/ssh';

// Keep Bun's global package and bin links inside the same user-owned SSH prefix.
export function bunInstall(prefix:string,spec:string){
  return {args:['add','--global','--exact','--no-save','--ignore-scripts',spec],
    env:{...process.env,BUN_INSTALL_GLOBAL_DIR:path.join(prefix,'lib'),BUN_INSTALL_BIN:path.join(prefix,'bin')}};
}

// A dedicated command directory avoids overwriting unrelated user binaries
// or adding node, npm, npx and corepack to the login PATH.
export function installLoginCommands(HOME:string){
  const {SHELL,ZDOTDIR}=process.env;
  const dir=path.join(HOME,remotePrefix,'commands');
  const stat=(file:string)=>fs.lstatSync(file,{throwIfNoEntry:false});
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(!stat(dir)?.isDirectory())throw Error('Expected a Capsule commands directory.');
  const header='#!/bin/sh\n'+'prefix="$HOME/'+remotePrefix+'"\n';
  const exec='exec "$prefix/bin/capsule" "$@"\n';
  const system=header+exec,privateNode=header+'export PATH="$prefix/runtime/bin:$PATH"\n'+exec;
  const bun=header+'for engine in "$prefix/bun/bun" "$HOME/.bun/bin/bun" bun; do\n'+
    '  command -v "$engine" >/dev/null 2>&1 && exec "$engine" "$prefix/bin/capsule" "$@"\n'+
    'done\nexit 127\n';
  const selected=process.versions.bun?bun:
    process.env.PATH?.split(':')[0]===path.join(HOME,remotePrefix,'runtime','bin')?privateNode:system;
  for(const name of ['cap','capsule']){
    const file=path.join(dir,name),existing=stat(file);
    if(existing){
      const text=existing.isFile()&&fs.readFileSync(file,'utf8');
      if(text===selected)continue;
      if(!text || ![system,privateNode,bun].includes(text))throw Error('Refusing to replace an existing command at '+file);
    }
    const {O_CREAT,O_EXCL,O_WRONLY,O_NOFOLLOW,O_TRUNC}=fs.constants;
    const fd=fs.openSync(file,O_WRONLY|O_NOFOLLOW|(existing?O_TRUNC:O_CREAT|O_EXCL),0o700);
    try{fs.writeFileSync(fd,selected);}finally{fs.closeSync(fd);}
  }
  const shell=path.basename(SHELL||'sh');
  let profile=path.join(HOME,'.profile');
  if(shell==='zsh')profile=path.join(ZDOTDIR||HOME,'.zprofile');
  if(shell==='bash'){
    for(const name of ['.bash_profile','.bash_login']){
      const file=path.join(HOME,name);
      if(stat(file)){profile=file;break;}
    }
  }
  const commands='$HOME/'+remotePrefix+'/commands';
  const line='case ":$PATH:" in *":'+commands+':"*) ;; *) export PATH="$PATH:'+commands+'" ;; esac';
  const info=stat(profile);
  if(info&&!info.isFile())throw Error('Expected a regular login profile at '+profile);
  if(!info||!fs.readFileSync(profile,'utf8').split('\n').includes(line)){
    const {O_APPEND,O_CREAT,O_WRONLY,O_NOFOLLOW}=fs.constants;
    const fd=fs.openSync(profile,O_APPEND|O_CREAT|O_WRONLY|O_NOFOLLOW,0o600);
    try{fs.writeFileSync(fd,'\n# Capsule SSH commands\n'+line+'\n');}finally{fs.closeSync(fd);}
  }
}
