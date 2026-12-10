// Check the reviewed archive before a separately authorized npm publication.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {scanPackage} from './check-package-public.mjs';

const {values}=parseArgs({options:{directory:{type:'string'},tag:{type:'string'},revision:{type:'string'},'dist-tag':{type:'string'}}});
assert(values.directory&&values.tag&&values.revision,'Use --directory PATH --tag vVERSION --revision COMMIT [--dist-tag next|latest]');
assert.match(values.tag,/^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/,'Expected a version tag');
assert.match(values.revision,/^[0-9a-f]{40}$/,'Expected the tagged commit SHA');
const directory=resolve(values.directory);
const archives=readdirSync(directory).filter(name=>name.endsWith('.tgz'));
assert.equal(archives.length,1,'Release must contain exactly one npm archive');
const checked=new Set();
for(const line of readFileSync(join(directory,'SHA256SUMS'),'utf8').trim().split('\n')){
  const match=/^([0-9a-f]{64})  ([0-9A-Za-z][0-9A-Za-z._-]*)$/.exec(line);
  assert(match,'Invalid SHA256SUMS entry');
  const [,expected,name]=match;
  assert(!checked.has(name),'Duplicate checksum entry: '+name);
  assert.equal(createHash('sha256').update(readFileSync(join(directory,name))).digest('hex'),expected,'Checksum mismatch: '+name);
  checked.add(name);
}
assert(checked.has(archives[0]),'The npm archive is missing from SHA256SUMS');
const archive=join(directory,archives[0]);
const publicScan=scanPackage(archive);
assert.equal(publicScan.findings.length,0,'Package privacy check failed: '+JSON.stringify(publicScan));
const manifest=JSON.parse(execFileSync('tar',['-xOf',archive,'package/package.json'],{encoding:'utf8',maxBuffer:1024*1024}));
assert.equal(manifest.name,'agent-capsule');
assert.equal('v'+manifest.version,values.tag,'Archive version does not match the tag');
assert.equal(manifest.gitHead,values.revision,'Archive source commit does not match the tag');
if(values['dist-tag']){
  assert(['next','latest'].includes(values['dist-tag']),'Use the explicit next or latest channel');
  assert(values['dist-tag']!=='latest'||!manifest.version.includes('-'),'Prereleases must use next');
}
console.log(JSON.stringify({archive,version:manifest.version,revision:manifest.gitHead,sha256:createHash('sha256').update(readFileSync(archive)).digest('hex')}));
