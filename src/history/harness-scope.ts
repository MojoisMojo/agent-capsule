import {harnessId} from '../harnesses/catalog.ts';
import {defaultWebClients,desktopReaders,historyReaders,isOfficeSelector,isOptInProfile,isProfileClient,isReader,isWebClient,isWebHistoryClient,webHistoryClients,
  type OfficeSelector,type ProfileClient,type WebHistoryClient} from './clients.ts';

const qoderFamilies={qoder:['qoder-app','qoder-cn-app'],qodercli:['qoder-cli','qoder-cn-cli']} as const;
function expandQoderFamilies(names:Set<string>){
  const ifInstalled:ProfileClient[]=[];
  for(const [name,clients] of Object.entries(qoderFamilies)){
    if(!names.delete(name))continue;
    for(const client of clients){
      if(!names.has(client))ifInstalled.push(client);
      names.add(client);
    }
  }
  return ifInstalled;
}

// Parse once for both collection and export. Keep the Doubao selector intact
// until the file or index can tell which of the two formats is available.
export function harnessScope(input:string){
  const names=clientNames(input);
  expandQoderFamilies(names);
  const scope=resolveClients(names);
  if(scope.indexed.some(isOptInProfile))throw new Error('Use cap recall --local --harness to write a Qoder Recap snapshot.');
  return scope;
}

const clientNames=(input:string)=>new Set(input.toLowerCase().split(',').map(value=>value.trim()));

function resolveClients(names:Set<string>){
  const native=new Set<typeof historyReaders[number]>(),web=new Set<WebHistoryClient>(),indexed=new Set<OfficeSelector>();
  if(names.size===1 && names.has('all'))return {native:[...historyReaders],web:[...webHistoryClients],indexed:[...desktopReaders]};
  for(const name of names){
    const id=harnessId(name)??name;
    if(isReader(id))native.add(id);
    else if(isWebHistoryClient(id))web.add(id);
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
  // The selected Roam instance is local-only. In particular, do not add it
  // to the shared "all", SSH or archive-export reader list.
  const names=clientNames(values.harness);
  const roam=names.delete('pi-roam');
  if(roam && (values.local!==true || Object.keys(values).some(k=>!['local','harness','json'].includes(k))))
    throw new Error('Use cap recall --local --harness pi-roam for the selected Pi Roam instance.');
  const ifInstalled=expandQoderFamilies(names);
  const scope=resolveClients(names);
  if(scope.indexed.some(isOptInProfile) && (values.local!==true || scope.web.length ||
      Object.keys(values).some(k=>!['local','harness','profile','json'].includes(k))))
    throw new Error('Use cap recall --local --harness with named local clients for Qoder Recap.');
  if(roam && scope.web.length)throw new Error('Select Pi Roam with named local coding or office clients only.');
  const profile=selectedProfile(scope,values.profile);
  const clients=scope.indexed.filter(isProfileClient);
  if(clients.length!==scope.indexed.length)throw new Error('Use cap recall import with a file for this client.');
  // File imports belong in an offline export, never in a browser request.
  const web=names.has('all')?[...defaultWebClients]:scope.web.filter(isWebClient);
  if(!names.has('all') && web.length!==scope.web.length)
    throw new Error('For DeepSeek web, use cap recall import "export.zip" --harness deepseek.');
  return {...scope,web,office:{clients,profile,...(ifInstalled.length?{ifInstalled}:{})},roam};
}
