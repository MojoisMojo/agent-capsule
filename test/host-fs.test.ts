import {expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertHostName,physicalBytes,publishDirectory} from '../src/platform/fs.ts';

test('directory publication preserves an existing empty destination and the staged files',()=>{
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'publish-'));
  const staged=join(root,'staged'),occupied=join(root,'occupied'),fresh=join(root,'fresh');
  try{
    mkdirSync(staged);
    writeFileSync(join(staged,'proof'),'complete');
    mkdirSync(occupied);
    expect(()=>publishDirectory(staged,occupied)).toThrow();
    expect(readdirSync(occupied)).toEqual([]);
    publishDirectory(staged,fresh);
    expect(readFileSync(join(fresh,'proof'),'utf8')).toBe('complete');
    expect(()=>publishDirectory(staged,join(root,'failed'))).toThrow();
    expect(readdirSync(root).sort()).toEqual(['fresh','occupied']);
  }finally{rmSync(root,{recursive:true,force:true});}
});


test('Windows names and file allocation use receiver filesystem rules',()=>{
  for(const name of ['con','Com1.log','name:stream','name.','name '])expect(()=>assertHostName(name,'win32')).toThrow();
  expect(()=>assertHostName('console.md','win32')).not.toThrow();
  expect(physicalBytes({size:42n})).toBe(42);
  expect(physicalBytes({blocks:0n,size:42n})).toBe(0);
});
