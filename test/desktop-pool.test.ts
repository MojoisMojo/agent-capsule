import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
test('an initialized DSH Desktop workspace lists both sessions and resumes a Codex import with its native write tool',()=>{
  const runtime=process.env.AGENT_GO_DSH_RUNTIME,temp=process.env.AGENT_GO_TEST_TMP;
  if(!runtime||!temp)throw new Error('Run this gate under SRT with the pinned DSH runtime');
  const dir=realpathSync(mkdtempSync(join(temp,'desktop-pool-')));
  try{
    const result=spawnSync(process.execPath,['--tsconfig-override',join(runtime,'tsconfig.json'),join(import.meta.dir,'desktop-pool-runner.ts'),dir,runtime],{encoding:'utf8',timeout:60000});
    expect(result.status,result.stderr+' '+result.stdout).toBe(0);
    expect(result.stdout).toContain('"continuationRequests":2');
  }finally{rmSync(dir,{recursive:true,force:true});}
},65000);
