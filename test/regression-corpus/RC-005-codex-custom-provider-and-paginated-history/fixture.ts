import {randomUUID} from 'node:crypto';
import {codexRecord} from '../../../src/codex-rollout.ts';
import type {RecordValue} from '../../../src/types.ts';

export const turns = [
  ['Where is the input table?', 'The input table is in data.csv.'],
  ['What did we check?', 'We checked the uncertainty column.'],
  ['Which file is ready?', 'The revised abstract is ready.'],
];

export function paginatedRollout(cwd:string):RecordValue[] {
  const id=randomUUID();
  const rows=[codexRecord('session_meta',{id,cwd,timestamp:new Date().toISOString(),
    cli_version:'0.166.0-alpha.6',originator:'Codex Desktop',source:'vscode',
    model_provider:'original-provider',history_mode:'paginated'})];
  for (const [question,answer] of turns) {
    const turn=randomUUID();
    const event=(payload:RecordValue)=>codexRecord('event_msg',payload);
    rows.push(event({type:'task_started',turn_id:turn}));
    for(const [role,text] of [['user',question],['assistant',answer]]) {
      const human=role==='user';
      rows.push(codexRecord('response_item',{type:'message',role,
        content:[{type:human?'input_text':'output_text',text}]}));
      // Emulate a paginated Desktop that persisted the item, without its
      // legacy event. The old receiver listed this conversation with no body.
      rows.push(event({type:'item_completed',thread_id:id,turn_id:turn,item:{
        type:human?'UserMessage':'AgentMessage',id:randomUUID(),
        content:[human?{type:'text',text,text_elements:[]}:{type:'Text',text}],
      }}));
    }
    rows.push(event({type:'task_complete',turn_id:turn,last_agent_message:answer}));
  }
  return rows;
}

export const customReceiverConfig=[
  'model_provider = "vault-provider"',
  'model = "capsule-fixture"',
  '[model_providers.vault-provider]',
  'name = "Isolated corpus reader"',
  'base_url = "http://127.0.0.1:1/v1"',
  'wire_api = "responses"',
  'requires_openai_auth = false',
  '',
].join('\n');
