import type {StorageLike} from './scope.js';
export function cooldown(client:string,now?:number,storage?:StorageLike):{error:'rateLimited';until:number}|undefined;
