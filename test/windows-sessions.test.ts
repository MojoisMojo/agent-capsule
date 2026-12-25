import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=resolve(import.meta.dir,'..');

test('Windows can list and filter local sessions without preparing a migration',()=>{
  const temp=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-sessions-')));
  try{
    const home=join(temp,'测试 profile'),codex=join(home,'.codex'),capsule=join(home,'.capsule');
    const env={HOME:home,USERPROFILE:home,CODEX_HOME:codex,CAPSULE_HOME:capsule,
      PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TMPDIR:temp,TMP:temp,TEMP:temp,CI:'true'};
    const state=join(codex,'sessions','2025','01','01');
    mkdirSync(state,{recursive:true});
    const fixture=spawnSync(process.execPath,[join(root,'examples/quickstart/setup.ts'),temp],{env,encoding:'utf8'});
    expect(fixture.status,fixture.stderr).toBe(0);
    const file=join(state,'rollout-example.jsonl');
    copyFileSync(join(temp,'rollout.jsonl'),file);
    const original=readFileSync(file,'utf8');
    // Exercise the shipped Node launcher directly on Windows. Elsewhere only
    // simulate the CLI platform gate, keeping the OS filesystem semantics.
    const prefix=process.platform==='win32'?[]:['-e',
      'Object.defineProperty(process,"platform",{value:"win32"});require(process.argv[1])'];
    const run=(...args:string[])=>spawnSync('node',[...prefix,join(root,'lib','bin.cjs'),...args],
      {cwd:join(temp,'project'),env,encoding:'utf8'});
    const listed=run('sessions','codex','--dir',join(temp,'project'),'--grep','evidence','--json');
    expect(listed.status,listed.stderr||listed.stdout).toBe(0);
    const result=JSON.parse(listed.stdout);
    expect(result.sessions).toHaveLength(1);
    expect(result.sessions[0]).toMatchObject({harness:'codex',status:'ready',workspace:join(temp,'project')});
    const other=run('sessions','--dir',join(temp,'paper'),'--json');
    expect(other.status,other.stderr).toBe(0);
    expect(JSON.parse(other.stdout).sessions).toEqual([]);
    const all=run('sessions','-a','-n','1');
    expect(all.status,all.stderr).toBe(0);
    expect(all.stdout).toContain('Review the evidence');
    const help=run('sessions','--help','--all').stdout;
    expect(help).toContain('--grep');
    expect(help).not.toContain('--pick');
    expect(help).not.toContain('save or move');
    expect(run('sessions','-i').stderr).toContain('WSL2');
    expect(run('save','1').status).toBe(1);
    expect(readFileSync(file,'utf8')).toBe(original);
    for(const folder of ['store','recent'])expect(existsSync(join(capsule,folder))).toBe(false);
  }finally{rmSync(temp,{recursive:true,force:true});}
},30000);
