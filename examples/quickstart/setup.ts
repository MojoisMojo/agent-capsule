// Materialize a small, closed Codex 0.135.0 rollout without starting a model.
import {mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const destination = process.argv[2];
if (!destination) throw new Error('Usage: bun examples/quickstart/setup.ts EMPTY_DIRECTORY');
const root = resolve(destination);
const project = join(root, 'project');
const paper = join(root, 'paper');
mkdirSync(project, {mode:0o700});
mkdirSync(paper, {mode:0o700});

const timestamp = '2025-01-01T00:00:00.000Z';
const user = 'Review the evidence before editing the conclusion.';
const reply = 'I will check the evidence first.';
const rows = [
  {type:'session_meta', payload:{
    id:'1edcb87b-63a7-418e-9262-a4b9ef1cecc9', timestamp, cwd:project,
    originator:'codex_exec', cli_version:'0.135.0', source:'exec',
  }},
  {type:'event_msg', payload:{type:'task_started'}},
  {type:'response_item', payload:{type:'message',role:'user',content:[{type:'input_text',text:user}]}},
  {type:'event_msg', payload:{type:'user_message',message:user,local_images:[]}},
  {type:'response_item', payload:{type:'message',role:'assistant',content:[{type:'output_text',text:reply}]}},
  {type:'event_msg', payload:{type:'task_complete',last_agent_message:reply}},
];
const put = (file:string, data:string) => writeFileSync(file,data,{flag:'wx',mode:0o600});
put(join(root,'rollout.jsonl'), rows.map(row=>JSON.stringify({timestamp,...row})+'\n').join(''));
put(join(project,'AGENTS.md'), 'Check the evidence before editing the conclusion.\n');
put(join(project,'mentor-private.txt'), 'Private working notes for the quickstart.\n');
put(join(paper,'draft.md'), '# Field report\n\nThe original student manuscript.\n');
