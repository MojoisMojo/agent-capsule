import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,truncateSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Store} from '../src/store.ts';
import {load,save} from '../src/image.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {codexArtifactMedia} from '../src/harnesses/codex/artifact-media.ts';
import {captureCodexSpool} from '../src/codex-rollout.ts';
import {randomUUID} from 'node:crypto';

// A generated one-pixel PNG, never an image from a real conversation.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=','base64');
const clean:string[]=[];
afterEach(()=>{for(const dir of clean.splice(0))rmSync(dir,{recursive:true,force:true});});

function fixture(){
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'agy-codex-media-'));clean.push(dir);
  const workspace=join(dir,'project');mkdirSync(workspace);
  const f=writeAntigravityFixture(join(dir,'profile'),workspace,[]);
  const artifacts=join(f.root,'brain',f.id,'.user_uploaded');mkdirSync(artifacts);
  const image=join(artifacts,'pixel.png'),pdf=join(artifacts,'document.pdf');
  writeFileSync(image,png);writeFileSync(pdf,'%PDF-1.4\nSynthetic attachment.\n');
  const media={mime_type:'image/png',uri:pathToFileURL(image).href};
  const rows=[
    {source:'USER_EXPLICIT',type:'USER_INPUT',content:'Inspect the synthetic image.',media:[media,{mime_type:'application/pdf',uri:pdf}]},
    {type:'PLANNER_RESPONSE',tool_calls:[{name:'read_file',args:{Path:'pixel.png'}}]},
    {type:'GENERIC',content:'Synthetic tool image.',media:[media]},
    {type:'PLANNER_RESPONSE',content:'The inspection is complete.'},
  ].map((row,step_index)=>({step_index,created_at:'2000-01-01T00:00:00Z',status:'DONE',source:'MODEL',...row}));
  writeFileSync(f.session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const db=new DatabaseSync(join(f.root,'conversation_summaries.db'));
  try{db.prepare('UPDATE conversation_summaries SET step_count=?').run(rows.length);}finally{db.close();}
  return {...f,dir,workspace,rows,image};
}

test('Codex receives user and tool images as native inputs while PDFs remain explicit archived attachments',()=>{
  const f=fixture(),store=new Store(join(f.dir,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  rmSync(f.root,{recursive:true});
  const restored=load(store,saved.image,join(f.dir,'restored'),'codex');
  const rows=[...rowsFromFile(restored.session)];
  const user=rows.find(row=>row.type==='response_item'&&row.payload.role==='user')!.payload;
  const output=rows.find(row=>row.payload?.type==='function_call_output')!.payload;
  expect(user.content.filter((part:any)=>part.type==='input_image')).toEqual([{type:'input_image',image_url:'data:image/png;base64,'+png.toString('base64')}]);
  expect(output.output).toContainEqual({type:'input_image',image_url:'data:image/png;base64,'+png.toString('base64')});
  expect(restored.handoff?.unavailableMedia).toHaveLength(1);
  expect(restored.handoff?.readableMedia).toHaveLength(2);
  expect(restored.handoff?.unavailableMedia?.[0].archive).toBe('artifacts/.user_uploaded/document.pdf');
  expect(restored.handoff?.notice).toContain('reloading');
  expect(readFileSync(join(restored.directory,'artifacts','.user_uploaded','pixel.png'))).toEqual(png);
});

test('invalid image bytes are archived without claiming model readability',()=>{
  const f=fixture();writeFileSync(f.image,'synthetic non-image bytes');
  const store=new Store(join(f.dir,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  const restored=load(store,saved.image,join(f.dir,'restored'),'codex');
  expect(restored.handoff?.unavailableMedia).toHaveLength(3);
  expect(restored.handoff?.readableMedia).toBeUndefined();
  expect(readFileSync(restored.session,'utf8')).not.toContain('data:image/');
});

test('mislabeled supported images use their actual encoding in Codex inputs',()=>{
  const f=fixture();
  f.rows[0].media![0].mime_type='image/jpeg';
  writeFileSync(f.session,f.rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const store=new Store(join(f.dir,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  const restored=load(store,saved.image,join(f.dir,'restored'),'codex');
  expect(restored.handoff?.readableMedia?.map(row=>row.mimeType)).toEqual(['image/png','image/png']);
  expect(restored.handoff?.unavailableMedia).toHaveLength(1);
  expect(readFileSync(restored.session,'utf8')).not.toContain('data:image/jpeg');
});

test('an image-only user turn gets Codex display media and a capturable completed boundary',()=>{
  const f=fixture();f.rows[0].content='';f.rows[0].media=f.rows[0].media!.slice(0,1);
  writeFileSync(f.session,f.rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const store=new Store(join(f.dir,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  const home=join(f.dir,'codex');mkdirSync(home);
  const restored=load(store,saved.image,join(f.dir,'restored'),'codex',{
    desktop:{cwd:f.workspace,sessionId:randomUUID(),keepWorkspace:true,home,timestamp:'2000-01-01T00:00:00Z'},
  });
  const rows=[...rowsFromFile(restored.session)];
  expect(rows.find(row=>row.payload?.type==='user_message')?.payload.images).toHaveLength(1);
  expect(rows.at(-1)?.payload.type).toBe('task_complete');
  const spool=join(f.dir,'recaptured');mkdirSync(spool);
  const recaptured=captureCodexSpool(restored.session,spool);
  expect([...rowsFromFile(recaptured.messagesPath)].find(row=>row.role==='user')?.content[0].type).toBe('input_image');
});

test('artifact projection does not follow missing files, traversal, links, unsupported roles or oversized images',()=>{
  const f=fixture(),root=join(f.dir,'artifacts');mkdirSync(root);
  const block={type:'image',mimeType:'image/png',artifact:'pixel.png'};
  expect(codexArtifactMedia(block,'user',root)?.image).toBeUndefined();
  symlinkSync(f.image,join(root,'pixel.png'));
  expect(codexArtifactMedia(block,'user',root)?.image).toBeUndefined();
  rmSync(join(root,'pixel.png'));writeFileSync(join(root,'pixel.png'),png);
  for(const artifact of ['../pixel.png','nested/../../pixel.png','file:pixel.png','nested\\pixel.png',''])
    expect(codexArtifactMedia({...block,artifact},'user',root)?.image).toBeUndefined();
  expect(codexArtifactMedia(block,'assistant',root)?.image).toBeUndefined();
  expect(codexArtifactMedia({...block,mimeType:'image/svg+xml'},'user',root)?.image).toBeUndefined();
  truncateSync(join(root,'pixel.png'),8*1024*1024+1);
  expect(codexArtifactMedia(block,'user',root)?.reason).toContain('size');
});
