import {convertSessionRows} from './convert-stream.ts';
import type {Harness, RecordValue} from './types.ts';
import type {ConversionOptions} from './dialect-stream.ts';

/** Compatibility API for callers that explicitly request a complete native string. */
export function convertSession(context: RecordValue, model: RecordValue, target: Harness, cwd: string, sessionId: string, options: ConversionOptions = {}): {native: string; changes: string[]} {
  const {messages,...header}=context;
  const changes:string[]=[];
  let native='';
  for(const row of convertSessionRows(header,messages as RecordValue[],model,target,cwd,sessionId,changes,options)) {
    native+=JSON.stringify(row)+'\n';
  }
  return {native,changes};
}
