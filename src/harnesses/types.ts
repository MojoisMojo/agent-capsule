import type {ToolDialect} from './tool-catalog.ts';
import type {SourceStamp} from '../session-io.ts';
import type {CallerCapture} from '../sessions/caller/checkpoint.ts';
import type {ConversionOptions} from '../migration/conversion/dialect.ts';
import type {CaptureSpool} from '../sessions/spool.ts';
import type {DiscoveredSession} from '../session-discovery.ts';
import type {RecordValue} from '../types.ts';
import type {Harness,ReceiverHarness} from './catalog.ts';

export interface ProjectionInput {
  messages:Iterable<RecordValue>;
  model:RecordValue;
  cwd:string;
  sessionId:string;
  changes:string[];
  options:ConversionOptions;
  crossHarness:boolean;
}

export interface ReceiverLocation {
  cwd:string;
  sessionId:string;
  timestamp:unknown;
}

export interface NativeReplay {
  // Each pass starts at the original header, including the seeded DSH scan.
  rows():Iterable<RecordValue>;
  header:RecordValue;
  imageId:string;
  leafId?:string;
  sourceId:string;
  sessionId:string;
}

export interface NativeReceiver {
  // A projection-only receiver also uses the View for same-host transfers.
  replay:((input:NativeReplay)=>Iterable<RecordValue>)|null;
  project(input:ProjectionInput):Iterable<RecordValue>;
  sessionPath(location:ReceiverLocation):string;
  desktop:{kind:'plugin'}|{kind:'pi-roam'}|{kind:'file';path(location:ReceiverLocation & {timestamp:string}):string};
  newId():string;
  useId(source:string):string;
}

export interface NativePrefix {path:string;count:number;sourceStamp:SourceStamp;lineage?:import('../codex-lineage.ts').CodexLineage}

// A database can contain many independently changing conversations.
export interface SessionRecord {
  harness:Harness;id:string;revision:string;
  historyOnly?:boolean;
  bridge?:import('./t3code/bridge.ts').NativeBridge;
}
export interface IndexedSession {session:string;record:SessionRecord;modified:number}

export type SessionFiles=(home:string,includeSkipped:boolean,context?:{
  env:NodeJS.ProcessEnv;
  userHome:string;
  workspace:string;
  explicit?:boolean;
  historyError?:(error:unknown)=>void;
})=>Iterable<string|IndexedSession>;

export interface ParseInput {
  record?:SessionRecord;
  checkpoint?:NativePrefix;
  session:string;
  directory:string;
  original:string;
  leafId?:string;
  runtime?:string;
}

export interface NativeCaller {
  nativeId(env:NodeJS.ProcessEnv):string|undefined;
  fileId(path:string):string|undefined;
  validId?(id:string):boolean;
  header(row:RecordValue,file:string):{id:unknown;cwd:string;roots?:unknown}|undefined;
  inspect(path:string,caller:CallerCapture):{open:boolean;pendingCallId?:string;ambiguous:boolean};
  checkpoint(source:string,directory:string,caller:CallerCapture):string|NativePrefix;
}

export interface NativeAdmission {
  admission:'segment'|'stream';
  validateSegment(bytes:Iterable<Uint8Array>,continuation:boolean):void;
}

export interface HarnessAdapter<H extends Harness=Harness> extends NativeAdmission {
  id:H;
  dialect:ToolDialect;
  visibleMessages(rows:Iterable<RecordValue>):Iterable<RecordValue>;
  files:SessionFiles;
  discover(session:string,workspace:string|undefined,roots:Set<string>,includeSkipped:boolean,indexed?:IndexedSession):Promise<DiscoveredSession|undefined>;
  assertRecord?(session:string,record:SessionRecord):void;
  parse(input:ParseInput):CaptureSpool;
  // A host can move a session to another backend without changing the old file.
  assertSourceCurrent?(session:string,id?:string):void;
  captureFiles:'single-log'|'sidecars';
  // Bind native workspace/identity to the capture even if a host supplies its own prompt view.
  nativeHeader?(header:RecordValue,workspace:string):RecordValue;
  sourceId(first:RecordValue,header:RecordValue):string;
  caller:NativeCaller|null;
  receiver:H extends 't3code'?{via:typeof import('./t3code/target.ts').t3Provider}:H extends ReceiverHarness?NativeReceiver:null;
}
