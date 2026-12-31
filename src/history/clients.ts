import {isHarness,type Harness} from '../harnesses/catalog.ts';

// Static metadata only. Listing a migration adapter must never expand a scan.
interface Capabilities {
  local?:'default'|'profile';
  ssh?:true;
  browser?:true;
  safari?:true;
  file?:'web'|'transcript';
}

const machine = {local:'default',ssh:true} as const;
const desktop = {local:'profile',file:'transcript'} as const;
const browser = {browser:true,safari:true,file:'web'} as const;
const qoder = {local:'profile',ssh:true} as const;
const clients = {
  pi:machine, dsh:machine, codex:machine, claude:machine, antigravity:machine,
  chatgpt:browser, gemini:browser, deepseek:{file:'web'}, 'doubao-web':{browser:true},
  workbuddy:desktop, qwenwork:desktop, dumate:desktop,
  'qoder-cli':qoder, 'qoder-app':qoder, 'qoder-cn-cli':qoder, 'qoder-cn-app':qoder,
  'doubao-work':{file:'transcript'}, 'doubao-cli':{file:'transcript'},
} as const satisfies Record<string,Capabilities>;

type Catalog=typeof clients;
type Client=keyof Catalog;
type Matching<T>={[K in Client]:Catalog[K] extends T ? K : never}[Client];
const ids=Object.keys(clients) as Client[];
export type HistoryClient=Harness|Client;
export type WebFileClient=Matching<{file:'web'}>;
export type WebClient=Matching<{browser:true}>;
export type SafariClient=Matching<{safari:true}>;
export type WebHistoryClient=WebClient|WebFileClient;
export type ProfileClient=Matching<{local:'profile'}>;
type TranscriptClient=Matching<{file:'transcript'}>;
export type TranscriptSelector=TranscriptClient|'doubao';
export type OfficeClient=ProfileClient|TranscriptClient;
type Reader=Matching<{local:'default'}>;
type RemoteReader=Matching<{ssh:true}>;

function capabilities(id:unknown):Capabilities|undefined{
  if(typeof id==='string' && Object.hasOwn(clients,id))return clients[id as Client];
}
export function isHistoryClient(id:unknown):id is HistoryClient{
  return isHarness(id) || !!capabilities(id);
}
export function acceptsTranscriptFile(id:unknown):id is TranscriptSelector{
  return id==='doubao' || capabilities(id)?.file==='transcript';
}
export function isOfficeClient(id:unknown):id is OfficeClient{
  return isProfileClient(id) || capabilities(id)?.file==='transcript';
}
export const qoderFamilies={qoder:['qoder-app','qoder-cn-app'],qodercli:['qoder-cli','qoder-cn-cli']} as const;
export const qoderProfiles=[...qoderFamilies.qoder,...qoderFamilies.qodercli];
export function isQoderProfile(id:unknown):id is typeof qoderProfiles[number]{
  return qoderProfiles.some(client=>client===id);
}
export function acceptsWebFile(id:unknown):id is WebFileClient{
  return capabilities(id)?.file==='web';
}
export function isProfileClient(id:unknown):id is ProfileClient{
  return capabilities(id)?.local==='profile';
}
export function isWebClient(id:unknown):id is WebClient{
  return capabilities(id)?.browser===true;
}
export function isSafariClient(id:unknown):id is SafariClient{
  return capabilities(id)?.safari===true;
}
// A stored web session can come from either acquisition method.
export function isWebHistoryClient(id:unknown):id is WebHistoryClient{
  return isWebClient(id) || acceptsWebFile(id);
}
export function isReader(id:unknown):id is Reader{
  return capabilities(id)?.local==='default';
}
export function isSSHReader(id:unknown):id is RemoteReader{
  return capabilities(id)?.ssh===true;
}
export const historyReaders=ids.filter(isReader);
export const profileReaders=ids.filter(isProfileClient);
export const sshProfileReaders=profileReaders.filter(isSSHReader);
export const localReaders=[...historyReaders,...profileReaders.filter(id=>!isQoderProfile(id)),
  ...Object.keys(qoderFamilies) as (keyof typeof qoderFamilies)[]];
export const webClients=ids.filter(isWebClient);
export const defaultWebClients=webClients;
export const webFileClients=ids.filter(acceptsWebFile);
export const webHistoryClients=ids.filter(isWebHistoryClient);

export function officeName(id:ProfileClient|keyof typeof qoderFamilies,chinese:boolean){
  return {workbuddy:'WorkBuddy',qwenwork:chinese?'千问办公':'QwenWork',dumate:chinese?'百度搭子':'DuMate',
    qoder:chinese?'Qoder 桌面':'Qoder Desktop',qodercli:'Qoder CLI',
    'qoder-cli':'Qoder CLI','qoder-app':'Qoder App','qoder-cn-cli':'Qoder CLI CN','qoder-cn-app':'Qoder CN App'}[id];
}

// A family selects multiple clients. It is never a stored session identity.
export const doubaoClients=['doubao-work','doubao-cli'] as const satisfies readonly OfficeClient[];
export type OfficeSelector=OfficeClient|'doubao';
export function isOfficeSelector(id:unknown):id is OfficeSelector{
  return id==='doubao' || isOfficeClient(id);
}
export function isHistorySelector(id:unknown):id is HistoryClient|'doubao'{
  return id==='doubao' || isHistoryClient(id);
}
