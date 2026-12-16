import {expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {companionSetupHint,unconfiguredSkillHosts} from '../src/onboarding-hint.ts';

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
