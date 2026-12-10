import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {requiredTools} from '../scripts/check-ci-sandbox.ts';

test('CI preflight reports the actual SRT ripgrep failure instead of starting tests',()=>{
  const directory=mkdtempSync(join(tmpdir(),'capsule-ci-no-rg-'));
  const probe=()=>{
    // A fresh Bun process observes the restricted PATH in SRT's own Bun.which.
    const module=new URL('../scripts/check-ci-sandbox.ts',import.meta.url).href;
    const script='import {checkPrerequisites} from '+JSON.stringify(module)+'; console.log(JSON.stringify(checkPrerequisites()))';
    const result=spawnSync(process.execPath,['--no-env-file','-e',script],{env:{...process.env,PATH:directory},encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  try{
    for(const tool of requiredTools.filter(name=>name!=='rg')){
      const executable=Bun.which(tool);
      if(!executable)throw new Error('Regression fixture requires '+tool);
      symlinkSync(executable,join(directory,tool));
    }
    expect(probe().errors).toContain('ripgrep (rg) not found');
    const executable=Bun.which('rg');
    if(!executable)throw new Error('Regression fixture requires ripgrep');
    symlinkSync(executable,join(directory,'rg'));
    expect(probe().errors).toEqual([]);
  }finally{
    rmSync(directory,{recursive:true,force:true});
  }
});
