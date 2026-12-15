import {sharedSkill} from '../../skill-recipe.ts';
import type {SkillIntegration} from '../integration-types.ts';

export const claudeIntegration={
  setupHint:'Use /cap in Claude Code.',
  kind:'skill',option:'skills',healthField:'claudeSkill',defaultMode:'detected',verifyContents:true,
  files({state,launcher}){
    const skill=sharedSkill(launcher);
    const command=skill.replace(/^name: capsule$/m,'name: cap')+'\nRequest from this chat:\n\n$ARGUMENTS\n';
    return [{root:state,parts:['skills','capsule','SKILL.md'],text:skill},
      {root:state,parts:['commands','cap.md'],text:command}];
  },
} as const satisfies SkillIntegration;
