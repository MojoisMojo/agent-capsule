import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {inside} from '../../src/paths.ts';
import {runSandboxed} from '../../src/sandbox.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{'work-dir':{type:'string'},output:{type:'string'}}});
if(!values['work-dir']) throw new Error('Expected --work-dir outside the repository');
const directory=join(resolve(values['work-dir']),`registry-${Date.now()}`);
if(inside(project,directory)) throw new Error('Use an external fixture directory');
mkdirSync(directory,{recursive:true});
const sources=['src/registry.ts','src/registry-server.ts','src/registry-wire.ts','src/distribution.ts','src/json-admission.ts',
  'src/store.ts','src/image.ts','src/tree.ts','src/file-stream.ts','src/cdc.ts','src/session-io.ts','src/cli.ts',
  'benchmark/probes/registry.ts','benchmark/probes/registry-case.ts','test/registry.test.ts'];
const hashes=()=>Object.fromEntries(sources.map(path=>[path,createHash('sha256').update(readFileSync(join(project,path))).digest('hex')]));
const sourceHashes=hashes();
const result=await runSandboxed({argv:[process.execPath,'--no-env-file',join(import.meta.dir,'registry-case.ts'),directory],
  cwd:directory,read:[project,directory],write:[directory],localNetwork:true,timeoutMs:180000});
assert.equal(result.exitCode,0,result.stderr);
assert(!result.timedOut);
const tests=await runSandboxed({argv:[process.execPath,'--no-env-file','test',join(project,'test/registry.test.ts')],
  cwd:directory,read:[project,directory],write:[directory],localNetwork:true,timeoutMs:120000});
assert.equal(tests.exitCode,0,tests.stderr);
assert(!tests.timedOut);
const testLog=tests.stdout+'\n'+tests.stderr;
const testSummary={passed:Number(testLog.match(/(\d+) pass\b/)?.[1]),failed:Number(testLog.match(/(\d+) fail\b/)?.[1]),
  expectCalls:Number(testLog.match(/(\d+) expect\(\) calls/)?.[1]),policySha256:tests.backend.policySha256};
assert(testSummary.passed>=5 && testSummary.failed===0 && testSummary.expectCalls>=21);
assert.deepEqual(hashes(),sourceHashes,'Source changed during Registry validation');
const report={version:1,profile:'distribution-http-v1',date:new Date().toISOString(),platform:process.platform,
  architecture:process.arch,runtime:'Bun '+Bun.version,sourceHashes,sourceDrift:false,llmCalls:0,
  testSummary,
  sandbox:{name:result.backend.name,version:result.backend.version,policySha256:result.backend.policySha256,network:'loopback'},
  ...JSON.parse(result.stdout)};
const output=resolve(values.output??join(directory,'report.json'));
mkdirSync(resolve(output,'..'),{recursive:true});
writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({output,initialBytes:report.efficiency.stages.firstPush.transfer.transferredBytes,
  deltaTotalBodyBytes:report.efficiency.deltaRequestBodyBytes,repeatPushBytes:report.efficiency.stages.repeatPush.transfer.transferredBytes,
  repeatPullBytes:report.efficiency.stages.repeatPull.transfer.transferredBytes}));
