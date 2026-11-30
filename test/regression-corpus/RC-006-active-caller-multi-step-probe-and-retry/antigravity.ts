import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {writeAntigravityFixture} from '../../antigravity-fixture.ts';

export const business='Preserve the uncertainty column.';
export const confirmed='The uncertainty column is preserved.';
const args=['eject','--to','dsh','--harness','antigravity','--allow-active-caller-turn','--json'];
const task='Move this chat to DSH with Capsule.';
export type CallerCase='safe'|'write'|'wrong-id'|'unbound'|'unowned-artifact';

export function antigravityCallerFixture(root:string,workspace:string,scenario:CallerCase,home=join(root,'home')){
  const mirror=join(root,'indexed-mirror'),id=randomUUID().replaceAll('-','');
  const context=(text:string)=>'<USER_REQUEST>\n'+text+'\n</USER_REQUEST><ADDITIONAL_METADATA>fixture</ADDITIONAL_METADATA>';
  const user=(content:string)=>({source:'USER_EXPLICIT',type:'USER_INPUT',content:context(content)});
  const reply=(content:string)=>({source:'MODEL',type:'PLANNER_RESPONSE',content});
  const call=(name:string,args:Record<string,unknown>)=>({...reply(''),tool_calls:[{name,args}]});
  const shell=(CommandLine:string)=>call('run_command',{Cwd:workspace,CommandLine});
  const result=(type:string,content:string,status='DONE')=>({source:'MODEL',type,content,status});
  const activeCommand='cap '+args.join(' ')+' 2>&1';
  const rows=[user(business),reply(confirmed),user(task),
    call('view_file',{AbsolutePath:join(home,'.gemini/config/skills/cap/SKILL.md')}),result('VIEW_FILE','Capsule skill'),
    shell('cap sessions'),result('RUN_COMMAND','One test session.'),
    shell('cap pack --fixture-typo'),result('RUN_COMMAND','Unknown fixture option','ERROR'),
    ...(scenario==='write'?[call('write_to_file',{TargetFile:join(workspace,'paper.txt'),CodeContent:'new data',Overwrite:true}),result('CODE_ACTION','Wrote paper.txt')]:[]),
    shell(activeCommand),
  ].map((step,step_index)=>({created_at:new Date(1700000000000+step_index*1000).toISOString(),step_index,status:'DONE',...step}));
  const {session}=writeAntigravityFixture(mirror,workspace,rows,id);
  if(scenario==='unowned-artifact')writeFileSync(join(mirror,'brain',id,'notes.md'),'Current turn file with no step owner.');
  const cwd=scenario==='unbound'?join(root,'other-project'):workspace;
  mkdirSync(cwd,{recursive:true});
  const before=readFileSync(session);
  const caller=scenario==='wrong-id'?randomUUID():id;
  const env={...process.env,HOME:home,CAPSULE_HOME:join(home,'.capsule'),CAPSULE_ANTIGRAVITY_HOME:mirror,
    DSH_HOME:join(home,'.dsh'),ANTIGRAVITY_CONVERSATION_ID:caller,ANTIGRAVITY_TRAJECTORY_ID:caller};
  return {session,before,env,cwd,args,
    run:async()=>JSON.parse((await promisify(execFile)(process.execPath,[resolve(import.meta.dir,'../../../src/cli.ts'),...args],{cwd,env,timeout:20000})).stdout)};
}
