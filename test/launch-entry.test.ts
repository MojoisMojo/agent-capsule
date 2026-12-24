import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=resolve(import.meta.dir,'..');
test('the welcome card is read-only and recent numbers name the displayed session',()=>{
  const temp=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-card-')));
  try{
    const home=join(temp,'home'),state=join(home,'.codex','sessions','2025','01','01'),cwd=join(temp,'project');
    const env={HOME:home,CODEX_HOME:join(home,'.codex'),TMPDIR:temp,PATH:process.env.PATH};
    const fixture=spawnSync(process.execPath,[join(root,'examples/quickstart/setup.ts'),temp],{env});
    expect(fixture.status).toBe(0);
    mkdirSync(state,{recursive:true});
    const rollout=join(state,'rollout-example.jsonl');
    copyFileSync(join(temp,'rollout.jsonl'),rollout);
    const run=(...args:string[])=>spawnSync(process.execPath,[join(root,'lib/cli.js'),...args],{cwd,env,encoding:'utf8'});
    const card=run();
    expect(card.status).toBe(0);
    expect(card.stdout.trimEnd().split('\n').length).toBeLessThanOrEqual(10);
    expect(card.stdout).toMatch(/This project:\s+Codex/);
    expect(existsSync(join(home,'.capsule','store'))).toBe(false);
    const help = run('--help').stdout;
    expect(help).toContain('save [1|id] [-t name]');
    expect(help).toContain('import <file.capsule>');
    expect(help).not.toContain('capsule bundle unbundle');
    expect(run('--help', '--all').stdout).toContain('store gc');
    const recent=run('sessions','-a','--json');
    expect(recent.status,recent.stderr).toBe(0);
    const imported=run('grab','1','--to','pi','--json');
    expect(imported.status,imported.stderr).toBe(0);
    appendFileSync(rollout,'\n');
    const stale=run('grab','1','--to','pi','--json');
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('changed');
  }finally{rmSync(temp,{recursive:true,force:true});}
},20000);

test('npm package badge follows the manifest and Windows preinstall announces history support',()=>{
  const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  expect(readFileSync(join(root,'docs/assets/readme/package.svg'),'utf8')).toContain('agent-capsule '+manifest.version+'</text>');
  const cmd=spawnSync(process.execPath,['-e',
    'Object.defineProperty(process,"platform",{value:"win32"});require(process.argv[1])',join(root,'scripts/check-platform.cjs')],{encoding:'utf8'});
  expect(cmd.status).toBe(0);
  expect(cmd.stderr).toContain('WSL2');
  expect(cmd.stderr).toContain('cap recall');
});
