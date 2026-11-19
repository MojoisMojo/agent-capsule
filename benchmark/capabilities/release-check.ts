import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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
  // The matrix and its rendered view reference this manifest and are verified separately.
  const derived = new Set(['benchmark/capabilities/matrix.json', 'benchmark/capabilities/v1-release.json', 'docs/MIGRATION-MATRIX.md']);
  const roots = ['README.md', 'README.zh-CN.md', 'LICENSE', 'package.json', 'tsconfig.json', 'bun.lock',
    'src', 'scripts', 'test', 'integrations', 'lib', 'docs', 'benchmark', 'examples'];
  const names = execFileSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots])
    .toString().split('\0').filter(name => name && !derived.has(name));
  return fileDigests(root, [...new Set(names)].sort());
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


// Preserve the archive actually used for the prospective Live cohort. The
// launch build ships new READMEs and a fixture; its executable bytes must
// still match the measured archive, including both bundled native entries.
export function validateMentorRuntime(mentor: {releaseSha256: string}, release: {releaseFiles: Record<string,string>}, root: string) {
  const revision='3b697b3f8877e86fcbe3cd1b1e2a2336c88a11c1';
  const archived=(name: string)=>JSON.parse(execFileSync('git',['-C',root,'show',revision+':'+name],{encoding:'utf8'}));
  const measured=archived('benchmark/capabilities/v1-release.json');
  assert.equal(mentor.releaseSha256, measured.tarballSha256, 'Wrong archive for mentor observations');
  const oldPackage=archived('package.json');
  const currentPackage=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  assert.deepEqual(currentPackage, {...oldPackage, files:oldPackage.files.toSpliced(oldPackage.files.indexOf('src')+1,0,'examples/quickstart')},
    'The launch package changed runtime configuration');
  const documentation=new Set(['README.md','README.zh-CN.md','package.json','examples/quickstart/setup.ts']);
  const runtime=(members: Record<string,string>)=>Object.fromEntries(Object.entries(members).filter(([name])=>!documentation.has(name)));
  assert.deepEqual(runtime(release.releaseFiles),runtime(measured.releaseFiles),'Mentor cohort runtime drift');
}
