import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {capsuleSkill,dshPluginHint,pluginHint,pluginLauncher} from '../integrations/plugin-skill.ts';

const command=pluginLauncher(process.execPath,resolve(import.meta.dir,'../lib/cli.js'),!!process.versions.electron);

test('Pi and DSH use the public Recall guide with the plugin launcher and host permissions',()=>{
  const path=resolve(import.meta.dir,'../skills/agent-capsule/recall/README.md');
  const guide=readFileSync(path,'utf8');
  const skill=capsuleSkill();
  expect(skill.invocation).toEqual({modelInvocable:true,userInvocable:false});
  expect(skill.description).toContain('按月查会话数和标题');
  expect(pluginHint).toContain('monthly chat counts and titles');
  for(const hint of [pluginHint,dshPluginHint]){
    expect(hint).toContain(JSON.stringify(path));
    expect(hint).toContain('Replace the leading `cap`');
  }
  expect(pluginHint).not.toMatch(/sandbox_permissions|ask_user_question/);
  for(const instructions of [dshPluginHint,skill.content]){
    expect(instructions).toContain('sandbox_permissions');
    expect(instructions).toContain('ask_user_question');
    expect(instructions).toContain('multi_select: true');
  }
  expect(skill.content).toContain(guide.replaceAll('`cap ',()=>'`'+command+' '));
  expect(skill.content).toContain('`'+command+' history --status --json`');
  for(const instructions of [pluginHint,dshPluginHint,skill.content]){
    expect(instructions).toContain('via `'+command+'`');
    expect(instructions).not.toContain('~/.capsule/bin/cap');
    expect(instructions).toContain('save or move');
    expect(instructions).toContain('browser.url');
    expect(instructions).toContain('outside the workspace sandbox');
    expect(instructions).not.toMatch(/ask the user to run|\/cap (save|move|recall)/i);
    expect(instructions).not.toContain('--allow-active-caller-turn');
  }
});

test('a standalone plugin can check, choose and search with its own CLI and no global cap',()=>{
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'plugin-guide-'));
  try{
    const sh=Bun.which('sh')!;
    const run=(args:string)=>{
      const result=spawnSync(sh,['-c',command+' '+args+' --json'],{
        cwd:home,env:{HOME:home,PATH:home,TMPDIR:home,CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:10000});
      expect(result.status,result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    };
    mkdirSync(join(home,'.ssh'));
    const hosts=Array.from({length:20},(_,i)=>'machine-'+(i+1));
    writeFileSync(join(home,'.ssh','config'),'Host '+hosts.join(' ')+'\n');
    expect(run('history --status')).toMatchObject({needsRecall:true,hasHistory:false});
    const choices=run('recall --list-hosts');
    // System-wide SSH aliases may follow the disposable user's entries.
    expect(choices.hosts.slice(0,hosts.length)).toEqual(hosts);
    expect(choices.listId).toBeTruthy();
    expect(existsSync(join(home,'.capsule','history'))).toBeFalse();
    const logs=join(home,'.pi','agent','sessions','--example--');
    mkdirSync(logs,{recursive:true});
    writeFileSync(join(logs,'s.jsonl'),[
      {type:'session',version:3,id:'sample'},
      {type:'session_info',name:'Garden plan'},
      {type:'message',id:'m',timestamp:'2026-03-01T00:00:00Z',message:{role:'user',content:'ORCHARD'}},
      {type:'message',id:'n',timestamp:'2026-04-01T00:00:00Z',message:{role:'user',content:'April'}},
    ].map(row=>JSON.stringify(row)).join('\n')+'\n');
    expect(run('recall --local').complete).toBe(1);
    expect(run('history ORCHARD').items[0].text).toBe('ORCHARD');
    expect(run('history --since 2026-03-01 --until 2026-04-01 -n 100')).toMatchObject({
      items:[{title:'Garden plan',text:'ORCHARD',count:1}],nextOffset:null,
    });
    expect(existsSync(join(home,'.capsule','bin','cap'))).toBeFalse();
  }finally{rmSync(home,{recursive:true,force:true});}
},20000);

test('the desktop launcher keeps Electron in Node mode and quotes package paths',()=>{
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),"Capsule's plugin-"));
  try{
    const entry=join(dir,'cli.js');
    writeFileSync(entry,'console.log(process.env.ELECTRON_RUN_AS_NODE,process.argv[2]);');
    const command=pluginLauncher(process.execPath,entry,true);
    const result=spawnSync(Bun.which('sh')!,['-c',command+' history'],{
      cwd:dir,env:{HOME:dir,PATH:process.env.PATH},encoding:'utf8',timeout:5000});
    expect(result.status,result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe('1 history');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
