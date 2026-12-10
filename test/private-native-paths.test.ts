import {expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {privateArtifactPath,repositoryCheckouts} from '../benchmark/probes/private-native-paths.ts';

test('private native probe excludes every checkout and symlinked future descendants',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-private-paths-'));
  const primary=join(root,'primary'),secondary=join(root,'secondary'),privateRoot=join(root,'private');
  mkdirSync(primary);mkdirSync(privateRoot);
  const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',primary,...args],{stdio:'pipe'});
  try{
    git('init','--quiet');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--quiet','--allow-empty','-m','Synthetic fixture');
    git('worktree','add','--quiet','--detach',secondary);
    const roots=repositoryCheckouts(secondary);
    expect(roots).toHaveLength(2);
    for(const checkout of [primary,secondary]){
      expect(()=>privateArtifactPath(checkout,roots)).toThrow('outside every repository checkout');
      expect(()=>privateArtifactPath(join(checkout,'future','report.json'),roots)).toThrow('outside every repository checkout');
      writeFileSync(join(checkout,'existing.json'),'{}');
      expect(()=>privateArtifactPath(join(checkout,'existing.json'),roots)).toThrow('outside every repository checkout');
    }
    symlinkSync(primary,join(privateRoot,'alias'),'dir');
    expect(()=>privateArtifactPath(join(privateRoot,'alias','future','report.json'),roots)).toThrow('outside every repository checkout');
    expect(privateArtifactPath(join(privateRoot,'safe','report.json'),roots)).toBe(join(privateRoot,'safe','report.json'));
    // Authorized source projects may independently be Git repositories.
    const sourceProject=join(root,'source-project');mkdirSync(sourceProject);
    execFileSync('git',['-C',sourceProject,'init','--quiet'],{stdio:'pipe'});
    expect(privateArtifactPath(join(sourceProject,'session.jsonl'),roots)).toBe(join(sourceProject,'session.jsonl'));
  }finally{rmSync(root,{recursive:true,force:true});}
});
