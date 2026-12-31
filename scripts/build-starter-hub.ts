import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {workflows} from '../examples/starter-agents/workflows.ts';
import {codexRecord,codexId,codexTimestamp,codexTeachingMessages} from '../src/codex-rollout.ts';
import {legacyTemplate} from './legacy-template.ts';
import {buildHub} from '../src/transport/static-hub.ts';
import {Store} from '../src/store.ts';
import type {Image,RecordValue,TreeNode} from '../src/types.ts';

export function buildStarterImages(store: Store) {
  const tree = (entries:TreeNode['entries']) => store.putJson({kind:'tree',mode:0o755,entries});
  const dir = (name:string, id:string) => ({name,kind:'tree' as const,id});
  const file = (name:string, text:string) => ({name,kind:'file' as const,id:store.putJson({
    kind:'file',mode:0o644,chunks:[store.put(Buffer.from(text))],
  })});
  for (const workflow of workflows) {
    const {name,skill,description,procedure,turns,worksheet} = workflow;
    const instructions = '---\nname: '+skill+'\ndescription: '+description+'\n---\n\n'+procedure+'\n\nRecord the result using worksheet.md.\n';
    const skillDir = tree([file('SKILL.md',instructions),file('worksheet.md',worksheet)]);
    const workspace = tree([
      dir('.agents',tree([dir('skills',tree([dir(skill,skillDir)]))])),
      file('AGENTS.md',description+'\n\nUse the '+skill+' project skill and retain the review worksheet.\n'),
    ]);
    const cwd = '/agent-go/workspace';
    const rows:RecordValue[] = [codexRecord('session_meta',{id:codexId(name),cwd,timestamp:codexTimestamp,originator:'codex_exec',cli_version:'0.135.0',source:'exec'})];
    for (const [user,assistant] of turns) {
      rows.push(codexRecord('event_msg',{type:'task_started'}),
        codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:user}]}),
        codexRecord('event_msg',{type:'user_message',message:user,local_images:[]}),
        codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:assistant}]}),
        codexRecord('event_msg',{type:'task_complete',last_agent_message:assistant}));
    }
    const seed:Image = {kind:'image',version:1,harness:'codex',harnessVersion:'0.135.0',cwd,workspace,
      native:[store.put(Buffer.from(rows.map(r=>JSON.stringify(r)+'\n').join('')))],
      view:{header:store.putJson({}),model:store.putJson({}),messages:Array.from(codexTeachingMessages(rows),message=>store.putJson(message))},
      redactions:{count:0,excluded:[]},notes:['Authored public starter dialogue.']};
    legacyTemplate(store,store.putJson(seed),{ref:name,workspaceMode:'skeleton'});
  }
}

if (import.meta.main) {
  const temp = mkdtempSync(join(tmpdir(),'capsule-starters-'));
  try {
    const store = new Store(temp);
    buildStarterImages(store);
    console.log(JSON.stringify(await buildHub(store,resolve(process.argv[2] ?? 'test/fixtures/hub')),null,2));
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
