import {expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {checkAmbient, checkHost} from '../scripts/check-session-format-docs.ts';
import {projectionSources} from '../src/projection-sources.ts';

const read = (file:string)=>readFileSync(new URL('../'+file, import.meta.url),'utf8');

test('a stale runtime pin, wire version or tool roster fails format verification', ()=>{
  const pi = read('docs/session-formats/pi.md');
  expect(()=>checkHost('pi',pi)).not.toThrow();
  expect(()=>checkHost('pi',pi.replace(projectionSources.pi.revision,'old'))).toThrow('stale analyzed version');
  expect(()=>checkHost('pi',pi.replace('JSONL v3','JSONL v4'))).toThrow('native session header');
  expect(()=>checkHost('pi',pi.replace('Tool roster: `bash`','Tool roster: `shell`'))).toThrow('tool roster');
});

test('CRLF preserves format metadata and the generated DSH signature table',()=>{
  const doc=read('docs/session-formats/deepseek-harness.md').replace(/\r?\n/g,'\r\n');
  expect(()=>checkHost('dsh',doc)).not.toThrow();
  expect(()=>checkHost('dsh',doc.replace('Registered name','Changed name'))).toThrow('Stale DSH tool signatures');
});

test('a stale ambient name cannot pass through documentation alone', ()=>{
  const index = read('docs/session-formats/README.md');
  const parser = read('src/desktop-text.ts');
  expect(()=>checkAmbient(index,parser)).not.toThrow();
  expect(()=>checkAmbient(index.replace('`environment_context`','`environment_stale`'),parser)).toThrow('Ambient catalog');
});
