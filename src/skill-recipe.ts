import {readFileSync} from 'node:fs';
import {shellWord} from './cli-paths.ts';

// Paths resolve from src/ in the checkout and lib/ in the published bundle.
function renderSkill(relativePath:string, command:string){
  const bound=shellWord(command);
  const template=readFileSync(new URL(relativePath,import.meta.url),'utf8');
  if(!template.includes('{{CAP}}'))throw new Error('Skill template missing {{CAP}} placeholder: '+relativePath);
  return template.replaceAll('{{CAP}}',bound);
}

export const codexSkill=(command:string)=>renderSkill('../skills/codex/SKILL.md',command);
export const claudeSkill=(command:string)=>renderSkill('../skills/claude/SKILL.md',command);
export const antigravitySkill=(command:string)=>renderSkill('../skills/antigravity/SKILL.md',command);
