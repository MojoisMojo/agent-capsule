// The recorder keeps unabridged JSON outside Git. Only selected fields are drawn.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,symlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';

export const sha=(bytes:string|Buffer)=>createHash('sha256').update(bytes).digest('hex');
export const json=(file:string)=>JSON.parse(readFileSync(file,'utf8'));
export const put=(file:string,value:unknown)=>writeFileSync(file,JSON.stringify(value,null,2)+'\n');
export function recorder(root:string,cli:string){
  const bin=join(root,'bin');
  mkdirSync(bin,{recursive:true});
  try{symlinkSync(resolve(cli),join(bin,'agent-go'));}catch(error:any){if(error.code!=='EEXIST')throw error;}
  return (label:string,command:string,env:Record<string,string>={})=>{
    const start=performance.now();
    const stdout=execFileSync('/bin/sh',['-eu','-c',command],{cwd:root,
      env:{...process.env,PATH:[bin,process.env.PATH].join(':'),...env},encoding:'utf8',maxBuffer:12*1024**2});
    const elapsedMs=Math.round(performance.now()-start);
    writeFileSync(join(root,label+'.stdout'),stdout);
    const receipt={command,elapsedMs,stdoutSha256:sha(stdout)};
    put(join(root,label+'.command.json'),receipt);
    return {...receipt,output:JSON.parse(stdout)};
  };
}
