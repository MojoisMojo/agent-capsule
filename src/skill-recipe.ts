import {readFileSync} from 'node:fs';
import {shellWord} from './cli-paths.ts';

// Both paths resolve from src/ in the checkout and lib/ in the published bundle.
export function sharedSkill(command:string){
  const bound=shellWord(command);
  const template=readFileSync(new URL('../skills/capsule/SKILL.md',import.meta.url),'utf8');
  const launcherNote='Use this installed launcher for every invocation, even when the GUI shell has no Capsule on PATH: `'+bound+'`.';
  const skill=template
    .replace('\n## Save or switch this conversation',()=>'\n'+launcherNote+'\n\n## Save or switch this conversation')
    .replace(/^cap /gm,()=>bound+' ')
    .replace('`cap sessions -a --json`',()=>'`'+bound+' sessions -a --json`');
  return skill;
}

export function antigravitySkill(command:string){
  const template=readFileSync(new URL('../skills/antigravity-cap/SKILL.md',import.meta.url),'utf8');
  return template.replace(/^cap /gm,()=>shellWord(command)+' ');
}
