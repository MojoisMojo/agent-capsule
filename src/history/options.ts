import {isHarness,type Harness} from '../harnesses/catalog.ts';

export const officeClients=['workbuddy','qwenwork','doubao-work','doubao-cli','dumate'] as const;
export type OfficeClient=typeof officeClients[number];
export function isOfficeClient(value:unknown):value is OfficeClient{
  return officeClients.some(name=>name===value);
}

export type HistoryClient=OfficeClient|Harness|'chatgpt'|'gemini';
export function isHistoryClient(value:unknown):value is HistoryClient{
  return isOfficeClient(value) || isHarness(value) || value==='chatgpt' || value==='gemini';
}

// Keep terminal and chat lookup separate from collection: lookup never
// takes a connection option or falls back to opening an SSH connection.
export const lookupStrings=['year','since','until','role','source','project','offset'] as const;
export const historyFlags=[...lookupStrings,'limit','harness','session','include-internal','status'];
