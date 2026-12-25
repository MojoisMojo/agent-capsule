import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {jsonLines} from '../../session-io.ts';
import {storeSessionRows} from '../../native-objects.ts';
import type {Image,RecordValue} from '../../types.ts';
import type {Store} from '../../store.ts';
import {check,object} from './durable.ts';

export function roamHeader(locator:string,historyOnly:boolean){
  return {type:'pi-roam',version:1,id:createHash('sha256').update(locator).digest('hex'),historyOnly};
}

const invalid='invalid text archive';
export function roamSourceId(first:RecordValue,header:RecordValue){
  check(first.type==='pi-roam' && first.version===1 && typeof first.id==='string' && /^[0-9a-f]{64}$/.test(first.id) &&
    typeof first.historyOnly==='boolean' && Object.keys(first).length===4 && isDeepStrictEqual(first,header.capsulePiRoam),invalid);
  check(Object.keys(header).every(key=>key==='capsulePiRoam' || key==='agentGoEnvironment'),invalid);
  if(header.agentGoEnvironment!==undefined){
    const env=object(header.agentGoEnvironment);
    check(env.version===1 && (env.home===undefined || !first.historyOnly && typeof env.home==='string') &&
      Object.keys(env).every(key=>key==='version' || key==='home'),invalid);
  }
  return first.id;
}

// The portable stream is a strict allowlist. Verify it against the actual
// view consumed by receivers, including the summary's display disposition.
export function validateRoam(bytes:Iterable<Uint8Array>,continuation:boolean,archive?:{store:Pick<Store,'json'>;image:Image}){
  check(!continuation,invalid);
  const rows=jsonLines(bytes);
  const first=object(rows.next().value);
  const image=archive?.image;
  roamSourceId(first,archive?archive.store.json(archive.image.view.header):{capsulePiRoam:first});
  if(archive && image){
    check(image.content?.chat==='text' && !image.artifacts && !image.nativeExtensions && !image.view.hiddenUserRows &&
      !image.leafId && !image.parent && isDeepStrictEqual(archive.store.json(image.view.model),{}),invalid);
    if(first.historyOnly)check(image.workspaceMode==='none' && image.content.skills==='none' && !image.resources &&
      !image.git && !image.gitState && !image.externalServices && !image.globalSkills && !image.resourceRoot &&
      isDeepStrictEqual(archive.store.json(image.workspace),{kind:'tree',entries:[]}),invalid);
  }
  let count=0,answered=false,summary=false;
  for(const value of rows){
    const row=object(value);
    const {capsuleCompactionContext,...wire}=row;
    check((wire.role==='user'||count>0 && wire.role==='assistant') && Object.keys(wire).length===2 &&
      Array.isArray(wire.content) && wire.content.length && wire.content.every(part=>{
        const block=object(part);
        return block.type==='text' && typeof block.text==='string' && block.text.trim() && Object.keys(block).length===2;
      }),invalid);
    if(capsuleCompactionContext!==undefined){
      check(!count && capsuleCompactionContext===true,invalid);
      summary=true;
    }
    if(archive && image)check(count<image.view.messages.length &&
      isDeepStrictEqual(wire,archive.store.json(image.view.messages[count])),invalid);
    answered=wire.role==='assistant';
    count++;
  }
  check(answered && (!image || image.view.messages.length===count &&
    isDeepStrictEqual(image.view.summaryRows??[],summary?[0]:[])),invalid);
}

export function selectRoamText(store:Store,image:Image,ranges:{first:number;last:number}[],protectText?:(text:string)=>string):Image {
  check(image.content?.chat==='text','only -c text is supported');
  if(!ranges.length && !protectText)return image;
  const header=store.json<RecordValue>(image.view.header);
  const messages:string[]=[];
  let turn=0,answered=false;
  const selected=(n:number)=>!ranges.length || ranges.some(range=>n>=range.first && n<=range.last);
  const summary=image.view.summaryRows?.includes(0) && selected(1);
  function* rows(){
    yield header.capsulePiRoam;
    for(const [i,key] of image.view.messages.entries()){
      const row=store.json<RecordValue>(key);
      const context=i===0 && image.view.summaryRows?.includes(i);
      if(!context && row.role==='user')turn++;
      if(!selected(context?1:turn))continue;
      if(protectText)for(const block of row.content as RecordValue[])block.text=protectText(String(block.text));
      messages.push(protectText?store.putJson(row):key);
      answered=row.role==='assistant';
      yield context?{...row,capsuleCompactionContext:true}:row;
    }
  }
  const native=storeSessionRows(store,rows());
  check(!ranges.some(range=>range.last>turn),'turn selection outside the conversation');
  check(answered,'selected turns end without an answer');
  return {...image,native,view:{...image.view,messages,summaryRows:summary?[0]:undefined}};
}
