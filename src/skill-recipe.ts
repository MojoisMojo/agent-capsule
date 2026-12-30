import type {SkillFile} from './harnesses/integration-types.ts';
import {readFileSync} from 'node:fs';
import {shellWord} from './cli-paths.ts';
import {powerShellCommand} from './history/windows.ts';

const DEFAULT_LAUNCHER='~/.capsule/bin/cap';
const boundCommand=(command:string)=>process.platform==='win32'?powerShellCommand(command):shellWord(command);

// Paths resolve from src/ in the checkout and lib/ in the published bundle.
export const recallGuide=new URL('../skills/agent-capsule/recall/README.md',import.meta.url);

// Only rewrite the command prefix in inline examples. A launcher can contain
// shell quotes or replacement tokens, so always insert it as literal text.
function bindCommands(source:string,launcher:string){
  return source.replaceAll('`cap ',()=>'`'+launcher+' ');
}

export function renderRecall(launcher:string){
  return bindCommands(readFileSync(recallGuide,'utf8'),launcher);
}

function renderSkill(relativePath:string,command:string){
  const template=readFileSync(new URL(relativePath,import.meta.url),'utf8');
  if(!template.includes(DEFAULT_LAUNCHER))throw new Error('Skill template missing default launcher '+DEFAULT_LAUNCHER+': '+relativePath);
  const launcher=boundCommand(command);
  return template.replaceAll(DEFAULT_LAUNCHER,()=>launcher);
}

export const codexSkill=(command:string)=>renderSkill('../skills/codex/SKILL.md',command);
export const claudeSkill=(command:string)=>renderSkill('../skills/claude/SKILL.md',command);
export const antigravitySkill=(command:string)=>renderSkill('../skills/antigravity/SKILL.md',command);

export function withRecall(root:string,dir:string[],skill:string,launcher:string):[SkillFile,SkillFile]{
  const parts=[...dir,'SKILL.md'];
  const guide=renderRecall(boundCommand(launcher));
  return [{root,parts,text:skill},{root,parts:[...dir,'recall','README.md'],text:guide,companionOf:parts}];
}

export function genericSkillFiles(root:string,dir:string[],launcher:string):[SkillFile,SkillFile]{
  const source=readFileSync(new URL('../skills/agent-capsule/SKILL.md',import.meta.url),'utf8');
  return withRecall(root,dir,bindCommands(source,boundCommand(launcher)),launcher);
}
