import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';

test('the DSH plugin type-checks against the pinned host, including desktop registration',async()=>{
  const runtime=process.env.AGENT_GO_DSH_RUNTIME;
  if(!runtime)throw new Error('Run this gate under SRT with the pinned DSH runtime');
  const ts=await import('typescript');
  const root=join(import.meta.dir,'..');
  const host=ts.readConfigFile(join(runtime,'tsconfig.base.json'),ts.sys.readFile);
  const local=ts.readConfigFile(join(root,'tsconfig.json'),ts.sys.readFile);
  const {options,errors}=ts.convertCompilerOptionsFromJson(local.config.compilerOptions,root);
  // Mirror the host aliases and the projector source embedded by scripts/build.ts.
  const paths={...host.config.compilerOptions.paths,'@deepseek-ai/dsh-llm-pi-ai/src/*':['./packages/llm/llm-pi-ai/src/*']};
  const files=['index.ts','desktop.ts'].map(name=>join(root,'integrations/dsh',name));
  const program=ts.createProgram(files,{...options,baseUrl:runtime,paths,typeRoots:[join(root,'node_modules/@types')]});
  const diagnostics=[...errors,...files.flatMap(file=>ts.getPreEmitDiagnostics(program,program.getSourceFile(file)))];
  expect(diagnostics.length,ts.formatDiagnostics(diagnostics,ts.createCompilerHost(options))).toBe(0);
},30000);

test('RC-001/004/006 an initialized DSH Desktop workspace lists both sessions and resumes a Codex import with its native write tool',()=>{
  const runtime=process.env.AGENT_GO_DSH_RUNTIME,temp=process.env.AGENT_GO_TEST_TMP;
  if(!runtime||!temp)throw new Error('Run this gate under SRT with the pinned DSH runtime');
  const dir=realpathSync(mkdtempSync(join(temp,'desktop-pool-')));
  try{
    const result=spawnSync(process.execPath,['--tsconfig-override',join(runtime,'tsconfig.json'),join(import.meta.dir,'desktop-pool-runner.ts'),dir,runtime],{encoding:'utf8',timeout:60000});
    expect(result.status,result.stderr+' '+result.stdout).toBe(0);
    const report=JSON.parse(result.stdout.trim().split('\n').at(-1)!);
    console.info('Live queue to CLI receipt:',report.liveRegistrationMs,'ms');
    console.info('DSH sidebar grab on 256 MiB project:',{coldPathMs:report.coldPathMs,indexMs:report.grabMs,warmPathMs:report.pathGrabMs,ejectMs:report.ejectMs});
    expect(report.grabMs).toBeLessThan(150);
    expect(report.ejectMs).toBeLessThan(150);
    expect(report.liveRegistrationMs).toBeLessThan(1000);
    expect(report.continuationRequests).toBe(6);
    expect(report.deepSeekMessages).toBe(true);
    expect(report.codexSkillScenarios).toBe(4);
    expect(report.antigravityCallerRegistered).toBe(true);
    console.info('Installed Skill shell to running DSH registration (ms):',report.activeCallers);
    expect(report.activeCallers.codexToolMs).toBeGreaterThan(0);
    expect(report.activeCallers.claudeToolMs).toBeGreaterThan(0);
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

test('closed Desktop queues without waiting and failed imports replace their previous diagnostics',async()=>{
  const {mkdirSync,writeFileSync,existsSync}=await import('node:fs');
  const {watchDshImports,submitDshImport,dshReceiptPath,importReceipt}=await import('../src/dsh-inbox.ts');
  const temp=process.env.AGENT_GO_TEST_TMP;
  if(!temp)throw new Error('Run this gate under SRT');
  const home=mkdtempSync(join(temp,'closed-queue-')),id='session-11111111-2222-4333-8444-555555555555';
  let dispose:undefined|(()=>void);
  try{
    const input=join(home,'input');writeFileSync(input,'{}');
    const job=submitDshImport(home,id,home,input,true);
    const start=performance.now();
    expect((await importReceipt(job,id,home)).status).toBe('queued');
    expect(performance.now()-start).toBeLessThan(300);
    const failed=join(home,'capsule-imports','failed',id);
    mkdirSync(failed,{recursive:true});writeFileSync(join(failed,'old'),'old');
    const errors:string[]=[];
    dispose=watchDshImports(home,async()=>{throw new Error('Invalid request');},message=>errors.push(message));
    for(let i=0;i<80&&!existsSync(dshReceiptPath(job));i++)await Bun.sleep(10);
    expect((await importReceipt(job,id,home)).status).toBe('failed');
    expect(existsSync(job)).toBe(false);expect(existsSync(join(failed,'old'))).toBe(false);
    expect(existsSync(join(failed,'request.json'))).toBe(true);expect(errors).toEqual([]);
  }finally{dispose?.();rmSync(home,{recursive:true,force:true});}
});

test('a live Desktop PID permits receipts beyond the old 1.5 second window',async()=>{
  const {mkdirSync,writeFileSync}=await import('node:fs');
  const {dshReceiptPath,importReceipt}=await import('../src/dsh-inbox.ts');
  const temp=process.env.AGENT_GO_TEST_TMP;
  if(!temp)throw new Error('Run this gate under SRT');
  const home=mkdtempSync(join(temp,'busy-desktop-')),id='session-11111111-2222-4333-8444-555555555555';
  const job=join(home,'capsule-imports','pending',id),receipt=dshReceiptPath(job);
  const profile=join(home,'profiles','desktop');
  mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'lock'),String(process.pid));
  mkdirSync(join(home,'capsule-imports','receipts'),{recursive:true});
  const timer=setTimeout(()=>writeFileSync(receipt,JSON.stringify({status:'registered',sessionId:id,workspace:home})),1700);
  try{expect((await importReceipt(job,id,home)).status).toBe('registered');}
  finally{clearTimeout(timer);rmSync(home,{recursive:true,force:true});}
});
