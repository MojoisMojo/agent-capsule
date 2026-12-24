import {claudeSkill,withRecall} from '../../skill-recipe.ts';
import type {SkillIntegration} from '../integration-types.ts';

export const claudeIntegration={
  setupHint:'Use /cap in Claude Code.',
  kind:'skill',option:'skills',healthField:'claudeSkill',defaultMode:'detected',verifyContents:true,
  files({state,launcher}){
    const skill=claudeSkill(launcher);
    const command=skill.replace(/^name: capsule$/m,'name: cap')
      .replace('(recall/README.md)','(../skills/capsule/recall/README.md)')+'\nRequest from this chat:\n\n$ARGUMENTS\n';
    return [...withRecall(state,['skills','capsule'],skill,'claude',launcher),
      {root:state,parts:['commands','cap.md'],text:command}];
  },
} as const satisfies SkillIntegration;
