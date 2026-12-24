import {channel} from 'node:diagnostics_channel';

// Local observations only. Neither the SSH protocol nor stored images contain
// callbacks, file names or terminal output. Only the CLI subscribes by default.
export const progressChannel=channel('agent-capsule.progress');
const stages=['scan','select','capture','messages','workspace','git','resources','verify','export','import',
  'restore','convert','write','publish','index','register','connect','send','receive','remote','download'] as const;
export type Stage=typeof stages[number];
const stageSet:ReadonlySet<unknown>=new Set(stages);
export const isStage=(value:unknown):value is Stage=>stageSet.has(value);
export interface ProgressEvent {stage:Stage;count?:number;bytes?:number;total?:number}

export function progress(stage:Stage,count?:number,bytes?:number,total?:number){
  if(progressChannel.hasSubscribers)progressChannel.publish({stage,count,bytes,total});
}

// A synchronous hash or file walk can block timer callbacks for seconds.
export function progressTick(){
  if(progressChannel.hasSubscribers)progressChannel.publish(undefined);
}
