import {isHarness,type Harness} from '../harnesses/catalog.ts';

// Static metadata only. Listing a migration adapter must never expand a scan.
// "profile" readers require an explicit local choice, even for --harness all.
interface Capabilities {
  local?:'default'|'profile';
  ssh?:true;
  browser?:true;
  file?:'web'|'transcript';
}

const machine = {local:'default',ssh:true} as const;
const desktop = {local:'profile',file:'transcript'} as const;
const browser = {browser:true,file:'web'} as const;
const clients = {
  pi:machine, dsh:machine, codex:machine, claude:machine, antigravity:machine,
  chatgpt:browser, gemini:browser,
  workbuddy:desktop, qwenwork:desktop, dumate:desktop,
  'doubao-work':{file:'transcript'}, 'doubao-cli':{file:'transcript'},
} as const satisfies Record<string,Capabilities>;

type Catalog=typeof clients;
type Client=keyof Catalog;
type Matching<T>={[K in Client]:Catalog[K] extends T ? K : never}[Client];
const ids=Object.keys(clients) as Client[];
export type HistoryClient=Harness|Client;
export type WebClient=Matching<{browser:true}>;
export type OfficeClient=Matching<{file:'transcript'}>;
export type ProfileClient=Matching<{local:'profile'}>;
type Reader=Matching<{local:'default'}>;
type RemoteReader=Matching<{ssh:true}>;

function capabilities(id:unknown):Capabilities|undefined{
  if(typeof id==='string' && Object.hasOwn(clients,id))return clients[id as Client];
}
export function isHistoryClient(id:unknown):id is HistoryClient{
  return isHarness(id) || !!capabilities(id);
}
export function isOfficeClient(id:unknown):id is OfficeClient{
  return capabilities(id)?.file==='transcript';
}
export function acceptsWebFile(id:unknown):id is Matching<{file:'web'}>{
  return capabilities(id)?.file==='web';
}
export function isProfileClient(id:unknown):id is ProfileClient{
  return capabilities(id)?.local==='profile';
}
export function isWebClient(id:unknown):id is WebClient{
  return capabilities(id)?.browser===true;
}
export function isReader(id:unknown):id is Reader{
  return capabilities(id)?.local==='default';
}
export function isSSHReader(id:unknown):id is RemoteReader{
  return capabilities(id)?.ssh===true;
}
export const historyReaders=ids.filter(isReader);
export const webClients=ids.filter(isWebClient);

// A family selects multiple clients. It is never a stored session identity.
export const doubaoClients=['doubao-work','doubao-cli'] as const satisfies readonly OfficeClient[];
export type OfficeSelector=OfficeClient|'doubao';
export function isOfficeSelector(id:unknown):id is OfficeSelector{
  return id==='doubao' || isOfficeClient(id);
}
export function isHistorySelector(id:unknown):id is HistoryClient|'doubao'{
  return id==='doubao' || isHistoryClient(id);
}
