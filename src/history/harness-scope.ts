import {harnessId} from '../harnesses/catalog.ts';
import {historyReaders,isOfficeSelector,isProfileClient,isReader,isWebClient,webClients,
  type OfficeSelector,type WebClient} from './clients.ts';

// Parse once for both collection and export. Keep the Doubao selector intact
// until the file or index can tell which of the two formats is available.
export function harnessScope(input:string){
  const names=new Set(input.toLowerCase().split(',').map(value=>value.trim()));
  const native=new Set<typeof historyReaders[number]>(),web=new Set<WebClient>(),indexed=new Set<OfficeSelector>();
  if(names.size===1 && names.has('all'))return {native:[...historyReaders],web:[...webClients],indexed:[]};
  for(const name of names){
    const id=harnessId(name)??name;
    if(isReader(id))native.add(id);
    else if(isWebClient(id))web.add(id);
    else if(isOfficeSelector(id))indexed.add(id);
    else throw new Error('Choose all or a comma-separated list of supported History clients.');
  }
  return {native:[...native],web:[...web],indexed:[...indexed]};
}

export function selectedProfile(scope:ReturnType<typeof harnessScope>,profile:unknown){
  if(profile===undefined)return;
  if(scope.indexed.length!==1 || scope.native.length || scope.web.length ||
      typeof profile!=='string' || !/^[a-f0-9]{12}$/.test(profile))
    throw new Error('Choose one indexed client and one 12-character --profile ID.');
  return profile;
}

export function collectionSelection(values:Record<string,unknown>){
  if(typeof values.harness!=='string')throw new Error('Select one client with --harness before using --profile.');
  const scope=harnessScope(values.harness);
  const profile=selectedProfile(scope,values.profile);
  if(!scope.indexed.length)return {...scope,local:undefined};
  if(!values.local || scope.web.length || scope.native.length ||
      Object.keys(values).some(k=>!['local','harness','profile','json'].includes(k)))
    throw new Error('Use cap recall --local --harness workbuddy,qwenwork,dumate [--profile ID].');
  const clients=scope.indexed.filter(isProfileClient);
  if(clients.length!==scope.indexed.length)throw new Error('Use cap recall import with a file for this client.');
  return {...scope,local:{clients,profile}};
}
