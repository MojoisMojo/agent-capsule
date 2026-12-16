import {expect,test} from 'bun:test';
import {existsSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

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
