import {allow,constant,defineFacet,deny,until} from '@earendil-works/pi-roam/v1';
import {conversationId} from '@earendil-works/pi-roam/v1/harness';
import {ROOT_MAIN} from '@earendil-works/pi-roam/v1/sessions';
import {InboxDoc,LiveDoc} from '@earendil-works/pi-roam/v1/worker';
import {SessionHarness,SessionSettings} from '@earendil-works/pi-roam/v1/worker/harness';
import {ImportHistory} from './contract.ts';
import {appendHistory} from './history.ts';
import {folderIdentity} from './inbox.ts';

export default defineFacet(host=>{
  host.serve(ImportHistory,(_params,_principal,_admitted,self)=>{
    const harness=self.registry(SessionHarness),settings=self.registry(SessionSettings);
    return {
      async install({key,workspace,machine,identity,lines},ctx){
        const open=(await until(harness,value=>value!==undefined,ctx))!;
        await open.ready(ctx);
        const location=await open.location(ROOT_MAIN,ctx);
        if(!location || location.machine!==machine || location.folder!==workspace)
          throw new Error('Pi Roam location changed');
        const conversation=await open.durable.conversation(conversationId(ROOT_MAIN),ctx);
        if(!conversation)throw new Error('Missing root conversation');
        const id=conversation.id;
        await conversation.commit(async tx=>{
          function checkBinding(){
            const current=settings.value,actual=open!.locations.value[ROOT_MAIN];
            if(open!.closing || !current?.known || current.ended || current.main!==ROOT_MAIN ||
              actual?.machine!==machine || actual.folder!==workspace || folderIdentity(workspace)!==identity)
              throw new Error('Pi Roam session changed');
          }
          checkBinding();
          await appendHistory({
            first:async()=> (await tx.scanEntries({conversationId:id,order:'ascending'},1)).items[0],
            idle:async()=>{
              const live=await tx.doc(LiveDoc,id),inbox=await tx.doc(InboxDoc,id);
              const tasks=await tx.scanTasks({},1);
              return !tasks.items.length && !open.active.value && !live.run && !live.generation && !live.runFailure && !live.tools && !live.nestedTools &&
                !live.compactions && !inbox.items.length;
            },
            append:async entry=>{await tx.appendEntry(id,entry);},
          },key,lines);
          checkBinding();
        },ctx);
        return null;
      },
    };
  },{admit:(_params,principal)=>constant(principal.kind==='server'?allow({}):deny('Only the Capsule server may import history'))});
});
