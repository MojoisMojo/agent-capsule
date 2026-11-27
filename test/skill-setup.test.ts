import {expect,test} from 'bun:test';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const cli=resolve(import.meta.dir,'../src/cli.ts');

function fixture(){
  const scratch=process.env.AGENT_GO_TEST_TMP;
  if(!scratch)throw new Error('Run skill setup tests under srt');
  const root=mkdtempSync(join(scratch,'chat-setup-'));
  const env={...process.env,HOME:join(root,"Lee's home"),CODEX_HOME:join(root,'custom codex'),CLAUDE_CONFIG_DIR:join(root,'custom claude'),CAPSULE_HOME:join(root,"Capsule's state")};
  const setup=()=>spawnSync(process.execPath,[cli,'setup','--json'],{cwd:root,env,encoding:'utf8'});
  return {root,env,setup,close:()=>rmSync(root,{recursive:true,force:true})};
}

test('setup binds both chat hosts and Codex aliases to an executable even on a GUI shell without PATH',()=>{
  const f=fixture();
  try{
    const result=f.setup();
    expect(result.status,result.stderr).toBe(0);
    const report=JSON.parse(result.stdout);
    expect(report.installed.length).toBe(5);
    const read=(dir:string,file:string)=>readFileSync(join(dir,file),'utf8');
    const codex=read(f.env.CODEX_HOME,'skills/capsule/SKILL.md');
    const alias=read(f.env.CODEX_HOME,'skills/cap/SKILL.md');
    const claude=read(f.env.CLAUDE_CONFIG_DIR,'skills/capsule/SKILL.md');
    const slash=read(f.env.CLAUDE_CONFIG_DIR,'commands/cap.md');
    expect(codex).toMatch(/^name: capsule$/m);expect(alias).toMatch(/^name: cap$/m);
    expect(claude).toContain('--caller-id "${CLAUDE_SESSION_ID}"');expect(slash).toContain('$ARGUMENTS');
    // Invoke the shell-quoted launcher copied verbatim from the installed recipe.
    const call=codex.match(/^(.+) pack --harness codex /m)![1];
    const help=spawnSync('/bin/sh',['-c',call+' --help'],{env:{...f.env,PATH:'/no-command-search'},encoding:'utf8'});
    expect(help.status,help.stderr).toBe(0);expect(help.stdout).toContain('capsule pack');
    expect(JSON.parse(f.setup().stdout)).toEqual({command:report.command,installed:[],existing:report.installed});
    expect(existsSync(join(f.env.HOME,'.codex'))).toBe(false);
  }finally{f.close();}
});

test('setup preserves independent skills, edited installed skills and redirected destinations',()=>{
  const f=fixture();
  try{
    const dir=join(f.env.CLAUDE_CONFIG_DIR,'commands'),file=join(dir,'cap.md');
    mkdirSync(dir,{recursive:true});writeFileSync(file,'My own command');
    expect(f.setup().status).toBe(1);expect(readFileSync(file,'utf8')).toBe('My own command');
    expect(existsSync(join(f.env.CODEX_HOME,'skills/cap/SKILL.md'))).toBe(false);
    rmSync(file);
    symlinkSync(f.root,file);expect(f.setup().status).toBe(1);rmSync(file);
    expect(f.setup().status).toBe(0);
    writeFileSync(file,'My edited command');
    expect(f.setup().status).toBe(1);expect(readFileSync(file,'utf8')).toBe('My edited command');
  }finally{f.close();}
});

test('two hosts setting up the same home concurrently publish one complete set',async()=>{
  const f=fixture();
  try{
    const run=async()=>{
      const child=spawn(process.execPath,[cli,'setup','--json'],{cwd:f.root,env:f.env,stdio:['ignore','pipe','pipe']});
      let stdout='',stderr='';
      child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
      const code=await new Promise((ok,fail)=>{child.once('close',ok);child.once('error',fail);});
      expect(code,stderr).toBe(0);return JSON.parse(stdout);
    };
    const results=await Promise.all([run(),run()]);
    expect(results.map(r=>r.installed.length).sort()).toEqual([0,5]);
    expect(results[0].command).toBe(results[1].command);
  }finally{f.close();}
});
