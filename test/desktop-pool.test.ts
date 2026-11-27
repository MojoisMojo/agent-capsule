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
    const report=JSON.parse(result.stdout.trim().split('\n').at(-1)!);
    console.info('Live queue to CLI receipt:',report.liveRegistrationMs,'ms');
    expect(report.liveRegistrationMs).toBeLessThan(1000);
    expect(result.stdout).toContain('"continuationRequests":2');
  }finally{rmSync(dir,{recursive:true,force:true});}
},65000);

test('queue polling survives a replaced watched directory and disposing stops further imports',async()=>{
  const {mkdirSync,renameSync,writeFileSync,existsSync}=await import('node:fs');
  const {watchDshImports,submitDshImport,dshReceiptPath}=await import('../src/dsh-inbox.ts');
  const temp=process.env.AGENT_GO_TEST_TMP;
  if(!temp)throw new Error('Run this gate under SRT');
  const home=mkdtempSync(join(temp,'hot-queue-')),queue=join(home,'capsule-imports','pending');
  const file=join(home,'fixture.jsonl');writeFileSync(file,'{}\n');
  const seen:string[]=[];
  const dispose=watchDshImports(home,async (_job,id)=>{
    seen.push(id);return {status:'registered',sessionId:id,workspace:home};
  },()=>{});
  try{
    renameSync(queue,queue+'-old');mkdirSync(queue);
    await Bun.sleep(40);
    const id='session-11111111-2222-4333-8444-555555555555';
    const start=performance.now(),job=submitDshImport(home,id,home,file,true);
    while(!existsSync(dshReceiptPath(job)) && performance.now()-start<1000)await Bun.sleep(10);
    expect(existsSync(dshReceiptPath(job))).toBe(true);
    expect(performance.now()-start).toBeLessThan(1000);
    dispose();
    const next=submitDshImport(home,'session-11111111-2222-4333-8444-666666666666',home,file,true);
    await Bun.sleep(300);
    expect(seen).toEqual([id]);expect(existsSync(dshReceiptPath(next))).toBe(false);
  }finally{dispose();rmSync(home,{recursive:true,force:true});}
});
