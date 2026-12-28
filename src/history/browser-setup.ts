import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {shellWord} from '../cli-paths.ts';
import {packageRoot} from '../integration-files.ts';
import {cmdLauncher} from './windows.ts';

const name='com.agentcapsule.history';
const registry='HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+name;

// Optional legacy Native Messaging connection for standalone toolbar imports.
export function connectBrowser(id:string){
  const windows=process.platform==='win32';
  const home=capsuleHome();
  const folder=windows?join(home,'chrome'):
    process.platform==='darwin'?join(homedir(),'Library','Application Support','Google','Chrome','NativeMessagingHosts'):
    resolve(process.env.XDG_CONFIG_HOME||join(homedir(),'.config'),'google-chrome','NativeMessagingHosts');
  const file=join(folder,name+'.json');
  const launcher=join(folder,name+(windows?'.cmd':'.sh'));
  const entry=join(packageRoot,'lib','browser-host.js');
  if(id!=='disconnect'&&!/^[a-p]{32}$/.test(id))throw new Error('Expected a Chrome extension ID or disconnect.');
  const stat=lstatSync(file,{throwIfNoEntry:false});
  if(stat && (!stat.isFile()||stat.nlink!==1||JSON.parse(readFileSync(file,'utf8')).path!==launcher))
    throw new Error('Unrecognized Chrome host manifest. Leave it unchanged.');
  if(id==='disconnect'){
    if(stat){
      if(windows){
        const value=execFileSync('reg.exe',['query',registry,'/ve'],{encoding:'utf8'});
        if(!value.trimEnd().endsWith(file))throw new Error('The browser connection belongs to another installation.');
        execFileSync('reg.exe',['delete',registry,'/ve','/f']);
      }
      unlinkSync(file);
      if(existsSync(launcher))unlinkSync(launcher);
    }
    return {connected:false};
  }
  if(!existsSync(entry))throw new Error('Rebuild or reinstall Capsule before connecting Chrome.');
  const executable=lstatSync(launcher,{throwIfNoEntry:false});
  if(executable && (!stat||!executable.isFile()||executable.nlink!==1))throw new Error('Unexpected Chrome launcher.');
  mkdirSync(folder,{recursive:true,mode:0o700});
  const script=windows?cmdLauncher(launcher,process.execPath,entry,!!process.versions.electron).launcher
    .replace(' %*\r\n',()=> ' '+id+' "%~dp0.." "%~1"\r\n'):
    '#!/bin/sh\nexec '+(process.versions.electron?'env ELECTRON_RUN_AS_NODE=1 ':'')+
      [process.execPath,entry,id,home].map(shellWord).join(' ')+' "$1"\n';
  const manifest={name,description:'Import selected browser history into Capsule',path:launcher,type:'stdio',
    allowed_origins:['chrome-extension://'+id+'/']};
  writeFileSync(launcher,script,{mode:0o700});
  writeFileSync(file,JSON.stringify(manifest,null,2)+'\n',{mode:0o600});
  if(windows)execFileSync('reg.exe',['add',registry,'/ve','/t','REG_SZ','/d',file,'/f']);
  return {connected:true};
}
