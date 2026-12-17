import {expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {companionSetupHint,unconfiguredSkillHosts} from '../src/onboarding-hint.ts';
import {ChatSelections} from '../src/chat-pull.ts';
import {chatCommand} from '../integrations/chat-command.ts';

const root=resolve(import.meta.dir,'..');
const read=(relativePath:string)=>readFileSync(join(root,relativePath),'utf8');

test('Claude Code marketplace and plugin bundle stay aligned with skills/claude',()=>{
  const marketplace=JSON.parse(read('.claude-plugin/marketplace.json'));
  expect(marketplace.name).toBe('agent-capsule');
  expect(Array.isArray(marketplace.plugins)).toBe(true);
  expect(marketplace.plugins).toHaveLength(1);
  expect(marketplace.plugins[0]).toMatchObject({
    name:'agent-capsule',
    source:'./integrations/claude',
  });

  const plugin=JSON.parse(read('integrations/claude/.claude-plugin/plugin.json'));
  expect(plugin).toMatchObject({
    name:'agent-capsule',
    displayName:'Agent Capsule',
    license:'MIT',
  });

  const baseSkill=read('skills/claude/SKILL.md');
  const pluginSkill=read('integrations/claude/skills/capsule/SKILL.md');
  const pluginCommand=read('integrations/claude/commands/cap.md');
  expect(pluginSkill).toBe(baseSkill);
  expect(pluginCommand).toBe(baseSkill.replace(/^name: capsule$/m,'name: cap')+'\nRequest from this chat:\n\n$ARGUMENTS\n');
  expect(pluginSkill).not.toContain('{{CAP}}');
  expect(pluginCommand).not.toContain('{{CAP}}');
});

test('Antigravity plugin bundle declares only supported fields and matches skills/antigravity',()=>{
  const allowedKeys=new Set([
    'name','description','logo','suggestedPrompts','displayName','version','author','homepage','repository','disabled',
  ]);
  const manifest=JSON.parse(read('integrations/antigravity/plugin.json'));
  for(const key of Object.keys(manifest)){
    expect(allowedKeys.has(key)).toBe(true);
  }
  expect(manifest.name).toBe('agent-capsule');
  expect(Array.isArray(manifest.suggestedPrompts)).toBe(true);
  expect(manifest.suggestedPrompts.length).toBeGreaterThan(0);
  expect(manifest.suggestedPrompts.length).toBeLessThanOrEqual(3);
  expect(existsSync(join(root,'integrations/antigravity',manifest.logo))).toBe(true);

  const baseSkill=read('skills/antigravity/SKILL.md');
  const pluginSkill=read('integrations/antigravity/skills/cap/SKILL.md');
  expect(pluginSkill).toBe(baseSkill);
  expect(pluginSkill).not.toContain('{{CAP}}');
});

test('companionSetupHint reports detected skill hosts without Capsule skills and clears once configured',()=>{
  const scratch=mkdtempSync(join(tmpdir(),'capsule-onboarding-hint-'));
  const previous={
    HOME:process.env.HOME,
    CODEX_HOME:process.env.CODEX_HOME,
    CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,
    PATH:process.env.PATH,
  };
  try{
    const home=join(scratch,'home');
    const codexHome=join(scratch,'codex');
    const claudeHome=join(scratch,'claude');
    mkdirSync(home,{recursive:true});
    process.env.HOME=home;
    process.env.CODEX_HOME=codexHome;
    process.env.CLAUDE_CONFIG_DIR=claudeHome;
    process.env.PATH='';

    expect(unconfiguredSkillHosts()).toEqual([]);
    expect(companionSetupHint('en-US')).toBeUndefined();

    mkdirSync(join(codexHome,'sessions'),{recursive:true});
    mkdirSync(join(home,'.gemini','antigravity'),{recursive:true});
    expect(unconfiguredSkillHosts()).toEqual(['codex','antigravity']);
    expect(companionSetupHint('en-US')).toContain('Codex, Antigravity');
    expect(companionSetupHint('en-US')).toContain('/cap setup');
    expect(companionSetupHint('zh-CN')).toContain('Codex、Antigravity');
    expect(companionSetupHint('zh-CN')).toContain('/cap setup');

    mkdirSync(join(codexHome,'skills','capsule'),{recursive:true});
    writeFileSync(join(codexHome,'skills','capsule','SKILL.md'),'# Codex Capsule\n');
    mkdirSync(join(home,'.gemini','config','plugins','agent-capsule','skills','cap'),{recursive:true});
    writeFileSync(join(home,'.gemini','config','plugins','agent-capsule','skills','cap','SKILL.md'),'# Antigravity Capsule\n');

    expect(unconfiguredSkillHosts()).toEqual([]);
    expect(companionSetupHint('en-US')).toBeUndefined();
    expect(companionSetupHint('zh-CN')).toBeUndefined();
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(scratch,{recursive:true,force:true});
  }
});

test('skill recipes guide agents to list sessions and ask scope in new chats instead of retrying self-capture',()=>{
  for(const path of ['skills/codex/SKILL.md','skills/claude/SKILL.md','skills/antigravity/SKILL.md']){
    const text=read(path);
    expect(text).toContain('CALLER_NO_HISTORY');
    expect(text).toContain('do NOT self-capture this empty chat');
    expect(text).toContain('~/.capsule/bin/cap sessions --json');
    expect(text).toContain('which workspace scope (`git`, `used`, `skills`, `none`, or `full`)');
    expect(text).not.toContain('or has no earlier completed turn');
  }
});

test('/cap save in an empty chat lists candidate sessions and asks which session and mode to pack',async()=>{
  const scratch=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-empty-save-')));
  const previous={
    HOME:process.env.HOME,
    CODEX_HOME:process.env.CODEX_HOME,
    CAPSULE_HOME:process.env.CAPSULE_HOME,
    PI_CODING_AGENT_DIR:process.env.PI_CODING_AGENT_DIR,
    DSH_HOME:process.env.DSH_HOME,
    CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,
  };
  try{
    const home=join(scratch,'home'),project=join(scratch,'project');
    const codexHome=join(home,'.codex'),sessions=join(codexHome,'sessions','2025','01','01');
    mkdirSync(project,{recursive:true});
    writeFileSync(join(project,'AGENTS.md'),'# Test project\n');
    mkdirSync(sessions,{recursive:true});
    const ts='2025-01-01T00:00:00.000Z';
    writeFileSync(join(sessions,'rollout-demo.jsonl'),[
      {timestamp:ts,type:'session_meta',payload:{id:'11111111-2222-4333-8444-555555555555',timestamp:ts,cwd:project,originator:'codex_exec',cli_version:'0.135.0',source:'exec',thread_source:'user'}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_started'}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Fix login redirect'}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'user_message',message:'Fix login redirect',local_images:[]}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Done'}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_complete',last_agent_message:'Done'}},
    ].map(row=>JSON.stringify(row)).join('\n')+'\n');
    process.env.HOME=home;
    process.env.CODEX_HOME=codexHome;
    process.env.CAPSULE_HOME=join(home,'.capsule');
    process.env.PI_CODING_AGENT_DIR=join(home,'.pi','agent');
    process.env.DSH_HOME=join(home,'.dsh');
    process.env.CLAUDE_CONFIG_DIR=join(home,'.claude');

    const selections=new ChatSelections();
    const reply=await chatCommand('save',{
      harness:'dsh',
      id:'empty-chat',
      cwd:project,
      session:'',
      selections,
      help:'help',
      activeTools:async()=>[],
      capture:async()=>{throw new Error('EMPTY_SESSION: No completed conversation turn in this chat yet.');},
      activate:async()=>({accepted:true,text:''}),
    });
    expect(reply).toContain('new session without completed turns');
    expect(reply).toContain('Fix login redirect');
    expect(reply).toContain('--workspace-mode git|used|skills|none|full');
    expect(selections.select('empty-chat','1')?.id).toBe('11111111-2222-4333-8444-555555555555');
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(scratch,{recursive:true,force:true});
  }
});
