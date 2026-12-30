import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {physicalPath} from '../../workspace/receiving-project.ts';
import {harnessHome,piRoamHome,piRoamUserHome} from '../catalog.ts';
import {instances} from './source.ts';

// Roam's --dir keeps config with data. Named Pis have a separate config
// tree, even if the caller selected one by its full data directory.
export function roamTarget(state=harnessHome('pi-roam'),env=process.env){
  const home=env.HOME||homedir();
  const root=physicalPath(state),standard=physicalPath(piRoamHome(env,home));
  const requested=env.CAPSULE_PI_ROAM_INSTANCE?.trim();
  if(requested && !/^[a-z0-9_-]+$/.test(requested))throw new Error('Invalid CAPSULE_PI_ROAM_INSTANCE name');
  const single=existsSync(join(root,'server','store.sqlite')) || dirname(root)===standard;
  const found=single?[]:[...instances(root)];
  let instance:string;
  if(single || !requested && !found.length && root!==standard && basename(root)!=='pis'){
    if(requested && requested!==basename(root))throw new Error('Pi Roam instance does not match the selected directory');
    instance=root;
  }else{
    if(!requested && found.length>1 && !found.includes(join(root,'default')))
      throw new Error('Multiple Pi Roam instances. Select one with CAPSULE_PI_ROAM_INSTANCE.');
    instance=physicalPath(requested?join(root,requested):found.length===1?found[0]:join(root,'default'));
  }
  const configHome=process.platform!=='darwin' && process.platform!=='win32' && env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
    ?env.XDG_CONFIG_HOME:join(piRoamUserHome(env,home),'.config');
  const named=dirname(instance)===standard;
  const config=named?join(configHome,'pi','server',basename(instance)):instance;
  return {instance,config,plugins:join(config,'plugins')};
}
