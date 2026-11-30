import {codexRecord} from '../../../src/codex-rollout.ts';
import {shellWord} from '../../../src/cli-paths.ts';

export function currentCaller(project:string, invocation:string) {
  return 'cd '+shellWord(project)+' && '+invocation+' 2>&1';
}
export function js(key:string, command:string) {
  return codexRecord('response_item',{type:'function_call',name:'js_repl',call_id:key,
    arguments:JSON.stringify({code:'text(await tools.exec_command({cmd:'+JSON.stringify(command)+'}));'})});
}
