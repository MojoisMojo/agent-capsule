import {defineFacet,Translations} from '@earendil-works/pi-roam/v1';
import {command,pageHold,useAction,useCommand,useHeld} from '@earendil-works/pi-roam/v1/web';
import {useState} from 'react';
import {Capsule} from './contract.ts';
import {capsulePlugin} from './plugin.ts';

const labels={
  sessions:'Capsule Sessions',save:'Capsule Save',export:'Capsule Export',inspect:'Capsule Inspect',load:'Capsule Load',
};
const messages=capsulePlugin.messages({en:labels});
type Action=keyof typeof labels;
const read=[] as const;

function Panel({action}:{action:Action}){
  const hold=useHeld(Capsule,{},read);
  const held=hold.kind==='ready'?hold.held:undefined;
  const run=useAction(held);
  const [value,setValue]=useState('');
  const [receipt,setReceipt]=useState('');
  if(!held)return <p>{hold.kind==='loading'?'Opening Capsule…':'Capsule requires a Pi owner.'}</p>;
  return <form onSubmit={event=>{
    event.preventDefault();
    void run.run(ctx=>held.plain.run({action,value},ctx)).then(result=>{
      if(result.kind==='done')setReceipt(result.value);
    });
  }}>
    {action!=='sessions' && <label>{action==='save'?'Session ID from Capsule Sessions':'Local Capsule name or image ID'}
      <input required maxLength={512} value={value} onChange={event=>setValue(event.target.value)}/></label>}
    <button type="submit" disabled={run.pending}>{labels[action]}</button>
    <pre role="status" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{run.error??receipt}</pre>
  </form>;
}

export default defineFacet((_host,self)=>{
  self.contribute(Translations,messages.translations);
  for(const action of Object.keys(labels) as Action[]){
    const item={id:capsulePlugin.id(action),title:messages.message(action)};
    command(self,item);
    pageHold(self,function CapsuleCommand(){
      useCommand(item,()=>({page:<Panel action={action}/>}));
      return null;
    });
  }
});
