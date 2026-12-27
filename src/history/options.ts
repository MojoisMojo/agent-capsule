import {isHarness,type Harness} from '../harnesses/catalog.ts';

export type HistoryClient=Harness|'chatgpt'|'gemini';
export function isHistoryClient(value:unknown):value is HistoryClient{
  return isHarness(value) || value==='chatgpt' || value==='gemini';
}

// Keep terminal and chat lookup separate from collection: lookup never
// takes a connection option or falls back to opening an SSH connection.
export const lookupStrings=['year','since','until','role','source','project','offset'] as const;
export const historyFlags=[...lookupStrings,'limit','harness','session','include-internal','status'];
