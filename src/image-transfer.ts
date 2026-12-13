import {assertDistributionRef} from './distribution.ts';
import {restorableHarnesses} from './harnesses/catalog.ts';
import {pushRegistry,pullRegistry} from './registry.ts';
import {syncSSH,pullSSH} from './ssh.ts';
import {Store,sync} from './store.ts';

interface TransferOptions {
  ref?:string;
  expected?:string|null;
  public?:boolean;
  denyTerms?:string[];
}

// CLI and chat both resolve relative local paths in their calling workspace.
export async function transferImage(store:Store,direction:'push'|'pull',image:string,endpoint:string,options:TransferOptions){
  const push=direction==='push';
  const {expected}=options;
  const ref=options.ref??(/^[a-f0-9]{64}$/.test(image)?undefined:image);
  if(/^https?:\/\//.test(endpoint)){
    const name=ref??'latest';
    assertDistributionRef(name);
    const token=process.env.CAPSULE_REGISTRY_TOKEN??process.env.AGENT_GO_REGISTRY_TOKEN;
    return push?pushRegistry(store,image,endpoint,name,{token,expected,public:options.public,denyTerms:options.denyTerms}):
      pullRegistry(store,image,endpoint,name,{token,expected});
  }
  if(options.public||options.denyTerms)throw new Error('--public and --deny-terms apply to HTTP registry pushes');
  if(endpoint.startsWith('ssh://'))return push?syncSSH(store,endpoint,image,{ref,expected}):pullSSH(store,endpoint,image,{ref,expected});
  if(expected!==undefined&&ref===undefined)throw new Error('--expected requires --ref');
  if(push&&!/[\\/]/.test(endpoint)&&endpoint!=='.'&&endpoint!=='..')
    throw new Error('Unknown destination client or path. Choose '+restorableHarnesses.join(', ')+', or use an explicit local path such as ./store.');
  const peer=new Store(endpoint);
  const source=push?store:peer,destination=push?peer:store;
  if(expected!==undefined&&destination.readRef(ref!)!==expected)throw new Error('Ref changed concurrently');
  return sync(source,destination,image,ref);
}
