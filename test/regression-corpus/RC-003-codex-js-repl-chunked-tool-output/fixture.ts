import {codexRecord as row} from '../../../src/codex-rollout.ts';

export function chunkedCodexCalls() {
  return [
    row('response_item',{type:'custom_tool_call',name:'exec',call_id:'shell-probe',input:'text(await tools.exec_command({cmd:"pwd",max_output_tokens:300}));'}),
    row('response_item',{type:'custom_tool_call_output',call_id:'shell-probe',output:'Script completed\nOutput:\n'+
      JSON.stringify({chunk_id:'f1',wall_time_seconds:0.01,original_token_count:2,output:'console-online\n'})+'\n'+
      JSON.stringify({chunk_id:'f2',exit_code:0,output:'local-status-ok\n'})}),
    row('response_item',{type:'function_call',name:'js_repl',call_id:'follow-shell',
      // This fixture carries the entire result frame. Printing shell.output
      // instead would forward arbitrary child stdout without the envelope.
      arguments:JSON.stringify({code:'const shell = await tools.exec_command({cmd:"pwd"}); nodeRepl.write(shell);'})}),
    row('response_item',{type:'function_call_output',call_id:'follow-shell',output:JSON.stringify({chunk_id:'f3',exit_code:0,output:'verified-path'})}),
  ];
}
