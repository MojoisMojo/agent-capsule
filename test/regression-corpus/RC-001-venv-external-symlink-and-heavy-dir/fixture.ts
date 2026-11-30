import {closeSync,mkdirSync,openSync,symlinkSync,writeFileSync,writeSync} from 'node:fs';
import {join} from 'node:path';

export function createHeavyProject(external:string) {
  const envDir=join(external,'fc-deltabox-probe/.venv'),bin=join(envDir,'bin');
  mkdirSync(bin,{recursive:true});
  symlinkSync('/usr/bin/true',join(bin,'python'));
  for(let i=0;i<2048;i++)writeFileSync(join(envDir,'module-'+i),'module');
  const block=Buffer.alloc(1024*1024,0x61),payload=openSync(join(external,'checkpoint.bin'),'wx');
  try{for(let i=0;i<256;i++)writeSync(payload,block);}finally{closeSync(payload);}
}
