import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {scanPackage} from '../scripts/check-package-public.mjs';

function fixture(content,operation){
  const root=mkdtempSync(join(tmpdir(),'capsule-public-package-'));
  try{
    mkdirSync(join(root,'package'));
    writeFileSync(join(root,'package','fixture.txt'),content);
    const archive=join(root,'fixture.tgz');
    execFileSync('tar',['-czf',archive,'-C',root,'package']);
    operation(scanPackage(archive));
  }finally{rmSync(root,{recursive:true,force:true});}
}
test('normal public code passes without treating hashes as credentials',()=>{
  fixture('Bearer authentication required; const version = "0.0.1"; // '+ 'a1b2c3d4'.repeat(8),report=>assert.deepEqual(report.findings,[]));
});
test('a synthetic personal directory is blocked in text and UTF-16 metadata',()=>{
  const personal='/'+['home','synthetic-person','project'].join('/');
  for(const bytes of [Buffer.from(personal),Buffer.from(personal,'utf16le')])
    fixture(bytes,report=>assert(report.findings.some(item=>item.rule==='personal-path')));
});
test('recognizable fake credentials are blocked without printing their contents',()=>{
  const credential=['sk','synthetic'+'1234567890'.repeat(3)].join('-');
  fixture(credential,report=>{
    assert(report.findings.some(item=>item.rule==='recognizable-credential'));
    assert(!JSON.stringify(report).includes(credential));
  });
});
