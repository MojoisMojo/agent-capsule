import {expect, test} from 'bun:test';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {load, save} from '../src/image.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {Store} from '../src/store.ts';
import {closeGraphSeal} from '../src/storage/graph/seal.ts';
import type {RecordValue} from '../src/types.ts';

import {harnessCatalog,registeredHarnesses as hosts,requireReceiver} from '../src/harnesses/catalog.ts';
import {getHarnessAdapter} from '../src/harnesses/registry.ts';
import {antigravityHumanBody} from '../src/harnesses/antigravity/steps.ts';
import {t3Input} from './t3code-fixture.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {writeNativeFixture,ambient,question,answer,followup,finalAnswer,toolId,resultText,shellName} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';

test('RC-002 Antigravity CLI preserves quoted tags and trailing user prose',()=>{
  const body='Please keep the literal example <USER_SETTINGS_CHANGE>sample</USER_SETTINGS_CHANGE>.';
  const envelope='<USER_REQUEST>\n'+body+'\n</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>';
  const wrapped=envelope+'\n<USER_SETTINGS_CHANGE>fixture model</USER_SETTINGS_CHANGE>';
  expect(antigravityHumanBody(wrapped)).toBe(body);
  for(const literal of [body,'Example: '+wrapped,wrapped+'\nA real user note.',envelope+'\n<UNKNOWN>keep</UNKNOWN>']){
    expect(antigravityHumanBody(literal)).toBe(literal);
  }
});

for (const source of hosts) for (const target of hosts) {
  const native=target==='t3code'?(source==='claude'?'claude':'codex'):target;
  test(`RC-002 ${source} → ${target} ${harnessCatalog[target].canReceive ? (source===native ? "native round trip" : "clean chat projection") : "unverified receiver rejection"}`,async()=>{
    const dir=realpathSync(mkdtempSync(join(tmpdir(),'capsule-chat-matrix-')));
    const store=new Store(join(dir,'store'));
    try {
      const cwd=join(dir,'project');
      mkdirSync(cwd);
      const input=source==='t3code'?t3Input(dir,cwd,[question,answer,followup,finalAnswer]):{session:writeNativeFixture(source,dir,cwd)};
      const {session}=input;
      if(source===target){
        const adapter=getHarnessAdapter(source);
        const indexed=source==='t3code'?[...adapter.files(join(dir,'profile'),false)][0]:undefined;
        const discovered=await adapter.discover(session,cwd,new Set([cwd]),true,typeof indexed==='string'?undefined:indexed);
        expect(discovered?.firstMessage).toBe(question);
        expect(discovered?.lastMessage).toBe(followup);
      }
      const {image}=save(store,{harness:source,workspace:cwd,...input,statCache:false});
      const destination=join(dir,'receiver');
      if(!harnessCatalog[target].canReceive){
        expect(()=>load(store,image,destination,target)).toThrow('CAPSULE_RECEIVER_UNVERIFIED');
        expect(existsSync(destination)).toBe(false);
        return;
      }
      requireReceiver(target);
      const restored=load(store,image,destination,target);
      requireReceiver(native);
      expect(restored.harness).toBe(native);
      if(native==='pi-roam'){
        expect([...rowsFromFile(restored.session)]).toEqual([
          {role:'user',text:question},{role:'assistant',text:answer},
          {role:'user',text:followup},{role:'assistant',text:finalAnswer},
        ]);
        return;
      }
      if(source===native){
        const observed=nativeSurface(native,rowsFromFile(restored.session));
        expect(observed.conversation.some(m=>m.role==='assistant' && m.text===answer)).toBe(true);
        expect(observed.conversation.at(-1)).toEqual({role:'assistant',text:finalAnswer});
        expect(observed.results).toEqual([{id:toolId,text:resultText}]);
        expect(observed.calls).toEqual([{id:toolId,name:shellName[native]}]);
        return;
      }
      const archive=readFileSync(join(restored.directory,'source-native.jsonl'),'utf8');
      if(source==='pi-roam'||source==='t3code'){
        if(source==='t3code')expect(archive).toContain('"type":"thread"');
        expect(archive).not.toContain(ambient);
        const projected=nativeSurface(native,rowsFromFile(restored.session));
        expect(projected.conversation).toEqual([
          {role:'user',text:question},{role:'assistant',text:answer},
          {role:'user',text:followup},{role:'assistant',text:finalAnswer},
        ]);
        expect(projected.calls).toHaveLength(0);
        expect(projected.results).toHaveLength(0);
        return;
      }
      expect(archive).toContain(ambient);
      expect(archive).toContain('<external_browser_tabs>');
      expect([...rowsFromFile(join(restored.directory,'source-native.jsonl'))]).toEqual([...rowsFromFile(session)]);
      const view=JSON.parse(readFileSync(join(restored.directory,'view.json'),'utf8')).messages as RecordValue[];
      const projectedText=JSON.stringify(view.filter(row=>row.role==='user'||row.role==='assistant'));
      for(const wrapper of ['<environment_context>','<external_browser_tabs>','<system-reminder>','<ide_opened_file>','# AGENTS.md instructions','# Files mentioned by the user:','<USER_REQUEST>','<ADDITIONAL_METADATA>','<USER_SETTINGS_CHANGE>']){
        expect(projectedText).not.toContain(wrapper);
      }
      expect(projectedText).toContain(followup);
      const observed=nativeSurface(native,rowsFromFile(restored.session));
      expect(observed.conversation).toEqual([
        {role:'user',text:question},{role:'assistant',text:answer},
        {role:'user',text:followup},{role:'assistant',text:finalAnswer},
      ]);
      const expectedId=source==='antigravity'?'agy-step-5':toolId;
      if(native==='dsh' && process.platform==='win32'){
        // Windows DSH enables pwsh. A recorded POSIX call stays in the
        // source tool lane unless the receiver explicitly enables bash.
        const name=source==='antigravity'?'run_command':shellName[source];
        expect(restored.handoff?.availableTargetTools).toContain('pwsh');
        expect(restored.handoff?.availableTargetTools).not.toContain('bash');
        expect(restored.handoff?.toolMap).toContainEqual({source:name,target:[],category:'unmappable'});
        expect(observed.calls).toEqual([{id:expectedId,name}]);
        const enabled=load(store,image,join(dir,'with-bash'),native,{availableTargetTools:['bash']});
        const translated=nativeSurface(native,rowsFromFile(enabled.session));
        expect(translated.calls).toEqual([{id:expectedId,name:'bash'}]);
        expect(enabled.handoff?.toolMap).toContainEqual({source:name,target:['bash'],category:'semantic'});
        expect(translated.results.map(r=>r.id)).toEqual([expectedId]);
        expect(translated.results[0].text).toContain(resultText);
      }else expect(observed.calls).toEqual([{id:expectedId,name:shellName[native]}]);
      expect(observed.results.map(r=>r.id)).toEqual([expectedId]);
      expect(observed.results[0].text).toContain(resultText);
    } finally {
      closeGraphSeal(store.root);
      rmSync(dir,{recursive:true,force:true});
    }
  });
}
