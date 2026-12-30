import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureSessionSpool } from '../src/adapter.ts';
import { convertSessionRows } from '../src/migration/conversion/stream.ts';

for (const harness of ['pi', 'dsh'] as const) {
  test(`standalone ${harness} capture restores model-visible content without a source checkout`, () => {
    const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'projector-'));
    try {
      const session = join(root, 'session.jsonl');
      const rows = [...convertSessionRows(
        { effectiveSystem: 'Preserve terminology.' },
        [{ role: 'user', content: 'Keep the schema stable.', timestamp: 0 }, {
          role: 'assistant', content: [{ type: 'text', text: 'Schema preserved.' }],
          api: 'openai-completions', provider: 'fixture', model: 'fixture', stopReason: 'stop', timestamp: 1,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        }], {}, harness, root, 'standalone', [],
      )];
      const bytes = rows.map(row => JSON.stringify(row) + '\n').join('');
      writeFileSync(session, bytes);
      const spool = captureSessionSpool(harness, undefined, session);
      try {
        expect(spool.harnessVersion).toBe(harness === 'pi' ? '1.5.2' : '0.2.2-rc.3');
        expect(readFileSync(spool.nativePath, 'utf8')).toBe(bytes);
        const messages = readFileSync(spool.messagesPath, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
        expect(messages.at(-1).content).toEqual([{ type: 'text', text: 'Schema preserved.' }]);
        expect(messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('Keep the schema stable.'))).toBe(true);
      } finally {
        rmSync(spool.directory, { recursive: true, force: true });
      }
      if (harness === 'pi') rows.pop();
      else rows[0].cwd = 'relative-directory';
      writeFileSync(session, rows.map(row => JSON.stringify(row) + '\n').join(''));
      if(harness==='pi'){
        const question=captureSessionSpool(harness,undefined,session);
        try{
          expect(JSON.parse(readFileSync(question.messagesPath,'utf8'))).toMatchObject({role:'user',content:'Keep the schema stable.'});
          expect(question.notes.join(' ')).toContain('last submitted question');
          expect(readFileSync(question.nativePath,'utf8')).not.toMatch(/Preserve terminology|Schema preserved/);
        }finally{rmSync(question.directory,{recursive:true,force:true});}
      }else expect(() => captureSessionSpool(harness, undefined, session)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test('bounded linear Pi capture matches the indexed projector byte for byte and delegates a late rewind', () => {
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'pi-linear-'));
  const session=join(root,'session.jsonl'), header={type:'session',version:3,id:'one',cwd:root};
  const user={role:'user',content:'fix it',timestamp:1};
  const assistant={role:'assistant',provider:'fixture',model:'demo',content:[{type:'text',text:'done'}]};
  const rows:any[]=[header];
  function append(type:string, fields:Record<string,unknown>) {
    rows.push({type,id:String(rows.length),parentId:rows.length===1 ? null : String(rows.length-1),...fields});
  }
  append('message',{message:{role:'system',content:'Rules',timestamp:0}});
  append('thinking_level_change',{thinkingLevel:'high'});
  append('model_change',{provider:'earlier',modelId:'previous'});
  append('custom_message',{customType:'note',content:'session rule',timestamp:1});
  append('message',{message:user});
  append('message',{message:{...assistant,content:[{type:'toolCall',id:'call',name:'read',arguments:{}}]}});
  append('message',{message:{role:'toolResult',toolCallId:'call',content:null}});
  append('message',{message:assistant});
  const write=()=>writeFileSync(session,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  function snapshot(leaf?:string) {
    const s=captureSessionSpool('pi',undefined,session,leaf);
    try {return {index:s.memory.index,bytes:[s.nativePath,s.messagesPath,s.headerPath,s.modelPath].map(p=>readFileSync(p,'utf8')),
      notes:s.notes,version:s.harnessVersion};}
    finally {rmSync(s.directory,{recursive:true,force:true});}
  }
  try {
    write();
    const linear=snapshot(),indexed=snapshot('8');
    expect(linear.index).toBe('bounded-linear');
    expect(indexed.index).toBe('disk-backed');
    expect(linear).toEqual({...indexed,index:'bounded-linear'});
    append('message',{message:{role:'assistant',content:23}});
    append('message',{parentId:'8',message:assistant});
    write();
    const rewind=snapshot();
    expect(rewind.index).toBe('disk-backed');
    expect(rewind.bytes[1]).not.toContain('"content":23');
    rows.push({...rows.at(-1),parentId:rows.at(-1).id});
    write();
    expect(()=>snapshot()).toThrow();
  } finally {rmSync(root,{recursive:true,force:true});}
});
