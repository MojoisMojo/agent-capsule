import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {cliContract,examples,htmlExamples,quickstart} from '../scripts/readme-commands.ts';

const project=resolve(import.meta.dir,'..'),cli=join(project,'src/cli.ts');
const pages=['README.md','README.zh-CN.md'].map(name=>readFileSync(join(project,name),'utf8'));
const hubHtml=readFileSync(join(project,'docs/product/index.html'),'utf8');

test('every README and Hub HTML command parses and each flag belongs to that subcommand',()=>{
  const verify=cliContract(cli);
  for(const page of pages){
    const commands=examples(page);
    expect(commands.length).toBeGreaterThan(5);
    for(const command of commands) verify(command);
  }
  const htmlCommands=htmlExamples(hubHtml);
  expect(htmlCommands.length).toBeGreaterThanOrEqual(5);
  for(const command of htmlCommands) verify(command);
  const trial=(argv:string[])=>verify({line:1,argv,fenced:true});
  expect(()=>trial(['commit','--ref','ready'])).toThrow('Unknown command');
  expect(()=>trial(['save','--attach','paper'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','--target'])).toThrow('CLI parser rejected');
  expect(examples('Inline `env LANG=C agent-go inspect checkpoint` and `bun link agent-go`.').map(example => example.argv))
    .toEqual([['inspect', 'checkpoint']]);
  expect(examples('```sh\nagent-go save \\\n --ref first && agent-go fork first --ref next | jq .image\n```\nInline `agent-go load`.').map(item=>item.argv))
    .toEqual([['save','--ref','first'],['fork','first','--ref','next'],['load']]);
},30_000);

test('both published quickstarts run through the installed CLI and retain the receiver manuscript',()=>{
  const temp=process.env.AGENT_GO_TEST_TMP;
  if(!temp)throw new Error('Use bun run test or the srt sandbox-test wrapper for the README execution test');
  const work=mkdtempSync(join(temp,'readme-docs-'));
  try{
    const global=join(work,'bun-global'), env={...process.env,HOME:join(work,'home'),CAPSULE_HOME:join(work,'home','.capsule'),BUN_INSTALL:global,PATH:join(global,'bin')+':'+process.env.PATH,TMPDIR:work};
    mkdirSync(env.HOME,{recursive:true});
    mkdirSync(join(global,'bin'),{recursive:true});
    const source=join(work,'checkout');mkdirSync(source);
    writeFileSync(join(source,'package.json'),readFileSync(join(project,'package.json')));
    for(const name of ['lib','src','examples'])cpSync(join(project,name),join(source,name),{recursive:true});
    symlinkSync(join(project,'node_modules'),join(source,'node_modules'),'dir');
    execFileSync(process.execPath,['link'],{cwd:source,env,stdio:'pipe'});
    expect(existsSync(join(global,'bin','capsule'))).toBe(true);
    expect(existsSync(join(global,'bin','cap'))).toBe(true);
    expect(existsSync(join(global,'bin','agent-go'))).toBe(true);
    expect(existsSync(join(global,'bin','agenti'))).toBe(true);
    for(const page of pages){
      const before=new Set(readdirSync(work));
      const shell=spawnSync('/bin/sh',['-eu','-c',quickstart(page)],{cwd:source,env,encoding:'utf8',timeout:50_000,maxBuffer:16*1024**2});
      if(shell.status!==0)throw new Error('Quickstart failed: '+(shell.error?.message??shell.stderr));
      const [dir,...others]=readdirSync(work).filter(f=>!before.has(f));
      expect(others).toEqual([]);expect(dir).toBeTruthy();
      const base=join(work,dir);
      expect(readFileSync(join(base,'restored/mentor-private.txt'),'utf8')).toContain('Private working notes');
      expect(existsSync(join(base,'pi/recovery.json'))).toBe(true);
      const recovered=JSON.parse(readFileSync(join(base,'pi/recovery.json'),'utf8'));
      expect(recovered.harness).toBe('pi');
      expect(readFileSync(join(base,'paper/draft.md'),'utf8')).toBe('# Field report\n\nThe original student manuscript.\n');
      expect(existsSync(join(base,'paper/AGENTS.md'))).toBe(true);
      expect(existsSync(join(base,'paper/mentor-private.txt'))).toBe(false);
      expect(readFileSync(join(base,'store/refs/experiment'),'utf8').trim()).not.toBe(readFileSync(join(base,'store/refs/checkpoint'),'utf8').trim());
    }
  }finally{rmSync(work,{force:true,recursive:true});}
},120_000);
