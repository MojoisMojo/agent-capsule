import {codexSkill,withRecall} from '../../skill-recipe.ts';
import type {SkillIntegration} from '../integration-types.ts';

export const codexIntegration={
  setupHint:'Invoke $cap in Codex.',
  kind:'skill',option:'skills',healthField:'codexSkill',defaultMode:'detected',verifyContents:true,
  files({state,launcher}){
    const skill=codexSkill(launcher);
    // Show one recipe to natural-language selection, while explicit $cap remains callable.
    const alias=skill.replace(/^name: capsule$/m,'name: cap').replace(/^description:.*$/m,
      'description: Explicit $cap shortcut for Capsule. This file contains the same commands as the capsule Skill. Load only the named Skill.');
    return [...withRecall(state,['skills','capsule'],skill,'codex',launcher),
      ...withRecall(state,['skills','cap'],alias,'codex',launcher)];
  },
} as const satisfies SkillIntegration;
