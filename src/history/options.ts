import {isHarness,type Harness} from '../harnesses/catalog.ts';

export const doubaoClients=['doubao-work','doubao-cli'] as const;
export const officeClients=['workbuddy','qwenwork',...doubaoClients,'dumate'] as const;
export type OfficeClient=typeof officeClients[number];
export function isOfficeClient(value:unknown):value is OfficeClient{
  return officeClients.some(name=>name===value);
}

// The family is a selector only. Persisted rows keep their original client
// so a web/desktop conversation and a CLI session never share an identity.
export type OfficeSelector=OfficeClient|'doubao';
export function isOfficeSelector(value:unknown):value is OfficeSelector{
  return value==='doubao' || isOfficeClient(value);
}

export type HistoryClient=OfficeClient|Harness|'chatgpt'|'gemini';
export function isHistoryClient(value:unknown):value is HistoryClient{
  return isOfficeClient(value) || isHarness(value) || value==='chatgpt' || value==='gemini';
}

export function isHistorySelector(value:unknown):value is HistoryClient|'doubao'{
  return value==='doubao' || isHistoryClient(value);
}

// Keep terminal and chat lookup separate from collection: lookup never
// takes a connection option or falls back to opening an SSH connection.
export const lookupStrings=['since','until','role','source','project','offset'] as const;
export const historyFlags=[...lookupStrings,'limit','harness','session','include-internal','status'];
