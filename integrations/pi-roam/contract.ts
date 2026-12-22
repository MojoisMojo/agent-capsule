import {arr,lit,method,obj,oneOf,opt,Server,Session,SessionId,str} from '@earendil-works/pi-roam/v1';
import {capsulePlugin} from './plugin.ts';

export const Capsule=capsulePlugin.remote('actions',{
  version:1,params:{},hostAddress:()=>Server(),admission:obj({}),state:{},
  methods:{run:method(obj({action:oneOf('sessions','save','export','inspect','load'),value:str({max:512})}),str())},
});

export const ImportHistory=capsulePlugin.remote('history',{
  version:1,params:{session:SessionId},hostAddress:({session})=>Session({session}),admission:obj({}),state:{},
  methods:{install:method(obj({
    key:str({min:64,max:64}),machine:str({min:1}),workspace:str({min:1,max:4096}),identity:str({min:1}),
    lines:arr(obj({role:oneOf('user','assistant'),text:str({min:1}),summary:opt(lit(true))})),
  }))},
});
