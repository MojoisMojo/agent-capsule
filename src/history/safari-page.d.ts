export type PageAction='sidebar'|'navigate'|'read';
export function pageScript(action:PageAction,id:string,site:string,key:string,url?:string):string;
export function pollScript(id:string):string;
