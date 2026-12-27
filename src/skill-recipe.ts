import type {SkillFile} from './harnesses/integration-types.ts';
import {readFileSync} from 'node:fs';
import {shellWord} from './cli-paths.ts';
import {powerShellCommand} from './history/windows.ts';

const DEFAULT_LAUNCHER='~/.capsule/bin/cap';

// Paths resolve from src/ in the checkout and lib/ in the published bundle.
function renderSkill(relativePath:string, command:string){
  const bound=process.platform==='win32'?powerShellCommand(command):shellWord(command);
  if(process.platform==='win32' && relativePath.endsWith('/SKILL.md'))return [
    '---',relativePath.includes('/antigravity/')?'name: cap':'name: capsule',
    'description: Collect, package, import or search chat history across clients. Use for prior conversations, decisions or changes over time (汇总、打包本机聊天记录，回顾以前聊了什么、上次怎么决定的).',
    '---','','# Capsule history','','Use PowerShell for history and .hcapsule files. For follow-up questions use existing history. Follow [the recall instructions](recall/README.md) relative to this file.',
    'When a search needs up-to-date history, check `'+bound+' history --status --json`.',
    'If a refresh is needed, ask before collecting and let the user choose SSH hosts. Continue the original request after their reply.',
    'Use '+bound+' for history. Other Capsule workflows require WSL2.','',
  ].join('\n');
  const template=readFileSync(new URL(relativePath,import.meta.url),'utf8');
  if(!template.includes(DEFAULT_LAUNCHER))throw new Error('Skill template missing default launcher '+DEFAULT_LAUNCHER+': '+relativePath);
  return template.replaceAll(DEFAULT_LAUNCHER,()=>bound);
}

export const codexSkill=(command:string)=>renderSkill('../skills/codex/SKILL.md',command);
export const claudeSkill=(command:string)=>renderSkill('../skills/claude/SKILL.md',command);
export const antigravitySkill=(command:string)=>renderSkill('../skills/antigravity/SKILL.md',command);
export const piRoamSkill=(command:string)=>renderSkill('../skills/pi-roam/SKILL.md',command);
export const t3codeSkill=(command:string)=>renderSkill('../skills/t3code/SKILL.md',command);

export function withRecall(root:string,dir:string[],skill:string,host:'codex'|'claude'|'antigravity',launcher:string):[SkillFile,SkillFile]{
  const parts=[...dir,'SKILL.md'];
  const guide=renderSkill('../skills/'+host+'/recall/README.md',launcher);
  return [{root,parts,text:skill},{root,parts:[...dir,'recall','README.md'],text:guide,companionOf:parts}];
}
