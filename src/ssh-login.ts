export const remotePrefix='.local/share/agent-capsule/ssh';

// Run once with the selected Node. Keep npm's bin links intact for upgrades.
// A dedicated command directory avoids overwriting unrelated user binaries
// or adding node, npm, npx and corepack to the login PATH.
export const installLoginCommands=String.raw`
const fs=require('node:fs'),path=require('node:path');
const {HOME,SHELL,ZDOTDIR}=process.env;
const dir=path.join(HOME,'${remotePrefix}/commands');
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
fs.mkdirSync(dir,{recursive:true,mode:0o700});
if(!stat(dir).isDirectory())throw Error('Expected a Capsule commands directory.');
const launcher=usePrivate=>'#!/bin/sh\n'+
  'prefix="$HOME/${remotePrefix}"\n'+
  (usePrivate?'export PATH="$prefix/runtime/bin:$PATH"\n':'')+
  'exec "$prefix/bin/capsule" "$@"\n';
const selected=process.env.PATH.split(':')[0]===path.join(HOME,'${remotePrefix}/runtime/bin');
for(const name of ['cap','capsule']){
  const file=path.join(dir,name),existing=stat(file);
  if(existing){
    const text=existing.isFile()&&fs.readFileSync(file,'utf8');
    if(text===launcher(selected))continue;
    if(text!==launcher(!selected))throw Error('Refusing to replace an existing command at '+file);
  }
  const {O_CREAT,O_EXCL,O_WRONLY,O_NOFOLLOW,O_TRUNC}=fs.constants;
  fs.writeFileSync(file,launcher(selected),{
    flag:O_WRONLY|O_NOFOLLOW|(existing?O_TRUNC:O_CREAT|O_EXCL),mode:0o700
  });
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
const commands='$HOME/${remotePrefix}/commands';
const line='case ":$PATH:" in *":'+commands+':"*) ;; *) export PATH="$PATH:'+commands+'" ;; esac';
const info=stat(profile);
if(info&&!info.isFile())throw Error('Expected a regular login profile at '+profile);
if(!info||!fs.readFileSync(profile,'utf8').split('\n').includes(line)){
  const {O_APPEND,O_CREAT,O_WRONLY,O_NOFOLLOW}=fs.constants;
  fs.appendFileSync(profile,'\n# Capsule SSH commands\n'+line+'\n',{
    flag:O_APPEND|O_CREAT|O_WRONLY|O_NOFOLLOW,mode:0o600
  });
}
`;
