import {expect,test} from 'bun:test';
import {sandboxToolPath} from '../src/sandbox.ts';

test('native package and runtime tool paths precede the platform package manager',()=>{
  const explicit='/installed/project-tools',exe='/runtime/bin/node';
  expect(sandboxToolPath([explicit,explicit],'darwin','arm64',exe).split(':')).toEqual([
    explicit,'/runtime/bin','/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin',
  ]);
  for(const [platform,arch] of [['linux','arm64'],['linux','x64'],['darwin','x64']] as const){
    expect(sandboxToolPath([explicit],platform,arch,exe).split(':')).toEqual([
      explicit,'/runtime/bin','/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin',
    ]);
  }
  expect(sandboxToolPath([],'darwin','arm64','/opt/homebrew/bin/bun').split(':').filter(p=>p==='/opt/homebrew/bin')).toHaveLength(1);
});
