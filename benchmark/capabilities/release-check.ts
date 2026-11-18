import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';

export function fileDigests(root:string,paths:string[],excluded=new Set<string>()):Record<string,string> {
  const files:Record<string,string>={};
  function visit(local:string) {
    if(excluded.has(local))return;
    const path=join(root,local),stat=lstatSync(path);
    if(stat.isDirectory()){for(const name of readdirSync(path).sort())visit(local+'/'+name);return;}
    assert(stat.isFile(),'Unexpected manifest entry '+local);
    files[local]=createHash('sha256').update(readFileSync(path)).digest('hex');
  }
  for(const path of paths)visit(path);
  return files;
}

export function releaseInputs(root:string) {
  // The matrix and its rendered view reference this manifest. check.ts verifies both separately.
  return fileDigests(root,['README.md','README.zh-CN.md','LICENSE','package.json','tsconfig.json','bun.lock','src','scripts','test','integrations','lib','docs','benchmark'],
    new Set(['benchmark/capabilities/matrix.json','benchmark/capabilities/v1-release.json','docs/MIGRATION-MATRIX.md']));
}

export function validateRelease(report:any,distribution:any,root:string) {
  const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  assert.equal(pkg.version,'1.0.0');assert.equal(report.packageVersion,pkg.version);
  assert.equal(report.byteIdenticalRebuild,true);assert.equal(report.sourceDrift,false);
  assert.equal(report.tarballSha256,distribution.releaseSha256,'Archive differs from independently installed cross-OS package');
  assert.deepEqual(report.releaseFiles,fileDigests(root,['package.json',...pkg.files]));
  assert.deepEqual(report.stages.map((s:any)=>[s.operation,s.backend,s.exitCode]),[['build','srt',0],['pack','srt',0]]);
  for(const s of report.stages)assert(/^[a-f0-9]{64}$/.test(s.policySha256));
  const sources=releaseInputs(root);assert.deepEqual(Object.keys(report.sourceHashes).sort(),Object.keys(sources).sort());
  for(const [file,hash] of Object.entries(sources))assert.equal(report.sourceHashes[file],hash,'Release manifest drift '+file);
}
