import { afterEach, expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runSandboxed } from '../benchmark/sandbox.ts';
import { createPolicyManifest, loadPolicy } from '../src/policy.ts';
import { rebuildFromRecovery } from '../src/rebuild.ts';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root,{recursive:true,force:true}); });

async function fixture() {
  const root = mkdtempSync(join(tmpdir(),'agent-go-rebuild-'));
  roots.push(root);
  const source = join(root,'source');
  mkdirSync(source);
  mkdirSync(join(source,'cache'));
  writeFileSync(join(source,'project.lock'),JSON.stringify({seed:37}));
  writeFileSync(join(source,'build.mjs'), `import {readFileSync,mkdirSync,openSync,writeSync,closeSync} from 'node:fs';\nconst {seed}=JSON.parse(readFileSync('project.lock','utf8'));\nmkdirSync('cache',{recursive:true});\nconst fd=openSync('cache/generated.bin','w');\nconst block=Buffer.alloc(65536,seed);\nfor(let i=0;i<512;i++)writeSync(fd,block);\ncloseSync(fd);\n`);
  const argv=[process.execPath,'--no-env-file','build.mjs'];
  const prepared = await runSandboxed({argv,cwd:source,write:[join(source,'cache')],timeoutMs:20_000});
  expect(prepared.exitCode).toBe(0);
  writeFileSync(join(source,'.agentgo-policy.json'),JSON.stringify({version:1,rules:[{pattern:'cache/',action:'rebuild',rebuild:{id:'cache',argv,locks:[{path:'project.lock'}],outputs:[{path:'cache/generated.bin'}]}}]}));
  const policy=loadPolicy(source);
  const manifest=createPolicyManifest(source,[policy.decide('cache','directory')],policy);
  const recovery=join(root,'target');
  const workspace=join(recovery,'workspace');
  mkdirSync(workspace,{recursive:true});
  for(const file of ['project.lock','build.mjs'])copyFileSync(join(source,file),join(workspace,file));
  writeFileSync(join(recovery,'policy-manifest.json'),JSON.stringify(manifest));
  const descriptor=join(recovery,'recovery.json');
  writeFileSync(descriptor,JSON.stringify({workspace,policyManifest:'policy-manifest.json',image:'fixture'}));
  return {root,workspace,recovery,descriptor,manifest};
}

test('explicit srt rebuild verifies a 32 MiB omitted cache from captured contracts', async () => {
  const f=await fixture();
  expect(existsSync(join(f.workspace,'cache/generated.bin'))).toBe(false);
  await expect(rebuildFromRecovery(f.descriptor,{sandbox:false})).rejects.toThrow('--sandbox');
  const result=await rebuildFromRecovery(f.descriptor,{sandbox:true,timeoutMs:20_000});
  expect(result.status).toBe('verified');
  expect(result.executions[0].verifiedOutputs[0].bytes).toBe(32*1024*1024);
  expect(existsSync(join(f.recovery,'rebuild-verification.json'))).toBe(true);
},30_000);

test('changed lock and incorrect rebuilding fail their declared contract', async () => {
  const f=await fixture();
  writeFileSync(join(f.workspace,'project.lock'),'changed-lock');
  await expect(rebuildFromRecovery(f.descriptor,{sandbox:true})).rejects.toThrow('fingerprint');
  expect(JSON.parse(readFileSync(join(f.recovery,'rebuild-verification.json'),'utf8')).status).toBe('failed');
  writeFileSync(join(f.workspace,'project.lock'),JSON.stringify({seed:37}));
  writeFileSync(join(f.workspace,'build.mjs'), `import {mkdirSync,writeFileSync} from 'node:fs';mkdirSync('cache',{recursive:true});writeFileSync('cache/generated.bin','incorrect');`);
  await expect(rebuildFromRecovery(f.descriptor,{sandbox:true})).rejects.toThrow('fingerprint');
},30_000);
