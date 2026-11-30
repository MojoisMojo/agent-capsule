import {antigravitySkill} from '../../skill-recipe.ts';
import type {SkillIntegration} from '../integration-types.ts';

export const antigravityIntegration={
  setupHint:'Open a new chat, or run /skills reload in the CLI.',
  kind:'skill',option:'antigravity',healthField:'antigravitySkill',defaultMode:'detected',verifyContents:true,
  files({userHome,launcher}){
    return [{root:userHome,parts:['.gemini','config','skills','cap','SKILL.md'],text:antigravitySkill(launcher)}];
  },
} as const satisfies SkillIntegration;
