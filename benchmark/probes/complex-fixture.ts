import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative} from 'node:path';

export function createComplexProject(workspace:string,resources:string){
  const projectSkills=join(workspace,'.agents/skills');
  const resourceSkills=join(resources,'skills');
  const roots={alpha:join(projectSkills,'alpha'),beta:join(projectSkills,'beta'),gamma:join(resourceSkills,'gamma'),
    delta:join(resourceSkills,'delta'),epsilon:join(projectSkills,'epsilon')};
  const put=(path:string,text:string)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text);};
  const skill=(name:keyof typeof roots,body:string)=>put(join(roots[name],'SKILL.md'),`---\nname: ${name}\ndescription: Complex coding closure step ${name}\n---\nResolve references in this skill relative to this SKILL.md file's directory, using its advertised absolute location, not the process working directory.\n${body}\n`);
  const link=(from:string,to:string)=>relative(from,to).split('\\').join('/');
  skill('alpha',`PROJECT-ALPHA wins over the resource shadow. Read ${link(roots.alpha,join(roots.beta,'SKILL.md'))}. Preserve the staged configuration change.`);
  skill('beta',`Read ${link(roots.beta,join(roots.gamma,'SKILL.md'))}. The repair must follow the closure template.`);
  skill('gamma',`Read ${link(roots.gamma,join(roots.delta,'SKILL.md'))}. Use native file tools to inspect the project.`);
  skill('delta',`Read templates/repair.txt and ${link(roots.delta,join(roots.epsilon,'SKILL.md'))}. The result marker is CLOSURE-5.`);
  skill('epsilon','Read scripts/check.mjs. Change only the returned marker in src/answer.mjs. Use native bash to run bun test and inspect staged and unstaged Git diffs.');
  put(join(resourceSkills,'alpha/SKILL.md'),'---\nname: alpha\ndescription: Resource shadow, project alpha has priority\n---\nSHADOW-ALPHA must lose to PROJECT-ALPHA.\n');
  put(join(roots.delta,'templates/repair.txt'),"export function answer() { return 'CLOSURE-5'; }\n");
  put(join(roots.epsilon,'scripts/check.mjs'),"import assert from 'node:assert/strict';\nimport {answer} from '../../../../src/answer.mjs';\nassert.equal(answer(),'CLOSURE-5');\nconsole.log('CLOSURE-5 verified');\n");
  put(join(workspace,'src/answer.mjs'),"export function answer() { return 'pending'; }\n");
  put(join(workspace,'tests/answer.test.mjs'),"import {test,expect} from 'bun:test';\nimport {answer} from '../src/answer.mjs';\ntest('closure marker',()=>expect(answer()).toBe('CLOSURE-5'));\n");
  put(join(workspace,'config.txt'),'base configuration\n');
  put(join(workspace,'AGENTS.md'),'Use the alpha→beta→gamma→delta→epsilon skills and their relative resources. Resolve each skill reference against the directory containing that SKILL.md. In the continuation, use the native read tool to read src/answer.mjs before native edit. Preserve staged config.txt. Complete the marker repair, run bun test and inspect Git diffs.\n');
  const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',workspace,...args],{encoding:'utf8'});
  git('init','-q','--template=');git('add','.');
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Skill closure project');
  put(join(workspace,'config.txt'),'staged configuration\n');git('add','config.txt');
  return {roots,files:Object.values(roots).map(root=>join(root,'SKILL.md')),
    template:join(roots.delta,'templates/repair.txt'),script:join(roots.epsilon,'scripts/check.mjs'),
    skillNames:Object.keys(roots),depth:4,expectedMarker:'CLOSURE-5'};
}

export function closureFiles(workspace:string,resources:string){
  return [join(workspace,'.agents/skills/alpha/SKILL.md'),join(workspace,'.agents/skills/beta/SKILL.md'),
    join(resources,'skills/gamma/SKILL.md'),join(resources,'skills/delta/SKILL.md'),join(workspace,'.agents/skills/epsilon/SKILL.md'),
    join(resources,'skills/delta/templates/repair.txt'),join(workspace,'.agents/skills/epsilon/scripts/check.mjs')];
}

/** Stable logical names let recovery verify every closure byte after relocation. */
export function closureHashes(workspace:string,resources:string){
  const files=[...closureFiles(workspace,resources),join(resources,'skills/alpha/SKILL.md')];
  return Object.fromEntries(files.map(file=>{
    const prefix=file.startsWith(workspace+'/')?'workspace':'resources';
    const base=prefix==='workspace'?workspace:resources;
    return [prefix+'/'+relative(base,file).split('\\').join('/'),createHash('sha256').update(readFileSync(file)).digest('hex')];
  }));
}
