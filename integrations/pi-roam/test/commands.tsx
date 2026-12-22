import assert from 'node:assert/strict';
import {it} from 'node:test';
import {allow,BACKGROUND_CONTEXT as context,constant} from '@earendil-works/pi-roam/v1';
import {PiKeys} from '@earendil-works/pi-roam/v1/commands';
import {pageStandIns,type StandIn} from '@earendil-works/pi-roam/v1/testing/page';
import {waitFor} from '@testing-library/dom';
import {Capsule} from '../contract.ts';
import facet from '../web.tsx';

// Real page hooks, menu and RPC contract. Serve only keys and the Capsule
// action on the test server so a prompt or a model cannot handle the click.
for(const label of ['Sessions','Save','Export','Inspect','Load']){
  it('Capsule '+label+' sends one owner action',async()=>{
    Object.defineProperty(navigator,'platform',{value:'Win32',configurable:true});
    const calls:{action:string;value:string}[]=[];
    const server:StandIn={serve(host){
      host.serve(PiKeys,()=>({keys:constant({}),admin:constant({})}),{
        admit:(_params,principal)=>{
          assert.equal(principal.kind,'person');
          return constant(allow({person:principal.person}));
        },
      });
      host.serve(Capsule,()=>({run:async args=>{calls.push(args);return 'Receipt for '+label;}}),
        {admit:()=>constant(allow({}))});
    }};
    const page=await pageStandIns({
      builtIns:['commands','things','preferences'],serve:[server],
      facets:[{name:'agentcapsule.capsule',facet}],
    },context);
    try{
      page.render(<p/>);
      const name='Capsule '+label;
      const item=await waitFor(async()=>{
        if(!document.querySelector('[data-command-menu]'))await page.user.keyboard('{Control>}k{/Control}');
        const row=document.querySelector<HTMLElement>('[data-command-menu] [data-command-row="'+name+'"]');
        assert.ok(row);
        return row;
      });
      await page.user.click(item);
      const value=label==='Sessions'?'':'fixture';
      if(value)await page.user.type(await page.screen.findByRole('textbox'),value);
      await page.user.click(await page.screen.findByRole('button',{name}));
      await page.screen.findByText('Receipt for '+label);
      assert.deepEqual(calls,[{action:label.toLowerCase(),value}]);
      assert.deepEqual(page.errors,[]);
    }finally{await page.close(context);}
  });
}
