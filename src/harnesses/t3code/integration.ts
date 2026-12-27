import {t3codeSkill} from '../../skill-recipe.ts';
import {harnessHome} from '../catalog.ts';
import type {SkillIntegration} from '../integration-types.ts';

// T3 queries Codex skills/list and scans Claude's skills directory. Use
// explicit provider homes, never arbitrary write paths from T3 settings.
export const t3codeIntegration={
  kind:'skill',option:'t3code',healthField:'t3codeSkill',defaultMode:'detected',verifyContents:true,
  setupHint:'Choose cap-t3code in a new T3 Code chat using Codex or Claude Code.',
  files({userHome,launcher}){
    const codex=harnessHome('codex',process.env,userHome);
    const claude=harnessHome('claude',process.env,userHome);
    const file={parts:['skills','cap-t3code','SKILL.md'],text:t3codeSkill(launcher)};
    return [{root:codex,...file},...(codex===claude?[]:[{root:claude,...file}])];
  },
} as const satisfies SkillIntegration;
