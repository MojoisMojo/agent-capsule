import {realpathSync} from 'node:fs';
import {contribute,defineFacet,sessionOf,until,type SessionId} from '@earendil-works/pi-roam/v1';
import {ThisDevice,type MachineId} from '@earendil-works/pi-roam/v1/environments';
import {admitOwner,makeWorkspace,OneThing,ServerRuntime,Things} from '@earendil-works/pi-roam/v1/server';
import {SessionWorkspace} from '@earendil-works/pi-roam/v1/sessions';
import {runAction} from './actions.ts';
import {Capsule,ImportHistory} from './contract.ts';
import {home} from './home.ts';
import {inbox,listen} from './inbox.ts';
import {capsulePlugin} from './plugin.ts';

export default defineFacet(host=>{
  host.serve(Capsule,(_params,_principal,_admitted,self)=>{
    const runtime=self.registry(ServerRuntime);
    return {run:({action,value},ctx)=>runAction(runtime.value.dataDir,action,value,ctx.abortSignal)};
  },{admit:admitOwner});

  contribute(host,capsulePlugin.id('receiver'),self=>{
    const runtime=self.registry(ServerRuntime);
    const device=self.get(OneThing,{kind:ThisDevice.name});
    const things=self.get(Things,{});
    self.onLive(async ctx=>{
      const server=runtime.value;
      const queue=inbox(home,realpathSync(server.dataDir));
      const machine=async()=>await until(device.thing,value=>value!=='',ctx) as MachineId;
      await listen(queue,{
        async create(job){
          const workspace=await things.pi({},ctx),person=await things.owner({},ctx);
          const location={machine:await machine(),folder:job.workspace};
          const made=await makeWorkspace(things,SessionWorkspace,{
            workspace,name:'Capsule '+job.key.slice(0,12),by:{kind:'person',person},
            input:{shared:false,location:{kind:'folder',location}},
          },ctx);
          return sessionOf(made.workspace);
        },
        async commit(sessionId,{key,lines,workspace,identity}){
          const local=await machine();
          await server.host.root(async root=>{
            const worker=await root.get(ImportHistory,{session:sessionId as SessionId});
            await worker.install({key,lines,workspace,identity,machine:local},root);
          },ctx);
        },
      },ctx.abortSignal!);
    });
  });
});
