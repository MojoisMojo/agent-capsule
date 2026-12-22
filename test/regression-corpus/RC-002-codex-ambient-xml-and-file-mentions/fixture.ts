import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {writeJsonRows} from '../../../src/session-io.ts';
import {writeAntigravityFixture} from '../../antigravity-fixture.ts';
import type {Harness,NativeReceiverHarness} from '../../../src/harnesses/catalog.ts';
import type {RecordValue} from '../../../src/types.ts';

export const shellName:Record<NativeReceiverHarness,string> = {codex:'exec_command', dsh:'bash', pi:'bash', claude:'Bash'};
export const question = '启动控制台。';
export const answer = '已启动并打开原版控制台，本地页面正常。未启动测试任务。';
export const followup = '请保留示例占位符 <API_TOKEN>。';
export const finalAnswer = '示例占位符已保留。';
export const ambient = '<environment_context><workspace_roots>one,two</workspace_roots><subagents>ready</subagents></environment_context>';
export const resultText = 'console ready';
export const toolId = 'call_console';

export function sourceNative(host: Harness, cwd: string): RecordValue[] {
  // Raw native rows are frozen independently of the production reader/writer.
  const template=readFileSync(join(import.meta.dir,'native',host+'.jsonl'),'utf8');
  return template.trimEnd().split('\n').map(line=>JSON.parse(line,(_key,value)=>
    value==='/fixture/workspace' ? cwd : value) as RecordValue);
}

export function writeNativeFixture(host:Harness,root:string,cwd:string):string {
  const rows=sourceNative(host,cwd);
  if(host==='antigravity')return writeAntigravityFixture(join(root,host),cwd,rows).session;
  const path=join(root,host==='dsh'?'session.v4.jsonl':'session.jsonl');
  writeJsonRows(path,rows);
  return path;
}
