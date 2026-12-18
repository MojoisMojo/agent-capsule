import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

function configuredDirectory(settings:string):string|undefined {
  try {
    const value=JSON.parse(readFileSync(settings,'utf8'))?.sessionDir;
    return typeof value==='string' && value.trim()?value:undefined;
  } catch (error) {
    if(error instanceof SyntaxError || ['ENOENT','ENOTDIR'].includes((error as NodeJS.ErrnoException).code??''))return;
    throw error;
  }
}

// Pi resolves the environment override before project and agent settings.
// A custom session directory stores JSONL files directly, without cwd buckets.
export function piSessionDirectory(state:string,env:NodeJS.ProcessEnv,home:string,workspace:string):string|undefined {
  const value=env.PI_CODING_AGENT_SESSION_DIR?.trim() ||
    configuredDirectory(join(workspace,'.pi','settings.json')) ||
    configuredDirectory(join(state,'settings.json'));
  if(!value)return;
  if(value==='~')return home;
  if(value.startsWith('~/') || value.startsWith('~\\'))return resolve(home,value.slice(2));
  return resolve(workspace,value);
}
