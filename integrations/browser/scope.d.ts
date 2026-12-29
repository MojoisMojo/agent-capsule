export type StorageLike={
  getItem:(key:string)=>string|null;
  setItem:(key:string,value:string)=>void;
  removeItem:(key:string)=>void;
};
export type Point={at:number;hashes:string[];revisions:Record<string,string>};
export type Item={url:string;revision?:string;title?:string};
export function checkpointKey(client:string,mode:string,range?:string):string;
export function checkpoint(key:string,storage?:StorageLike):Point|undefined;
export function savePartial(key:string,point:Point,storage?:StorageLike):boolean;
export function commitCheckpoint(key:string,point:Point,storage?:StorageLike):boolean;
export function scopeFilter(range:string,now:number,previous?:Point,full?:Point,partial?:Point):{
  point:Point;
  skip:(item:Item)=>Promise<boolean>;
  select:(data:Record<string,unknown>,item:Item)=>Promise<Record<string,unknown>|undefined>;
  counts:{unchanged:number;outside:number;undated:number};
};
