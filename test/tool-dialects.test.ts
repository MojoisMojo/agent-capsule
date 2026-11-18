import {afterEach,expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {PI_EDIT_PROGRAM} from '../src/tool-dialects-edit.ts';
import {DSH_EDIT_PROGRAM} from '../src/tool-dialects-dsh-edit.ts';
import {defaultBuiltinTools,isBuiltinDeclaration,translateBuiltinCall,translateBuiltinResult} from '../src/tool-dialects.ts';
import {DSH_BUILTIN_SIGNATURES,DSH_CATALOG_SHA256} from '../src/tool-dialects-catalog.ts';

const roots:string[]=[];
const allPi=['read','write','edit','bash','grep','find','ls'];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'tool-dialects-'));roots.push(root);return root;}

test('native read/write schemas map without changing original argument order',()=>{
  const input={path:'src/中文.ts',offset:11,limit:3};
  const translated=translateBuiltinCall('pi','dsh','read',input);
  expect(translated.calls).toEqual([{name:'read',args:{file_path:'src/中文.ts',offset:11,limit:3}}]);
  expect(Object.keys(translated.calls[0].args)).toEqual(['file_path','offset','limit']);
  expect(input).toEqual({path:'src/中文.ts',offset:11,limit:3});
  expect(translateBuiltinCall('dsh','pi','write',{file_path:'a',content:'🌱'}).calls[0].args).toEqual({path:'a',content:'🌱'});
  expect(translateBuiltinCall('dsh','pi','edit',{file_path:'a',old_string:'old',new_string:'new'}).calls[0].name).toBe('bash');
});

test('shell timeout units and quoted working directories preserve target-native schema',()=>{
  expect(translateBuiltinCall('pi','dsh','bash',{command:'git diff',timeout:0.5}).calls[0].args).toEqual({description:'Continue imported shell command',command:'git diff',timeoutMs:500});
  const translated=translateBuiltinCall('dsh','pi','bash',{description:'Test',command:'printf done',workdir:"folder ' quoted",timeoutMs:1250},{cwd:'/new'});
  expect(translated.calls[0].args).toEqual({command:"cd -- '/new/folder '\\'' quoted' || exit \"$?\"\nprintf done",timeout:1.25});
  expect(translateBuiltinCall('dsh','pi','bash',{description:'Start',command:'sleep 1',run_in_background:true}).category).toBe('unmappable');
});

test('an unavailable imported workdir prevents every source command from running',()=>{
  const root=fixture();
  const mapped=translateBuiltinCall('dsh','pi','bash',{description:'Check directory',command:'false || touch SHOULD_NOT_RUN; touch ALSO_BLOCKED',workdir:join(root,'absent')});
  expect(()=>execFileSync('/bin/bash',['-c',mapped.calls[0].args.command as string],{cwd:root,stdio:'pipe'})).toThrow();
  expect(readdirSync(root)).toEqual([]);
});

test('search maps advertised native tools and uses foreground bash for the default Pi roster',()=>{
  expect(defaultBuiltinTools('pi')).toEqual(['read','bash','edit','write']);
  const fallback=translateBuiltinCall('dsh','pi','grep',{pattern:'symbol',path:'src'});
  expect(fallback.calls[0].name).toBe('bash');
  expect(fallback.calls[0].args.command).toContain("'--regexp=symbol'");
  expect(translateBuiltinCall('dsh','pi','grep',{pattern:'symbol',include:'*.ts'},{availableTargetTools:allPi}).calls[0]).toEqual({name:'grep',args:{pattern:'symbol',glob:'*.ts'}});
  expect(translateBuiltinCall('pi','dsh','grep',{pattern:'a.b',literal:true,ignoreCase:true,context:0}).calls[0].args.pattern).toBe('(?i:a\\.b)');
  expect(translateBuiltinCall('pi','dsh','find',{pattern:'*.ts'}).calls[0].name).toBe('glob');
  expect(translateBuiltinCall('dsh','pi','glob',{pattern:'*.ts'},{availableTargetTools:allPi}).calls[0].name).toBe('find');
});

test('Todo snapshots and source-host operations are visible without unavailable target calls',()=>{
  const todos=[{content:'Complete the patch',status:'in_progress'},{content:'Run tests',status:'pending'}];
  const folded=translateBuiltinCall('dsh','pi','todo_write',{todos});
  expect(folded.category).toBe('stateful');expect(folded.calls).toEqual([]);
  expect(folded.visibleText).toContain('Complete the patch');
  const unknown=translateBuiltinCall('dsh','pi','erase_remote_disk',{target:'synthetic'});
  expect(unknown.category).toBe('unmappable');expect(unknown.audit.join(' ')).toContain('unavailable');
  expect(unknown.audit.join(' ')).not.toContain('synthetic');
  expect(translateBuiltinCall('pi','dsh','project_io',{op:'read'}).category).toBe('custom');
  expect(translateBuiltinCall('dsh','pi','job_kill',{jobId:'old'}).calls).toEqual([]);
});

test('malformed arguments fail before synthesizing a target call',()=>{
  expect(()=>translateBuiltinCall('pi','dsh','read','{"path":')).toThrow('Malformed');
  expect(()=>translateBuiltinCall('pi','dsh','read',{path:7})).toThrow('field path');
  expect(()=>translateBuiltinCall('dsh','pi','edit',{file_path:'a',old_string:'',new_string:'x'})).toThrow('old_string');
  expect(()=>translateBuiltinCall('pi','dsh','edit',{path:'a',edits:'{bad'})).toThrow('edits JSON');
  expect(()=>translateBuiltinCall('dsh','pi','todo_write',{todos:[{content:'x',status:'unknown'}]})).toThrow('todo state');
  expect(()=>translateBuiltinCall('dsh','pi','read',{file_path:'a',offset:0})).toThrow('offset');
});

test('source declaration matching rejects same-name parameter overrides',()=>{
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{type:'object',properties:{path:{type:'string'}}}})).toBe(true);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{type:'object',properties:{file:{type:'string'}}}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{properties:{path:{type:'number'}}}})).toBe(false);
  expect(isBuiltinDeclaration('dsh',{name:'edit',parameters:{properties:{file_path:{type:'string'},old_string:{type:'string'},new_string:{type:'string'}}}})).toBe(true);
  expect(isBuiltinDeclaration('dsh',{name:'job_kill',parameters:{properties:{job_id:{type:'string'}}}})).toBe(true);
  expect(isBuiltinDeclaration('dsh',{name:'web_search',parameters:{properties:{queries:{type:'array'}}}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{properties:{path:{type:'string'},query:{type:'string'}},required:['path','query']}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{properties:{path:{type:'string'},offset:{type:'number'},limit:{type:'number'}},required:['path','offset']}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{properties:{path:{type:'string'},offset:{type:'string'}}}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'read',parameters:{type:'object',properties:{path:{type:'string'},offset:{type:'number'},limit:{type:'number'}},required:['path']}})).toBe(true);
});

test('read result conversion preserves content colons, absolute line windows and source clipping facts',()=>{
  const mapping=translateBuiltinCall('dsh','pi','read',{file_path:'src/a:1.ts',offset:11,limit:2});
  const text='<path>/root/a:1.ts</path>\n<type>file</type>\n<content>\n11: const x = "1: literal";\n12: 🌱\n\n(Showing lines 11-12 of 20. Use offset=13 to continue.)\n</content>';
  const converted=translateBuiltinResult(mapping,[{type:'text',text}]);
  expect((converted.content[0] as any).text).toBe('const x = "1: literal";\n🌱\n\n[Imported source read window. Showing lines 11-12 of 20. Use offset=13 to continue.]');
  const reverse=translateBuiltinCall('pi','dsh','read',{path:'a',offset:11,limit:2});
  const result=translateBuiltinResult(reverse,[{type:'text',text:'11: literal content\n🌱'}]);
  expect((result.content[0] as any).text).toContain('11: 11: literal content\n12: 🌱');
  const malformed=translateBuiltinResult(mapping,[{type:'text',text:'Unrecognized source text'}]);
  expect(malformed.content).toEqual([{type:'text',text:'Unrecognized source text'}]);expect(malformed.audit).toHaveLength(1);
});

test('result normalization preserves failures, Unicode and unknown search envelopes',()=>{
  const mapping=translateBuiltinCall('dsh','pi','grep',{pattern:'value'},{availableTargetTools:allPi});
  const result=translateBuiltinResult(mapping,[{type:'text',text:'Found 2 matches\n\nsrc/a:with-colon.ts\nLine 8: x: 🌱\nLine 9: y'}]);
  expect((result.content[0] as any).text).toBe('src/a:with-colon.ts:8: x: 🌱\nsrc/a:with-colon.ts:9: y');
  const failure=translateBuiltinResult(mapping,[{type:'text',text:'FS_DENIED exact source reason'}],true);
  expect((failure.content[0] as any).text).toContain('FS_DENIED exact source reason');
});

test('native shell exit status follows the target error-envelope contract',()=>{
  const toPi=translateBuiltinCall('dsh','pi','bash',{description:'Run tests',command:'exit 2'});
  const pi=translateBuiltinResult(toPi,[{type:'text',text:'failed\n[exit code: 2]'}],false);
  expect(pi.isError).toBe(true);
  expect((pi.content[0] as any).text).toContain('[exit code: 2]');
  const toDsh=translateBuiltinCall('pi','dsh','bash',{command:'exit 2'});
  const dsh=translateBuiltinResult(toDsh,[{type:'text',text:'failed\n\nCommand exited with code 2'}],true);
  expect(dsh.isError).toBe(false);
  expect((dsh.content[0] as any).text).toContain('[exit code: 2]');
});

const editsCases=[
  {name:'simultaneous dependent replacements',text:'A\nB\n',edits:[{oldText:'A',newText:'B'},{oldText:'B',newText:'C'}],expected:'B\nC\n'},
  {name:'BOM fuzzy and mixed line endings',text:'\uFEFFkeep\r\n“smart”—foo\r\nlast\n',edits:[{oldText:'"smart"-foo',newText:'changed\nline'}],expected:'\uFEFFkeep\r\nchanged\r\nline\r\nlast\n'},
  {name:'Unicode and retained CRLF',text:'中文 🌱\r\nkeep\r\n',edits:[{oldText:'中文 🌱',newText:'updated 🌿'}],expected:'updated 🌿\r\nkeep\r\n'},
];
for(const item of editsCases)test(`portable Pi edit handles ${item.name}`,()=>{
  const root=fixture(),path=join(root,"file '$(touch INJECTION).txt");
  writeFileSync(path,item.text);chmodSync(path,0o751);
  const mapped=translateBuiltinCall('pi','dsh','edit',{path,edits:item.edits});
  expect(mapped.calls[0].name).toBe('bash');
  execFileSync('/bin/bash',['-c',mapped.calls[0].args.command as string],{cwd:root});
  expect(readFileSync(path,'utf8')).toBe(item.expected);
  expect(statSync(path).mode&0o777).toBe(0o751);
  expect(existsSync(join(root,'INJECTION'))).toBe(false);
  expect(readdirSync(root)).toEqual(["file '$(touch INJECTION).txt"]);
});

test('portable Pi edit rejects overlapping, duplicate and unchanged edits without partial publication',()=>{
  const root=fixture(),path=join(root,'target');
  for(const edits of [[{oldText:'abc',newText:'new'},{oldText:'bc',newText:'other'}],[{oldText:'x',newText:'y'}],[{oldText:'abc',newText:'abc'}]]){
    const text=edits[0].oldText==='x'?'x x':'abc';writeFileSync(path,text);
    expect(()=>execFileSync('node',['-e',PI_EDIT_PROGRAM,'--',JSON.stringify({path,edits})],{stdio:'pipe'})).toThrow();
    expect(readFileSync(path,'utf8')).toBe(text);expect(readdirSync(root)).toEqual(['target']);
  }
});

test('portable edit source-stamp guard rejects concurrent source mutation',()=>{
  const root=fixture(),path=join(root,'target');writeFileSync(path,'original');
  const hook=`const moduleFs=require('node:fs');const originalRead=moduleFs.readFileSync;moduleFs.readFileSync=(...args)=>{const value=originalRead(...args);if(typeof args[0]==='number')moduleFs.writeFileSync(${JSON.stringify(path)},'concurrent');return value;};\n`;
  expect(()=>execFileSync('node',['-e',hook+PI_EDIT_PROGRAM,'--',JSON.stringify({path,edits:[{oldText:'original',newText:'updated'}]})],{stdio:'pipe'})).toThrow();
  expect(readFileSync(path,'utf8')).toBe('concurrent');expect(readdirSync(root)).toEqual(['target']);
});

test('portable DSH edit preserves replace-all and its native UTF8/BOM/EOL contract',()=>{
  const root=fixture(),path=join(root,'target');
  writeFileSync(path,'\uFEFFsame\r\nsame\r\nlast\n');
  const mapping=translateBuiltinCall('dsh','pi','edit',{file_path:path,old_string:'same',new_string:'new\nline',replace_all:true});
  execFileSync('/bin/bash',['-c',mapping.calls[0].args.command as string],{cwd:root});
  expect(readFileSync(path,'utf8')).toBe('new\r\nline\r\nnew\r\nline\r\nlast\r\n');
  writeFileSync(path,'same same');
  expect(()=>execFileSync('node',['-e',DSH_EDIT_PROGRAM,'--',JSON.stringify({path,old_string:'same',new_string:'new',replace_all:false})],{stdio:'pipe'})).toThrow();
  expect(readFileSync(path,'utf8')).toBe('same same');
  writeFileSync(path,Buffer.from([0xff,0xfe]));
  expect(()=>execFileSync('node',['-e',DSH_EDIT_PROGRAM,'--',JSON.stringify({path,old_string:'same',new_string:'new'})],{stdio:'pipe'})).toThrow();
  expect(readFileSync(path)).toEqual(Buffer.from([0xff,0xfe]));
});

test.skipIf(!process.env.AGENT_GO_PI_RUNTIME)('portable edit bytes agree with the pinned actual Pi edit tool',()=>{
  const runtime=resolve(process.env.AGENT_GO_PI_RUNTIME!);
  const tool=pathToFileURL(join(runtime,'packages/coding-agent/src/core/tools/edit.ts')).href;
  const root=fixture();
  for(const [index,item]of editsCases.entries()){
    const oracle=join(root,`oracle-${index}`),portable=join(root,`portable-${index}`);
    writeFileSync(oracle,item.text);writeFileSync(portable,item.text);
    execFileSync(process.execPath,['--tsconfig-override',join(runtime,'tsconfig.json'),'-e',`import{createEditTool}from ${JSON.stringify(tool)};await createEditTool(${JSON.stringify(root)}).execute('oracle',${JSON.stringify({path:oracle,edits:item.edits})});`],{stdio:'pipe'});
    execFileSync('node',['-e',PI_EDIT_PROGRAM,'--',JSON.stringify({path:portable,edits:item.edits})],{stdio:'pipe'});
    expect(readFileSync(portable)).toEqual(readFileSync(oracle));
  }
});

test.skipIf(!process.env.AGENT_GO_DSH_RUNTIME)('portable DSH replacement bytes agree with its pinned fs-local oracle',()=>{
  const runtime=resolve(process.env.AGENT_GO_DSH_RUNTIME!);
  const module=pathToFileURL(join(runtime,'packages/fs/fs-local/src/fsio.ts')).href;
  const root=fixture();
  for(const [index,text]of ['\uFEFFsame\r\nsame\r\nlast\n','same\nlast\r\n','same\rkeep\n'].entries()){
    const oracle=join(root,`oracle-${index}`),portable=join(root,`portable-${index}`);
    writeFileSync(oracle,text);writeFileSync(portable,text);
    const input={old_string:'same',new_string:'changed\nline',replace_all:true};
    const code=`import{readForEdit,applyLiteralEdit,restoreLineEndings}from ${JSON.stringify(module)};import{writeFileSync}from'node:fs';const file=${JSON.stringify(oracle)};const input=${JSON.stringify(input)};const old=await readForEdit(file,file);const result=applyLiteralEdit(old.content,input.old_string,input.new_string,input.replace_all,file);writeFileSync(file,restoreLineEndings(result.content,old.lineEndings));`;
    execFileSync(process.execPath,['--tsconfig-override',join(runtime,'tsconfig.json'),'-e',code],{stdio:'pipe'});
    execFileSync('node',['-e',DSH_EDIT_PROGRAM,'--',JSON.stringify({path:portable,...input})],{stdio:'pipe'});
    expect(readFileSync(portable)).toEqual(readFileSync(oracle));
  }
});

test.skipIf(!process.env.AGENT_GO_PI_RUNTIME||!process.env.AGENT_GO_DSH_RUNTIME)('both native whitespace-only edit matches survive argument translation and agree with their oracles',()=>{
  const root=fixture();
  const pi=resolve(process.env.AGENT_GO_PI_RUNTIME!),dsh=resolve(process.env.AGENT_GO_DSH_RUNTIME!);
  for(const [index,match]of ['\n',' ','\t'].entries()){
    for(const harness of ['pi','dsh'] as const){
      const oracle=join(root,`${harness}-${index}-oracle`),portable=join(root,`${harness}-${index}-portable`);
      writeFileSync(oracle,match);writeFileSync(portable,match);
      const args=harness==='pi'?{path:portable,edits:[{oldText:match,newText:'_'}]}:{file_path:portable,old_string:match,new_string:'_'};
      const mapping=translateBuiltinCall(harness,harness==='pi'?'dsh':'pi','edit',args);
      execFileSync('/bin/bash',['-c',mapping.calls[0].args.command as string],{cwd:root,stdio:'pipe'});
      const module=pathToFileURL(join(harness==='pi'?pi:dsh,harness==='pi'?'packages/coding-agent/src/core/tools/edit.ts':'packages/fs/fs-local/src/fsio.ts')).href;
      const code=harness==='pi'
        ?`import{createEditTool}from ${JSON.stringify(module)};await createEditTool(${JSON.stringify(root)}).execute('oracle',${JSON.stringify({path:oracle,edits:[{oldText:match,newText:'_'}]})});`
        :`import{readForEdit,applyLiteralEdit,restoreLineEndings}from ${JSON.stringify(module)};import{writeFileSync}from'node:fs';const file=${JSON.stringify(oracle)};const old=await readForEdit(file,file);const result=applyLiteralEdit(old.content,${JSON.stringify(match)},'_',false,file);writeFileSync(file,restoreLineEndings(result.content,old.lineEndings));`;
      execFileSync(process.execPath,['--tsconfig-override',join(harness==='pi'?pi:dsh,'tsconfig.json'),'-e',code],{stdio:'pipe'});
      expect(readFileSync(portable)).toEqual(readFileSync(oracle));
      expect(readFileSync(portable,'utf8')).toBe('_');
    }
  }
});

test('both portable edit transactions preserve source mode despite a restrictive process umask',()=>{
  const root=fixture();
  for(const mode of [0o664,0o775]){
    for(const source of ['pi','dsh'] as const){
      const path=join(root,`${source}-${mode}`);
      writeFileSync(path,'before\n');chmodSync(path,mode);
      const data=source==='pi'?{path,edits:[{oldText:'before',newText:'after'}]}:{path,old_string:'before',new_string:'after'};
      const program=source==='pi'?PI_EDIT_PROGRAM:DSH_EDIT_PROGRAM;
      execFileSync('node',['-e','process.umask(0o022);'+program,'--',JSON.stringify(data)],{cwd:root,stdio:'pipe'});
      expect(statSync(path).mode&0o777).toBe(mode);
      expect(readFileSync(path,'utf8')).toBe('after\n');
    }
  }
});

test.skipIf(!process.env.AGENT_GO_PI_RUNTIME||!process.env.AGENT_GO_DSH_RUNTIME)('declaration provenance accepts the complete real pinned native schemaChecked registry',()=>{
  const root=fixture();
  const project=resolve(import.meta.dir,'..');
  const pi=resolve(process.env.AGENT_GO_PI_RUNTIME!),dsh=resolve(process.env.AGENT_GO_DSH_RUNTIME!);
  const piModule=pathToFileURL(join(pi,'packages/coding-agent/src/core/tools/index.ts')).href;
  const piDeclarations=JSON.parse(execFileSync(process.execPath,['--tsconfig-override',join(pi,'tsconfig.json'),'-e',
    `import{createAllTools}from ${JSON.stringify(piModule)};console.log(JSON.stringify(Object.values(createAllTools(${JSON.stringify(root)})).map(({name,parameters})=>({name,parameters}))));`],{encoding:'utf8',stdio:'pipe'}));
  for(const declaration of piDeclarations)expect(isBuiltinDeclaration('pi',declaration)).toBe(true);
  const runtimeModule=pathToFileURL(join(project,'benchmark/native-coding/runtime.ts')).href;
  const code=`import{createNativeRuntime}from ${JSON.stringify(runtimeModule)};import{pathToFileURL}from'node:url';import{join}from'node:path';
const source=async(file)=>import(pathToFileURL(join(${JSON.stringify(dsh)},file)).href);
const rt=await createNativeRuntime(${JSON.stringify({harness:'dsh',runtime:dsh,cwd:join(root,'workspace'),resources:join(root,'resources'),stateRoot:join(root,'state'),providerURL:'http://127.0.0.1:1'})});
try{for(const file of ['packages/session/tool-working-directory/src/index.ts','packages/todo/tool-todo/src/index.ts']){const module=await source(file);await rt.ctx.plugin(module.default??module,file.includes('tool-todo')?{allowParallelInProgress:false}:undefined);}
const image=await source('packages/fs/tool-fs/src/read-image.ts');image.applyReadImageTool(rt.ctx);
console.log(JSON.stringify(rt.ctx.tools.schemas(rt.agent).map(({name,parameters})=>({name,parameters}))));}finally{await rt.dispose();}`;
  const declarations=JSON.parse(execFileSync(process.execPath,['--tsconfig-override',join(dsh,'tsconfig.json'),'-e',code],{encoding:'utf8',stdio:'pipe'}));
  const checked=['read','read_image','write','edit','bash','grep','glob','todo_write','working_directory'];
  for(const name of checked){
    const declaration=declarations.find((value:any)=>value.name===name);
    expect(declaration).toBeDefined();
    expect(isBuiltinDeclaration('dsh',declaration)).toBe(true);
  }
});

test('all harvested DSH host signatures recognize full fields and reject same-name custom required additions',()=>{
  const properties=(fields:Record<string,string>)=>Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,
    value.includes('|')?{oneOf:value.split('|').map(type=>({type}))}:value==='*'?{}:{type:value}]));
  for(const signature of DSH_BUILTIN_SIGNATURES){
    const schema={type:'object',properties:signature.shapes,required:signature.required};
    expect(isBuiltinDeclaration('dsh',{name:signature.name,parameters:schema})).toBe(true);
    expect(isBuiltinDeclaration('dsh',{name:signature.name,parameters:{...schema,
      properties:{...schema.properties,__custom_query:{type:'string'}},required:[...signature.required,'__custom_query']}})).toBe(false);
  }
  for(const name of ['subagent','subagent_fork']){
    expect(isBuiltinDeclaration('dsh',{name,parameters:{type:'object',properties:properties({description:'string',prompt:'string',cwd:'string',name:'string',agent_preset:'string',provider:'string',model:'string',reasoning_effort:'string'}),required:['description','prompt']}})).toBe(true);
    expect(isBuiltinDeclaration('dsh',{name,parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}})).toBe(false);
  }
  expect(translateBuiltinCall('dsh','pi','bash',{command:'pwd'}).category).toBe('unmappable');
  expect(isBuiltinDeclaration('dsh',{name:'todo_write',parameters:{type:'object',properties:{todos:{type:'array',items:{type:'object',properties:{id:{type:'string'},status:{type:'string'}},required:['id','status']}}},required:['todos']}})).toBe(false);
  expect(isBuiltinDeclaration('pi',{name:'edit',parameters:{type:'object',properties:{path:{type:'string'},edits:{type:'array',items:{type:'object',properties:{oldText:{type:'string'},newText:{type:'string'},query:{type:'string'}},required:['oldText','newText','query']}}},required:['path','edits']}})).toBe(false);
});

test.skipIf(!process.env.AGENT_GO_DSH_RUNTIME||!process.env.AGENT_GO_NODE24)('all official pinned DSH plugin runtime schemas match the harvested catalog hash and provenance classifier',()=>{
  const runtime=resolve(process.env.AGENT_GO_DSH_RUNTIME!);
  const module=pathToFileURL(join(runtime,'scripts/gen-tool-catalog.ts')).href;
  const text=execFileSync(process.env.AGENT_GO_NODE24!,['--import',join(runtime,'node_modules/tsx/dist/loader.mjs'),'--input-type=module','-e',
    `import{collectToolCatalog}from ${JSON.stringify(module)};console.log(JSON.stringify(await collectToolCatalog()));`],
    {encoding:'utf8',stdio:'pipe',env:{...process.env,TSX_TSCONFIG_PATH:join(runtime,'tsconfig.json')}});
  expect(createHash('sha256').update(text).digest('hex')).toBe(DSH_CATALOG_SHA256);
  const declarations=JSON.parse(text).flatMap((entry:any)=>entry.schemas);
  expect(declarations.length).toBe(77);
  for(const declaration of declarations)expect(isBuiltinDeclaration('dsh',declaration)).toBe(true);
},30000);
