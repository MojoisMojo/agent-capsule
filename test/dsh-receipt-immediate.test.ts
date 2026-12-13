import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {dshReceiptPath,importReceipt} from '../src/dsh-inbox.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'dsh-receipt-immediate-'));roots.push(home);
  const id='session-11111111-2222-4333-8444-555555555555',workspace=join(home,'project');
  const job=join(home,'capsule-imports','pending',id),profile=join(home,'profiles','desktop');
  mkdirSync(profile,{recursive:true});mkdirSync(workspace);mkdirSync(dirname(job),{recursive:true});
  writeFileSync(join(profile,'lock'),String(process.pid));
  return {home,id,workspace,job,receipt:dshReceiptPath(job)};
}
test('receipt wait:false returns queued before yielding to timers even for a live native profile',async()=>{
  const f=fixture();let settled=false;
  const receipt=importReceipt(f.job,f.id,f.workspace,{wait:false}).then(result=>{settled=true;return result;});
  await Promise.resolve();expect(settled).toBe(true);
  expect(await receipt).toMatchObject({status:'queued',sessionId:f.id,workspace:f.workspace,profile:'desktop'});
});
test('receipt wait:false still validates an already published receipt',async()=>{
  const f=fixture();mkdirSync(dirname(f.receipt),{recursive:true});
  writeFileSync(f.receipt,JSON.stringify({status:'registered',sessionId:f.id,workspace:f.workspace,profile:'desktop'}));
  expect((await importReceipt(f.job,f.id,f.workspace,{wait:false})).status).toBe('registered');
  writeFileSync(f.receipt,JSON.stringify({status:'registered',sessionId:f.id,workspace:join(f.home,'other'),profile:'desktop'}));
  await expect(importReceipt(f.job,f.id,f.workspace,{wait:false})).rejects.toThrow('does not match');
});
test('the default receipt policy continues to wait for a live native profile',async()=>{
  const f=fixture();let settled=false;
  const receipt=importReceipt(f.job,f.id,f.workspace).then(result=>{settled=true;return result;});
  await Promise.resolve();expect(settled).toBe(false);
  mkdirSync(dirname(f.receipt),{recursive:true});writeFileSync(f.receipt,JSON.stringify({status:'registered',sessionId:f.id,workspace:f.workspace}));
  expect((await receipt).status).toBe('registered');
});
