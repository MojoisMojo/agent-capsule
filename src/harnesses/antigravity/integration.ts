import {antigravitySkill,withRecall} from '../../skill-recipe.ts';
import type {SkillIntegration} from '../integration-types.ts';

export const antigravityIntegration={
  setupHint:'Open a new chat, or run /skills reload in the CLI.',
  kind:'skill',option:'antigravity',healthField:'antigravitySkill',defaultMode:'detected',verifyContents:true,
  files({userHome,launcher}){
    return withRecall(userHome,['.gemini','config','skills','cap'],antigravitySkill(launcher),'antigravity',launcher);
  },
} as const satisfies SkillIntegration;
