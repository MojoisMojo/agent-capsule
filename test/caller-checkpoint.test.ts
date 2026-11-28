import {expect,test} from 'bun:test';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Store,canonical} from '../src/store.ts';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import {codexRecord} from '../src/codex-rollout.ts';
import type {Json,RecordValue} from '../src/types.ts';
import {load} from '../src/image.ts';
const end='Completed business reply';
const meta='Capture this session with Capsule';
const cli=resolve(import.meta.dir,'../src/cli.ts');

for(const host of ['codex','claude'] as const)test(host+' skill captures only the verified previous native turn',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'caller-')));
  try{
    const project=join(root,'research paper'),home=join(root,'home'),capsule=join(home,'.capsule');
    const id=randomUUID(),sibling=randomUUID(),time=new Date().toISOString();
    const pool=host==='codex'?join(home,'.codex/sessions/2026/11/27'):join(home,'.claude/projects',claudeProjectDirectory(project));
    mkdirSync(pool,{recursive:true});mkdirSync(project);writeFileSync(join(project,'paper.tex'),'stable business file');
    const pathFor=(sid:string)=>join(pool,host==='codex'?'rollout-2026-11-27T08-00-00-'+sid+'.jsonl':sid+'.jsonl');
    const args=['pack','current','--harness',host,'--allow-active-caller-turn',...(host==='claude'?['--caller-id',id]:[]),'--json'];
    const cmd='"/skill binding/cap" '+args.join(' ');
    const response=(p:RecordValue)=>codexRecord('response_item',p);
    const event=(type:string)=>codexRecord('event_msg',{type});
    const message=(role:string,text:string)=>({type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]});
    const auth={CODEX_THREAD_ID:host==='codex'?id:undefined,
      CLAUDE_CODE_SESSION_ID:host==='claude'?id:undefined,CLAUDE_SESSION_ID:undefined};
    const env={...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:capsule,...auth};
    const run=(a:string[]=args)=>spawnSync(process.execPath,[cli,...a],{cwd:project,encoding:'utf8',env});
    function rows(sid:string,line:string,includePriorTool=false):RecordValue[]{
      if(host==='codex')return [
        codexRecord('session_meta',{id:sid,cwd:project,timestamp:time,cli_version:'0.166.0-alpha.6',originator:'Codex Desktop'}),
        event('task_started'),response(message('user','Apply my feedback')),response(message('assistant',end)),event('task_complete'),
        event('task_started'),response(message('user',meta)),
        ...(includePriorTool?[response({type:'function_call',name:'exec_command',arguments:'{"cmd":"pwd"}',call_id:'prior'})]:[]),
        response({type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd:line}),call_id:'pkg'})];
      const hash=(v:Json)=>createHash('sha256').update(canonical(v)).digest('hex');
      const head={cwd:project,sessionId:sid,version:'2.1.332',timestamp:time,isSidechain:false};
      const u=randomUUID(),a=randomUUID(),u2=randomUUID(),request=randomUUID();
      const input={role:'user',content:[{type:'text',text:'Apply my feedback'}]};
      const shape={system:[],tools:[]},params={model:'fixture',max_tokens:100};
      return [
        {...head,type:'user',uuid:u,parentUuid:null,message:input},
        {type:'api-request-shape',sessionId:sid,shape,shapeHash:hash(shape)},
        {type:'api-request-blob',sessionId:sid,message:input,hash:hash(input)},
        {type:'api-request',sessionId:sid,id:request,shapeHash:hash(shape),params,keep:0,tail:[hash(input)],cacheControl:[],
          requestDigest:hash({...params,...shape,messages:[input]})},
        {...head,type:'assistant',uuid:a,parentUuid:u,requestRef:request,apiBlockIndex:0,message:{id:'msg-one',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:end}]}},
        {...head,type:'user',uuid:u2,parentUuid:a,message:{role:'user',content:meta}},
        {...head,type:'assistant',uuid:randomUUID(),parentUuid:u2,message:{role:'assistant',stop_reason:'tool_use',content:[
          ...(includePriorTool?[{type:'tool_use',id:'prior',name:'Read',input:{file_path:'business.tex'}}]:[]),
          {type:'tool_use',id:'pkg',name:'Bash',input:{command:line}}]}}
      ];
    }
    function put(sid:string,command:string,prior=false){
      const text=rows(sid,command,prior).map(row=>JSON.stringify(row)+'\n').join('');
      writeFileSync(pathFor(sid),text);return text;
    }
    const original=put(id,cmd);put(sibling,cmd);
    const ok=run();expect(ok.status,ok.stderr).toBe(0);
    const saved=JSON.parse(ok.stdout),store=new Store(join(capsule,'store'));
    expect(saved.source.session).toBe(pathFor(id));
    expect(readFileSync(pathFor(id),'utf8')).toBe(original);
    const restored=load(store,saved.image,join(root,'output'),host);
    const sealed=readFileSync(restored.session,'utf8');
    expect(sealed).toContain(end);expect(sealed).not.toContain(meta);
    expect(sealed).not.toContain('--allow-active-caller-turn');
    const loading:RecordValue[]=rows(id,cmd);
    const tail=loading.pop()!;
    if(host==='codex'){
      loading.push(response({type:'function_call',name:'exec_command',call_id:'read-skill',
        arguments:JSON.stringify({cmd:'cat '+join(home,'.codex/skills/capsule/SKILL.md')})}),
        response({type:'function_call_output',call_id:'read-skill',output:'Skill documentation'}),
        response({type:'custom_tool_call',name:'exec',call_id:'capture',
          input:'text(await tools.exec_command('+JSON.stringify({cmd})+'))'}));
    }else{
      const skill=randomUUID(),result=randomUUID();
      loading.push({...tail,uuid:skill,message:{role:'assistant',content:[{type:'tool_use',name:'Skill',id:'load',input:{skill:'capsule'}}]}},
        {...tail,type:'user',uuid:result,parentUuid:skill,message:{role:'user',content:[{type:'tool_result',tool_use_id:'load',content:'Skill documentation'}]}},
        {...tail,parentUuid:result});
    }
    writeFileSync(pathFor(id),loading.map(r=>JSON.stringify(r)+'\n').join(''));
    const afterSkill=run();expect(afterSkill.status,afterSkill.stderr).toBe(0);
    for(const directory of [JSON.stringify(project),"'"+project+"'",'.']){
      put(id,'cd '+directory+' && '+cmd);
      const result=run();expect(result.status,result.stderr).toBe(0);
    }
    if(host==='claude'){
      for(const [envName,provided,literal] of [
        ['CLAUDE_CODE_SESSION_ID','','""'],
        ['CLAUDE_CODE_SESSION_ID','','"${CLAUDE_SESSION_ID}"'],
        ['CLAUDE_SESSION_ID','  ','"  "'],
      ] as const){
        const cliArgs=args.map(arg=>arg===id?provided:arg);
        put(id,cmd.replace(id,literal));
        const single={...env,CLAUDE_CODE_SESSION_ID:undefined,CLAUDE_SESSION_ID:undefined,[envName]:id};
        const fallback=spawnSync(process.execPath,[cli,...cliArgs],{cwd:project,encoding:'utf8',env:single});
        expect(fallback.status,fallback.stderr).toBe(0);
      }
    }
    const beforeRejection=store.readRef('current');
    for(const [shell,prior] of [['echo '+JSON.stringify(cmd),false],[cmd,true],[cmd+' && pwd',false],
      ['cd '+JSON.stringify(root)+' && '+cmd,false],
      ['cd '+JSON.stringify(project)+' && pwd && '+cmd,false],
      ['cd "$(pwd)" && '+cmd,false],
      ['cd . && '+cmd.replace('/skill binding/cap','$(pwd)/cap'),false]] as const){
      put(id,shell,prior);const bad=run();expect(bad.status,bad.stderr).toBe(1);
      expect(bad.stderr).toContain('not a single active Capsule caller');expect(store.readRef('current')).toBe(beforeRejection);
    }
    if(host==='codex'){
      const first=rows(id,cmd);
      writeFileSync(pathFor(id),[first[0],...first.slice(5)].map(r=>JSON.stringify(r)+'\n').join(''));
      expect(run().stderr).toContain('preceding completed business turn');
    }
    rmSync(pathFor(id));
    const noFallback=run();expect(noFallback.status).toBe(1);expect(noFallback.stderr).toContain('locate the caller');
  }finally{rmSync(root,{recursive:true,force:true});}
},50000);
