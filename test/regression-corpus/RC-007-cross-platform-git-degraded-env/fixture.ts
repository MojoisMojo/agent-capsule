import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export function gitEnvironment(root:string,mode:'missing'|'ownership'|'no-global-config'){
  const home=join(root,'home');
  const environment={...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),CAPSULE_HOME:join(home,'.capsule'),
    PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),CLAUDE_CONFIG_DIR:join(home,'.claude'),
    GIT_CONFIG_GLOBAL:join(home,'does-not-exist'),GIT_CONFIG_NOSYSTEM:'1'};
  if(mode==='no-global-config')return environment;
  const bin=join(root,'bin');mkdirSync(bin);
  if(mode==='ownership')writeFileSync(join(bin,'git'),
    '#!/bin/sh\nprintf "%s\\n" "fatal: detected dubious ownership in repository" >&2\nexit 128\n',{mode:0o755});
  return {...environment,PATH:bin};
}
