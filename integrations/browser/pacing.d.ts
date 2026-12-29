import type {StorageLike} from './scope.js';
export function sitePace(storage?:StorageLike):{
  readyAt():number;
  record(start:number,end:number,ok:boolean):void;
  retry(client:string,block:{clock?:string;until?:number},now?:number):number|undefined;
};
export function waitUntil(until:number,signal:AbortSignal):Promise<void>;
