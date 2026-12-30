import {expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createBundle,unbundle} from '../src/bundle.ts';
import {isHarness} from '../src/harnesses/catalog.ts';
import {getHarnessAdapter,registeredHarnesses,restorableHarnesses} from '../src/harnesses/registry.ts';
import {historyReaders} from '../src/history/clients.ts';
import {nativeFileReaders} from '../src/history/native-files.ts';
import {load,save} from '../src/image.ts';
import {nativeAdmission,validateNativeStream} from '../src/harnesses/formats.ts';
import {Store} from '../src/store.ts';
import {translateBuiltinCall,translateBuiltinResult} from '../src/tool-dialects.ts';
import {relocateBuiltinPaths} from '../src/migration/tools/paths.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

test('offline admission and the live adapters use the same native format checks',()=>{
  for(const host of registeredHarnesses){
    const format=nativeAdmission(host),adapter=getHarnessAdapter(host);
    expect(adapter.admission).toBe(format.admission);
    expect(adapter.validateSegment).toBe(format.validateSegment);
  }
});

async function bundledSources(...entries:string[]){
  const root=resolve(import.meta.dir,'..');
  const build=await Bun.build({root,entrypoints:entries.map(entry=>join(root,entry)),target:'node',packages:'external',metafile:true});
  const inputs=Object.keys(build.metafile!.inputs).map(file=>file.replaceAll('\\','/'));
  for(const entry of entries)expect(inputs.some(file=>file.endsWith(entry))).toBe(true);
  return inputs;
}

test('History and migration share each native file reader',()=>{
  for(const client of historyReaders){
    if(isHarness(client))expect(nativeFileReaders[client]).toBe(getHarnessAdapter(client).files);
  }
});

test('History can read, collect, search and transfer without the CLI or live migration adapters',async()=>{
  const inputs=await bundledSources('src/history/read.ts','src/history/collect.ts','src/history/search.ts','src/history/transfer.ts',
    'src/history/send.ts','src/history/browser-setup.ts');
  expect(inputs.filter(file=>/src\/cli(?:[-/]|\.ts$)/.test(file))).toEqual([]);
  expect(inputs.filter(file=>/src\/harnesses\/(registry|[^/]+\/adapter)\.ts$/.test(file))).toEqual([]);
});

test('the store loads archive readers without loading transports or live adapters',async()=>{
  const inputs=await bundledSources('src/store.ts');
  expect(inputs.filter(file=>/src\/(distribution|harnesses\/registry|harnesses\/[^/]+\/adapter)\.ts$/.test(file))).toEqual([]);
});

test('graph proof storage is independent of the store, archive formats and clients',async()=>{
  const inputs=await bundledSources('src/storage/graph/seal.ts');
  expect(inputs.filter(file=>/src\/(store\.ts|distribution\.ts|(?:graph|json)-admission\.ts|harnesses\/|history\/)/.test(file))).toEqual([]);
});

test('Pi Roam can discover history without loading save projections or the harness registry',async()=>{
  const inputs=await bundledSources('src/harnesses/pi-roam/adapter.ts');
  expect(inputs.filter(file=>/src\/(save-chat|migration\/conversion\/stream|harnesses\/registry)\.ts$/.test(file))).toEqual([]);
});

test('the shared Roam inbox and history protocol run without the plugin SDK or a Capsule checkout',async()=>{
  const root=resolve(import.meta.dir,'..');
  const protocol=['integrations/pi-roam/history.ts','integrations/pi-roam/inbox.ts'];
  const build=await Bun.build({root,entrypoints:protocol.map(file=>join(root,file)),target:'node',packages:'external',metafile:true});
  const inputs=build.metafile!.inputs;
  // Bun reports input paths relative to the runner's working directory.
  expect(Object.keys(inputs).map(file=>resolve(file)).sort()).toEqual(protocol.map(file=>join(root,file)));
  for(const {imports} of Object.values(inputs)){
    for(const dependency of imports)if(dependency.external)expect(dependency.path).toStartWith('node:');
  }
});

for(const target of restorableHarnesses){
  test('Antigravity historical calls respect '+target+' tool roster, binding and original output',()=>{
    if(target==='pi-roam'){
      expect(getHarnessAdapter(target).dialect.defaults).toEqual([]);
      return;
    }
    const paths=relocateBuiltinPaths('antigravity','view_file',{AbsolutePath:'/source/README.md'},'/receiver',
      {sourceCwd:'/source',pathMappings:[['/source','/receiver']]});
    expect(paths.args.AbsolutePath).toBe('/receiver/README.md');
    for(const [name,args] of [
      ['view_file',paths.args],
      ['read_file',{Path:'/receiver/README.md'}],
      ['write_file',{Path:'/receiver/output.txt',Content:'updated',Overwrite:true}],
      ['edit_file',{Path:'/receiver/output.txt',Target:'old',Replacement:'new'}],
      ['run_command',{CommandLine:'pwd',toolSummary:'Check working directory',WaitMsBeforeAsync:500}],
      ['write_to_file',{TargetFile:'/receiver/change',Overwrite:true,CodeContent:'new contents',Description:'Update fixture'}],
      ['run_command',{CommandLine:'pwd',Cwd:'/receiver',WaitMsBeforeAsync:1000}],
      ['find_by_name',{SearchDirectory:'/receiver',Pattern:'*.md'}],
      ['grep_search',{SearchPath:'/receiver',Query:'Version [1]',CaseInsensitive:false,IsRegex:false}],
      ['list_dir',{DirectoryPath:'/receiver'}],
    ] as const){
      const mapped=translateBuiltinCall('antigravity',target,name,args,{cwd:'/receiver'});
      expect(mapped.category).toBe('semantic');
      expect(mapped.sourceName).toBe(name);
      expect(mapped.calls).toHaveLength(1);
      expect(mapped.target).toBe(target==='t3code'?'codex':target);
      expect(getHarnessAdapter(mapped.target).dialect.defaults).toContain(mapped.calls[0].name);
      const output=[{type:'text',text:'Source result with punctuation: 1: abc'}];
      expect(translateBuiltinResult(mapped,output).content).toEqual(output);
      expect(translateBuiltinCall('antigravity',target,name,args,{availableTargetTools:[]}).calls).toEqual([]);
    }
    for(const [name,args] of [
      ['write_to_file',{TargetFile:'/receiver/never-overwrite',Overwrite:false,CodeContent:'draft'}],
      ['view_file',{AbsolutePath:'/receiver/ranged',StartLine:2,EndLine:4}],
      ['read_file',{Path:'/receiver/ranged',ByteOffset:12}],
      ['write_file',{Path:'/receiver/appended',Content:'new',Append:true}],
      ['edit_file',{Path:'/receiver/output.txt',Target:'',Replacement:'new'}],
      ['run_command',{CommandLine:'pwd',toolSummary:'Show directory',WaitMsBeforeAsync:500,IsDaemon:true}],
      ['run_command',{Cwd:'/receiver',CommandLine:'pwd',RunPersistent:true}],
      ['replace_file_content',{TargetFile:'/receiver/ranged',AllowMultiple:true,StartLine:1,EndLine:3}],
      ['unverified_extension',{}],
    ] as const){
      const mapped=translateBuiltinCall('antigravity',target,name,args);
      expect(mapped.category).toBe('unmappable');
      expect(mapped.calls).toEqual([]);
      expect(mapped.audit.length).toBeGreaterThan(0);
    }
  });
}

test('full transcript remains portable through validated CAS bundles, with early rejection of a blocked receiver',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'capsule-agy-bundle-')));
  try{
    const cwd=join(root,'project'),pool=join(root,'mirror');
    mkdirSync(cwd);
    const created_at='2026-01-01T00:00:00Z';
    const {session}=writeAntigravityFixture(pool,cwd,[
      {step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',content:'What changed?',status:'DONE',created_at},
      {step_index:1,source:'MODEL',type:'PLANNER_RESPONSE',content:'The title changed.',status:'DONE',created_at},
    ]);
    const src=new Store(join(root,'source')),dst=new Store(join(root,'destination'));
    const {image}=save(src,{harness:'antigravity',workspace:cwd,session,ref:'source'});
    const file=join(root,'portable.capsule');
    await createBundle(src,image,file);
    expect((await unbundle(dst,file,{ref:'inbound'})).image).toBe(image);
    const into=join(root,'no-host-state');
    expect(()=>load(dst,'inbound',into)).toThrow('CAPSULE_RECEIVER_UNVERIFIED');
    expect(existsSync(into)).toBe(false);
    for(const target of restorableHarnesses){
      const recovery=load(dst,'inbound',join(root,target),target);
      expect(readFileSync(recovery.session,'utf8')).toContain('The title changed.');
    }
    for(const source of registeredHarnesses)expect(()=>translateBuiltinCall(source,'antigravity','read',{})).toThrow('CAPSULE_RECEIVER_UNVERIFIED');
    expect(()=>validateNativeStream([Buffer.from('{"type":"session","version":4,"id":"wrong"}\n')],'antigravity')).toThrow('Invalid Antigravity step index');
  }finally{rmSync(root,{recursive:true,force:true});}
});
