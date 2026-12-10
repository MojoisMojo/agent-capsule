import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,relative,resolve} from 'node:path';

function canonical(path:string):string {
  const absolute=resolve(path);
  let ancestor=absolute;
  while(!existsSync(ancestor))ancestor=dirname(ancestor);
  return resolve(realpathSync(ancestor),relative(ancestor,absolute));
}

/** Include the primary checkout and every worktree sharing this repository. */
export function repositoryCheckouts(checkout:string):string[] {
  const output=execFileSync('git',['-c','core.fsmonitor=false','-C',checkout,'worktree','list','--porcelain','-z'],
    {encoding:'utf8',env:{...process.env,GIT_OPTIONAL_LOCKS:'0'}});
  const roots=output.split('\0').filter(field=>field.startsWith('worktree ')).map(field=>canonical(field.slice(9)));
  assert(roots.length>0,'Cannot identify repository checkouts');
  return roots;
}

/** Reject both existing files and future descendants reached through symlinks. */
export function privateArtifactPath(path:string,checkouts:readonly string[]):string {
  const absolute=resolve(path),candidate=canonical(absolute);
  for(const checkout of checkouts){
    const rel=relative(canonical(checkout),candidate);
    assert(rel==='..'||rel.startsWith('../')||isAbsolute(rel),'Private artifacts must be outside every repository checkout');
  }
  return absolute;
}
