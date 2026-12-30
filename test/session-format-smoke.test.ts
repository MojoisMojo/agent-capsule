import {expect, test} from 'bun:test';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBundle, unbundle} from '../src/bundle.ts';
import {rewriteClaudeArchive} from '../src/claude-transcript.ts';
import {registeredHarnesses} from '../src/harnesses/catalog.ts';
import {save, load} from '../src/image.ts';
import {rowsFromFile, writeJsonRows} from '../src/session-io.ts';
import {Store} from '../src/store.ts';
import type {FileNode, Image, RecordValue, TreeNode} from '../src/types.ts';
import {sourceNative, finalAnswer, question, resultText, shellName} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {validateNativeStream} from '../src/harnesses/formats.ts';
import {t3Input} from './t3code-fixture.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

// These examples require lossless native JSONL. The Chord example and
// text-only archive have a separate round trip in pi-roam.test.ts.
const logs=registeredHarnesses.filter(host=>host!=='pi-roam');
type LogHost=typeof logs[number];
const pages = {pi:'pi', codex:'codex', claude:'claude-code', dsh:'deepseek-harness', antigravity:'antigravity',t3code:'t3code'} satisfies Record<LogHost,string>;

// Section 2 shows a native prefix or a user record. Complete that literal
// example with a frozen, host-specific transcript that includes a shell call.
function completeExample(host:LogHost, cwd:string):RecordValue[] {
  const doc = readFileSync(join(import.meta.dir,'../docs/session-formats',pages[host]+'.md'),'utf8');
  const block = /^## 2\.[^\n]*\n([\s\S]*?)(?=^## 3\.)/m.exec(doc)?.[1];
  const lines = /^`{3}jsonl?\r?\n([\s\S]*?)\r?\n`{3}$/m.exec(block??'')?.[1];
  if (!lines) throw new Error('Missing native example in '+pages[host]);
  const example:RecordValue[] = lines.split('\n').map(line=>JSON.parse(line,(_key,v)=>v==='/work/demo'?cwd:v));
  if(host==='t3code')return example;
  const rows = sourceNative(host,cwd);
  switch (host) {
    case 'dsh': return [...example,...rows.slice(3)];
    case 'pi':
      return [...example,...rows.slice(2).map(row=>row.parentId===rows[1].id?{...row,parentId:example[1].id}:row)];
    case 'claude':
      // A content edit changes both the wire-message digest and the request
      // digest. Verify the frozen archive before rebinding either reference.
      return [...rewriteClaudeArchive(rows,row=>{
        if(row.uuid===rows[0].uuid) return example[0];
        row.sessionId=example[0].sessionId;
        if(row.parentUuid===rows[0].uuid) row.parentUuid=example[0].uuid;
        return row;
      })];
    case 'antigravity': return [...example,...rows.slice(1)];
    case 'codex': return [rows[0],...example,...rows.slice(1)];
  }
}

// Independent reader for small test bundles. A coordinated writer/reader
// change must still satisfy the published magic, byte counts, order and hashes.
function readWire(file:string) {
  const bytes=readFileSync(file);
  expect(bytes.subarray(0,8).toString('ascii')).toBe('CAPSULE1');
  let at=8;
  function frame() {
    const size=bytes.readUInt32BE(at); at+=4;
    expect(size).toBeLessThanOrEqual(128*1024);
    const chunk=bytes.subarray(at,at+size); at+=size;
    expect(chunk.length).toBe(size);
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(chunk));
  }
  const header=frame(), objects=new Map<string,Buffer>();
  let previous='';
  for(let n=0;n<header.objects;n++) {
    const {op,id,size}=frame();
    expect(op).toBe('object');
    expect(id>previous).toBe(true); previous=id;
    const payload=bytes.subarray(at,at+size); at+=size;
    expect(payload.length).toBe(size);
    expect(createHash('sha256').update(payload).digest('hex')).toBe(id);
    objects.set(id,payload);
  }
  expect(at).toBe(bytes.length);
  expect(header).toEqual({version:1,image:header.image,base:null,objects:objects.size});
  return {image:header.image as string,objects};
}

for (const host of logs) {
  test(host+' documented example survives native capture, offline distribution and receiver projection',async()=>{
    const root=realpathSync(mkdtempSync(join(tmpdir(),'capsule-format-')));
    try {
      const sender=join(root,'sender');
      const cwd=join(sender,'project'); mkdirSync(cwd,{recursive:true});
      const marker=Buffer.from([0,255,1,2,3]);
      writeFileSync(join(cwd,'sample.bin'),marker);
      const rows=completeExample(host,cwd);
      const indexed=host==='t3code'?t3Input(sender,cwd,[question,finalAnswer]):undefined;
      const session=host==='antigravity' ? writeAntigravityFixture(join(sender,'agy'),cwd,rows).session :
        join(sender,host==='dsh'?'session.v4.jsonl':'session.jsonl');
      if(!indexed&&host!=='antigravity') writeJsonRows(session,rows);
      const source=new Store(join(sender,'store'));
      const {image}=save(source,{harness:host,workspace:cwd,...(indexed??{session}),ref:'source',...(indexed?{workspaceMode:'all' as const}:{}),statCache:false});
      const file=join(root,'sample.capsule');
      await createBundle(source,image,file);
      renameSync(sender,join(root,'unmounted-sender'));
      const wire=readWire(file);
      expect(wire.image).toBe(image);
      const manifest:Image=JSON.parse(wire.objects.get(image)!.toString());
      expect(manifest).toMatchObject({kind:'image',version:1,harness:host,cwd});
      const workspace:TreeNode=JSON.parse(wire.objects.get(manifest.workspace)!.toString());
      expect(workspace.kind).toBe('tree');
      const entry=workspace.entries.find(entry=>entry.name==='sample.bin');
      expect(entry?.kind).toBe('file');
      const node:FileNode=JSON.parse(wire.objects.get(entry!.id!)!.toString());
      expect(node.kind).toBe('file');
      expect(Buffer.concat(node.chunks.map(id=>wire.objects.get(id)!))).toEqual(marker);
      const native=Buffer.concat(manifest.native.map(id=>wire.objects.get(id)!)).toString('utf8');
      expect(native.trimEnd().split('\n').map(s=>JSON.parse(s))).toEqual(rows);
      for (const id of [manifest.workspace,manifest.view.model,manifest.view.header,...manifest.view.messages]) {
        expect(wire.objects.has(id)).toBe(true);
      }
      const receiver=new Store(join(root,'empty-receiver'));
      await unbundle(receiver,file,{ref:'received',expected:null});
      expect(receiver.readRef('received')).toBe(image);
      const target=host==='pi'?'dsh':'pi';
      const restored=load(receiver,'received',join(root,'restored'),target);
      expect(readFileSync(join(restored.workspace,'sample.bin'))).toEqual(marker);
      const chat=nativeSurface(target,rowsFromFile(restored.session));
      expect(chat.conversation).toContainEqual({role:'user',text:question});
      if(host==='t3code'){
        expect(chat.conversation.at(-1)).toEqual({role:'assistant',text:finalAnswer});
        expect(chat.calls).toEqual([]);
        const t3=load(receiver,image,join(root,'native-receiver'),host);
        expect(t3.t3code).toMatchObject({provider:'codex',status:'isolated'});
        expect(nativeSurface('codex',rowsFromFile(t3.session)).conversation).toEqual(chat.conversation);
        return;
      }
      if(host!=='dsh') expect(chat.conversation).toContainEqual({role:'user',text:'Check the table.'});
      expect(chat.conversation.at(-1)).toEqual({role:'assistant',text:finalAnswer});
      expect(chat.calls).toHaveLength(1);
      expect(chat.calls[0].name).toBe(shellName[target]);
      expect(chat.results).toHaveLength(1);
      expect(chat.results[0].id).toBe(chat.calls[0].id);
      expect(chat.results[0].text).toContain(resultText);
      if(host==='antigravity') {
        const unsupported=join(root,'native-receiver');
        expect(()=>load(receiver,image,unsupported,host)).toThrow('CAPSULE_RECEIVER_UNVERIFIED');
        expect(existsSync(unsupported)).toBe(false);
      }
    } finally {rmSync(root,{recursive:true,force:true});}
  });
}

const invalidSamples = {
  t3code(rows) {rows[0].version=99;return /Invalid T3 Code/;},
  pi(rows) { rows[0].version=99; return /version|format|header/i; },
  dsh(rows) { rows.at(-1)!.data={turn:-1,reason:{kind:'completed'}}; return /unpaired turn end/i; },
  codex(rows) {
    rows.push({type:'response_item',timestamp:'2000-01-01T00:01:00Z',
      payload:{type:'function_call_output',call_id:'missing-call',output:'orphan'}});
    return /unpaired|orphan/i;
  },
  claude(rows) { rows[0].message={role:'user',content:'Changed after sealing the request'}; return /missing message|digest/i; },
  antigravity(rows) { rows[1].step_index=rows[0].step_index; return /duplicate|step index|gap between indexed steps/i; },
} satisfies Record<LogHost,(rows:RecordValue[])=>RegExp>;

for (const host of logs) {
  test(host+' rejects an invalid native history before publishing the image ref',()=>{
    const root=realpathSync(mkdtempSync(join(tmpdir(),'capsule-invalid-')));
    try {
      const workspace=join(root,'project'); mkdirSync(workspace);
      const rows=host==='t3code'?completeExample(host,workspace):sourceNative(host,workspace);
      const reason=invalidSamples[host](rows);
      if(host==='t3code'){
        expect(()=>validateNativeStream([Buffer.from(rows.map(row=>JSON.stringify(row)).join('\n')+'\n')],host)).toThrow(reason);
        return;
      }
      const session=host==='antigravity' ? writeAntigravityFixture(join(root,'agy'),workspace,rows).session :
        join(root,host==='dsh'?'session.v4.jsonl':'session.jsonl');
      if(host!=='antigravity') writeJsonRows(session,rows);
      const store=new Store(join(root,'store'));
      expect(()=>save(store,{harness:host,session,workspace,ref:'invalid',statCache:false})).toThrow(reason);
      expect(store.readRef('invalid')).toBeNull();
    } finally {rmSync(root,{recursive:true,force:true});}
  });
}

test('the review example in the image specification matches the shipped binary',()=>{
  const docs=join(import.meta.dir,'../docs');
  const file=join(docs,'samples/systems-paper-reviewer.capsule');
  const spec=readFileSync(join(docs,'CAPSULE-IMAGE-V1.md'),'utf8');
  const {image,objects}=readWire(file);
  expect(spec).toContain(image);
  expect(spec).toContain(objects.size+' objects');
  const manifest=JSON.parse(objects.get(image)!.toString());
  expect(manifest).toMatchObject({harness:'codex',workspaceMode:'skeleton'});
  expect(manifest.native).toHaveLength(1);
  expect(manifest.view.messages).toHaveLength(8);
});
