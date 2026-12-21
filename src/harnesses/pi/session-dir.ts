import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {containedLink} from '../../paths.ts';

function configuredDirectory(settings:string):string|undefined {
  try {
    const value=JSON.parse(readFileSync(settings,'utf8'))?.sessionDir;
    return typeof value==='string' && value.trim()?value:undefined;
  } catch (error) {
    if(error instanceof SyntaxError || ['ENOENT','ENOTDIR'].includes((error as NodeJS.ErrnoException).code??''))return;
    throw error;
  }
}

function expand(value:string,home:string,workspace:string){
  if(value==='~')return home;
  if(value.startsWith('~/') || value.startsWith('~\\'))return resolve(home,value.slice(2));
  return resolve(workspace,value);
}

// Pi resolves the environment override before project and agent settings.
// A custom session directory stores JSONL files directly, without cwd buckets.
export function piSessionDirectory(state:string,env:NodeJS.ProcessEnv,home:string,workspace:string,restoredProject=false):string|undefined {
  const override=env.PI_CODING_AGENT_SESSION_DIR?.trim();
  if(override)return expand(override,home,workspace);
  const settings=join(workspace,'.pi','settings.json');
  // A newly imported project can choose an internal directory. Only local
  // configuration can authorize an external destination.
  if(restoredProject && !containedLink(workspace,settings,settings))
    throw new Error('Restored Pi settings must stay inside the project.');
  const project=configuredDirectory(settings);
  if(project){
    const directory=expand(project,home,workspace);
    if(restoredProject && !containedLink(workspace,settings,directory))
      throw new Error('Restored Pi sessionDir must stay inside the project. Set PI_CODING_AGENT_SESSION_DIR to choose a local directory.');
    return directory;
  }
  const global=configuredDirectory(join(state,'settings.json'));
  if(global)return expand(global,home,workspace);
}
