import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,cpSync,existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {cliContract,examples,quickstart} from '../scripts/readme-commands.ts';

const project=resolve(import.meta.dir,'..'),cli=join(project,'src/cli.ts');
const pages=['README.md','README.zh-CN.md'].map(name=>readFileSync(join(project,name),'utf8'));
const walkthrough='examples/quickstart/README.md';
const offline=readFileSync(join(project,walkthrough),'utf8');


test('installation guides lead DSH chats to the built-in manager before the separate CLI steps',()=>{
  for(const page of [...pages,readFileSync(join(project,'INSTALL.md'),'utf8')]){
    const cli=page.indexOf('npm install -g agent-capsule');
    expect(cli).toBeGreaterThan(0);
    const inApp=page.slice(0,cli);
    const prompt=inApp.split('\n').find(line=>line.startsWith('> ')&&line.includes('plugin_manager'));
    for(const term of ['action: install_bundle','target: agent-capsule','enabled: true'])
      expect(prompt).toContain(term);
    for(const term of ['/cap','Workspace Write'])expect(inApp).toContain(term);
    expect(inApp).not.toContain('cap setup --json');
    expect(page.indexOf('cap setup --json')).toBeGreaterThan(cli);
    expect(page.indexOf('cap doctor --json')).toBeGreaterThan(page.indexOf('cap setup --json'));
    expect(page).toContain('--dsh-profile web');
  }
});

test('every README command parses and each flag belongs to that subcommand',()=>{
  const verify=cliContract(cli);
  for(const page of pages){
    const commands=examples(page);
    expect(commands.length).toBeGreaterThan(5);
    for(const command of commands) verify(command);
  }
  for(const command of examples(offline))verify(command);
  const trial=(argv:string[])=>verify({line:1,argv,fenced:true});
  expect(()=>trial(['commit','--ref','ready'])).toThrow('Flag outside command usage');
  expect(()=>trial(['save','--attach','paper'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','-o','unrelated.capsule'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','--expected'])).toThrow('CLI parser rejected');
  expect(examples('Inline `env LANG=C agent-go inspect checkpoint` and `bun link agent-go`.').map(example => example.argv))
    .toEqual([['inspect', 'checkpoint']]);
  expect(examples('```sh\nagent-go save \\\n --ref first && agent-go fork first --ref next | jq .image\n```\nInline `agent-go load`.').map(item=>item.argv))
    .toEqual([['save','--ref','first'],['fork','first','--ref','next'],['load']]);
},30_000);

test('both README handoffs and the linked offline walkthrough run through the installed CLI',()=>{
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
    const {version}=JSON.parse(readFileSync(join(source,'package.json'),'utf8'));
    for(const bin of ['cap','capsule']){
      expect(execFileSync(join(global,'bin',bin),['--version'],{cwd:work,env,encoding:'utf8'})).toBe(version+'\n');
    }
    expect(existsSync(join(global,'bin','agent-go'))).toBe(false);
    expect(existsSync(join(global,'bin','agenti'))).toBe(false);
    for(const page of pages){
      expect(page).toContain(walkthrough);
      const fixture=mkdtempSync(join(work,'desktop-'));
      const hosts={...env,CODEX_HOME:join(fixture,'codex'),DSH_HOME:join(fixture,'dsh'),CAPSULE_HOME:join(fixture,'capsule')};
      execFileSync(process.execPath,[join(source,'examples/quickstart/setup.ts'),fixture],{env:hosts});
      const pool=join(hosts.CODEX_HOME,'sessions','2025','01','01');
      mkdirSync(pool,{recursive:true});
      copyFileSync(join(fixture,'rollout.jsonl'),join(pool,'rollout-quickstart.jsonl'));
      const workspace=join(fixture,'project');
      const shell=spawnSync('/bin/sh',['-eu','-c',quickstart(page)],{cwd:workspace,env:hosts,encoding:'utf8',timeout:50_000});
      expect(shell.status,shell.stderr).toBe(0);
      expect(shell.stdout).toContain('Review the evidence');
      const inbox=join(hosts.DSH_HOME,'capsule-imports','pending'),jobs=readdirSync(inbox);
      expect(jobs).toHaveLength(1);
      expect(JSON.parse(readFileSync(join(inbox,jobs[0],'request.json'),'utf8'))).toMatchObject({workspace,cross:true});
      expect(readFileSync(join(inbox,jobs[0],'session.jsonl'),'utf8')).toContain('I will check the evidence first.');
      expect(readFileSync(join(workspace,'mentor-private.txt'),'utf8')).toContain('Private working notes');
    }
    const before=new Set(readdirSync(work));
    execFileSync('/bin/sh',['-eu','-c',quickstart(offline)],{cwd:source,env,stdio:'pipe',timeout:50_000});
    const additions=readdirSync(work).filter(f=>!before.has(f));
    expect(additions).toHaveLength(1);
    const base=join(work,additions[0]);
    expect(readFileSync(join(base,'restored/mentor-private.txt'),'utf8')).toContain('Private working notes');
    const recovered=JSON.parse(readFileSync(join(base,'pi/recovery.json'),'utf8'));
    expect(recovered.harness).toBe('pi');
    expect(readFileSync(join(base,'paper/draft.md'),'utf8')).toBe('# Field report\n\nThe original student manuscript.\n');
    expect(existsSync(join(base,'paper/AGENTS.md'))).toBe(true);
    expect(existsSync(join(base,'paper/mentor-private.txt'))).toBe(false);
    expect(readFileSync(join(base,'store/refs/experiment'),'utf8').trim()).not.toBe(readFileSync(join(base,'store/refs/checkpoint'),'utf8').trim());
  }finally{rmSync(work,{force:true,recursive:true});}
},120_000);
