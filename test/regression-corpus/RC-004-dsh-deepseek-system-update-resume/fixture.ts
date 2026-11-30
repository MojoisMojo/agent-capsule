import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {codexId,codexRecord} from '../../../src/codex-rollout.ts';
import {chunkedCodexCalls} from '../RC-003-codex-js-repl-chunked-tool-output/fixture.ts';

export function writeComplexRollout(logs:string,cwd:string){
  mkdirSync(cwd);
  const row=codexRecord;
  const msg=(role:string,text:string)=>row('response_item',{type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text}]});
  const task=(type:string)=>row('event_msg',{type});
  const answer='已启动并打开原版控制台，本地页面正常。未启动测试任务。';
  const label='# Files mentioned by the user:\n## console.ts (/project/console.ts)\n\n启动控制台。';
  const rows=[row('session_meta',{id:codexId('desktop-messages'),cwd,timestamp:new Date().toISOString(),cli_version:'0.166.0-alpha.6',originator:'Codex Desktop',source:'vscode'}),
    row('turn_context',{cwd,model:'desktop-model'}), task('task_started'),
    msg('user','<environment_context><timezone>UTC</timezone><filesystem><workspace_roots><root>/project</root><root>/docs</root></workspace_roots></filesystem><subagents><agent name="editor"/></subagents></environment_context>'),
    msg('user',label),
    msg('user','<external_browser_tabs><in-app-browser-context source="ambient-ui-state">This block is automatically supplied ambient UI state.</in-app-browser-context></external_browser_tabs>'),
    msg('assistant','我先查看控制台状态。'),msg('developer','Changed source runtime policy.'),
    ...chunkedCodexCalls(),
    row('response_item',{type:'function_call',name:'spawn_agent',call_id:'source-agent',arguments:'{"message":"source-private investigation"}'}),
    row('response_item',{type:'function_call_output',call_id:'source-agent',output:JSON.stringify({state:'source-private worker metadata',agent_id:'source-worker'})}),
    msg('assistant',answer),task('task_complete'),task('task_started'),msg('user','测试运行了吗？'),msg('assistant','没有运行测试。'),task('task_complete')];
  writeFileSync(join(logs,'rollout-deepseek-fixture.jsonl'),rows.map(v=>JSON.stringify(v)+'\n').join(''));
  return answer;
}
