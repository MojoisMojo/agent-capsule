import {readFileSync} from 'node:fs';
import {expect,test} from 'bun:test';
import {checkFourHostCoding} from '../benchmark/capabilities/four-harness-check.ts';

const proof=()=>JSON.parse(readFileSync(new URL('../benchmark/capabilities/four-harness-coding.json',import.meta.url),'utf8'));

test('four-host coding counts only independent native case routes and their measured provider class',()=>{
  const data=proof();checkFourHostCoding(data);
  const corrupt=[
    (p:any)=>{p.replay.cases[0].routes.pop();},
    (p:any)=>{const rows=p.replay.cases[0].routes;rows[1]=rows[0];},
    (p:any)=>{const row=p.replay.cases[0].routes.find((r:any)=>r.to==='claude');delete row.officialProcess;},
    (p:any)=>{p.live.cases[0].routes[0].to='claude';},
    (p:any)=>{p.live.anthropicPaid=true;},
    (p:any)=>{p.replay.externalCalls=1;},
    (p:any)=>{p.failover.tasks.pi.statuses=['completed','completed'];},
    (p:any)=>{p.relay[1].host='claude';},
    (p:any)=>{p.protocolStatuses=[200,200,200,200];},
  ];
  for(const change of corrupt){
    const sample=structuredClone(data);change(sample);expect(()=>checkFourHostCoding(sample)).toThrow();
  }
});
