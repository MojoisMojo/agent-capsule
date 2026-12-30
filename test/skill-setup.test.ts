import {expect,test} from 'bun:test';
import {version} from '../package.json' with {type:'json'};
import {harnessCatalog,registeredHarnesses} from '../src/harnesses/catalog.ts';
import {dshIntegration} from '../src/harnesses/dsh/integration.ts';
import {hostIntegrations} from '../src/harnesses/install-registry.ts';
import {setupCapsule,setupText} from '../src/host-setup.ts';
import {spawn,spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const cli=resolve(import.meta.dir,'../src/cli.ts');

function fixture(){
  const scratch=process.env.AGENT_GO_TEST_TMP;
  if(!scratch)throw new Error('Run skill setup tests under srt');
  const root=mkdtempSync(join(scratch,'chat-setup-'));
  const env={...process.env,PATH:join(root,'empty-path'),HOME:join(root,"Lee's home"),CODEX_HOME:join(root,'custom codex'),CLAUDE_CONFIG_DIR:join(root,'custom claude'),CAPSULE_HOME:join(root,"Capsule's state")};
  const setup=()=>spawnSync(process.execPath,[cli,'setup','--skills','--json'],{cwd:root,env,encoding:'utf8'});
  const call=(...args:string[])=>{
    const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:root,env,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);return JSON.parse(result.stdout);
  };
  return {root,env,setup,call,close:()=>rmSync(root,{recursive:true,force:true})};
}

test('default setup skips missing clients and Capsule-only files do not establish client presence',()=>{
  const f=fixture();
  try{
    const {CODEX_HOME:codex,CLAUDE_CONFIG_DIR:claude}=f.env;
    const absent=f.call('setup');
    expect(absent.installed).toEqual([]);
    for(const dir of [codex,claude])expect(existsSync(dir)).toBe(false);
    expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
    const explicit=f.call('setup','--skills');
    expect(explicit.installed).toHaveLength(8);
    const report=f.call('doctor');
    expect(report.integrations).toMatchObject({codexSkill:true,claudeSkill:true});
    for(const name of ['codex','claude']){
      expect(report.harnesses.find((item:{name:string})=>item.name===name).installed).toBe(false);
      expect(f.call('setup').hosts[name].status).toBe('skipped');
    }
    mkdirSync(join(codex,'skills','review'));
    writeFileSync(join(claude,'settings.json'),'{}');
    const detected=f.call('setup');
    for(const name of ['codex','claude'])expect(detected.hosts[name].status).toBe('already-installed');
  }finally{f.close();}
});

test('doctor checks the bytes of both Skills and both command aliases',()=>{
  const f=fixture();
  try{
    const {CODEX_HOME:codex,CLAUDE_CONFIG_DIR:claude}=f.env;
    f.call('setup','--skills');
    for(const [field,path] of [['codexSkill',join(codex,'skills/capsule/SKILL.md')],['codexSkill',join(codex,'skills/cap/SKILL.md')],
      ['claudeSkill',join(claude,'skills/capsule/SKILL.md')],['claudeSkill',join(claude,'commands/cap.md')]]){
      const original=readFileSync(path);
      writeFileSync(path,'');expect(f.call('doctor').integrations[field]).toBe(false);
      writeFileSync(path,'damaged');expect(f.call('doctor').integrations[field]).toBe(false);
      writeFileSync(path,original);
    }
    expect(f.call('doctor').integrations).toMatchObject({codexSkill:true,claudeSkill:true});
  }finally{f.close();}
},15000);

test('installed chat recipes can check client readiness and prepare a Markdown report',()=>{
  const f=fixture();
  try{
    mkdirSync(join(f.env.HOME,'.gemini','antigravity'),{recursive:true});
    const setup=f.call('setup','--skills');
    expect(setup.hosts.antigravity.status).toBe('installed');
    const recipes=setup.installed.filter((path:string)=>path.endsWith('SKILL.md')||path.endsWith('cap.md'));
    expect(recipes).toHaveLength(5);
    for(const path of recipes){
      const text=readFileSync(path,'utf8');
      expect(text).toContain(' doctor --json`');
      expect(text).toContain(' doctor --report`');
      expect(text).not.toMatch(/doctor [^`\n]*(?:--json.*--report|--report.*--json)/);
    }
    const run=(flag:string)=>{
      const result=spawnSync(setup.command,['doctor',flag],{cwd:f.root,env:f.env,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);
      return result.stdout;
    };
    expect(JSON.parse(run('--json')).integrations).toMatchObject({codexSkill:true,claudeSkill:true,antigravitySkill:true});
    expect(run('--report')).toStartWith('## Capsule diagnostics');
  }finally{f.close();}
});

test('explicit Pi setup alone does not establish client presence',()=>{
  const f=fixture();
  try{
    const state=join(f.env.HOME,'.pi','agent'),settings=join(state,'settings.json');
    const pi=(report:ReturnType<typeof f.call>)=>report.harnesses.find((item:{name:string})=>item.name==='pi');
    expect(f.call('setup','--pi').pi.status).toBe('installed');
    expect(existsSync(join(f.env.HOME,'.config','pi','skills'))).toBe(false);
    expect(existsSync(join(state,'skills'))).toBe(false);
    const report=f.call('doctor');
    expect(pi(report).installed).toBe(false);
    expect(report.integrations.piExtension).toBe(true);
    expect(f.call('setup').pi.status).toBe('skipped');
    expect(f.call('setup','--pi').pi.status).toBe('already-installed');

    const original=readFileSync(settings,'utf8'),{packages}=JSON.parse(original);
    for(const config of [{packages,theme:'dark'},{packages:[...packages,'npm:other']},{packages:['npm:other']}]){
      writeFileSync(settings,JSON.stringify(config));
      expect(pi(f.call('doctor')).installed).toBe(true);
    }
    writeFileSync(settings,original);
    mkdirSync(f.env.PATH);
    symlinkSync(process.execPath,join(f.env.PATH,'pi'));
    expect(pi(f.call('doctor')).installed).toBe(true);
    rmSync(join(f.env.PATH,'pi'));
    mkdirSync(join(state,'sessions'));
    expect(pi(f.call('doctor')).installed).toBe(true);
    rmSync(join(state,'sessions'),{recursive:true});
    rmSync(join(state,'.capsule-extension.json'));
    expect(pi(f.call('doctor')).installed).toBe(true);
  }finally{f.close();}
});

test('--skills includes detected Antigravity and leaves absent clients’ Gemini directories untouched',()=>{
  const f=fixture();
  try{
    const gemini=join(f.env.HOME,'.gemini');
    expect(f.call('setup','--skills').antigravity.status).toBe('skipped');
    expect(existsSync(gemini)).toBe(false);
    mkdirSync(join(gemini,'antigravity'),{recursive:true});
    const setup=f.call('setup','--skills');
    expect(setup.hosts.antigravity.status).toBe('installed');
    expect(setup.pi.status).toBe('skipped');
    expect(f.call('doctor').integrations.antigravitySkill).toBe(true);
    expect(f.call('setup','--skills').antigravity.status).toBe('already-installed');
  }finally{f.close();}
});

test('Pi setup compares actual npm and local versions and preserves package filters on upgrade',()=>{
  const f=fixture();
  try{
    const state=join(f.env.HOME,'.pi','agent'),settings=join(state,'settings.json');
    const dir=join(state,'npm','node_modules','agent-capsule');
    mkdirSync(join(dir,'lib'),{recursive:true});
    writeFileSync(join(dir,'lib','pi.js'),'export default {};');
    const put=(installed:string)=>writeFileSync(join(dir,'package.json'),
      JSON.stringify({name:'agent-capsule',version:installed,pi:{extensions:['./lib/pi.js']}}));
    const filters={extensions:['lib/*.js'],skills:[]};
    for(const source of ['npm:agent-capsule@1.0.1',dir]){
      const original=JSON.stringify({theme:'dark',packages:['npm:other',{source,...filters}]});
      writeFileSync(settings,original);
      for(const current of [version,'1.12.0','99.0.0']){
        put(current);
        expect(f.call('setup','--pi').pi.status).toBe('already-installed');
        expect(readFileSync(settings,'utf8')).toBe(original);
      }
      const previous=source===dir?version+'-rc.1':'1.0.1';
      put(previous);
      const upgraded=f.call('setup',...source===dir?['--pi']:[]).pi;
      expect(upgraded).toMatchObject({status:'installed',restartRequired:true});
      expect(upgraded.reason).toContain('from '+previous+' to '+version);
      expect(JSON.parse(readFileSync(settings,'utf8'))).toEqual({theme:'dark',packages:['npm:other',
        {source:resolve(import.meta.dir,'..'),...filters}]});
      expect(f.call('setup','--pi').pi.status).toBe('already-installed');
    }
    put('1.0.1');
    for(const filter of [{extensions:[]},{autoload:false},{extensions:['!**/pi.js']},{extensions:['-lib/pi.js']}]){
      const original=JSON.stringify({packages:[{source:dir,...filter}]});
      writeFileSync(settings,original);
      expect(f.call('setup','--pi').pi.reason).toContain('disabled');
      expect(readFileSync(settings,'utf8')).toBe(original);
      expect(f.call('doctor').integrations.piExtension).toBe(false);
    }
  }finally{f.close();}
});

test('Pi setup respects explicit extension filters on local and npm Capsule entries',()=>{
  const f=fixture();
  try{
    const pi=join(f.env.HOME,'.pi','agent'),settings=join(pi,'settings.json');
    f.call('setup','--pi');
    const local=JSON.parse(readFileSync(settings,'utf8')).packages[0];
    const modules=join(pi,'npm','node_modules');
    mkdirSync(modules,{recursive:true});symlinkSync(local,join(modules,'agent-capsule'),'dir');
    for(const source of [local,'npm:agent-capsule@1.0.0']){
      const disabled=JSON.stringify({theme:'dark',packages:[{source,extensions:[],skills:[]}]});
      writeFileSync(settings,disabled);
      expect(f.call('doctor').integrations.piExtension).toBe(false);
      const result=f.call('setup','--pi').pi;
      expect(result.status).toBe('skipped');expect(result.reason).toContain('disabled');
      expect(readFileSync(settings,'utf8')).toBe(disabled);
    }
    writeFileSync(settings,JSON.stringify({packages:[{source:local,skills:[]},{source:'npm:other',extensions:[]}]}));
    expect(f.call('doctor').integrations.piExtension).toBe(true);
    expect(f.call('setup','--pi').pi.status).toBe('already-installed');
  }finally{f.close();}
});

test('setup binds both chat hosts and Codex aliases to an executable even on a GUI shell without PATH',()=>{
  const f=fixture();
  try{
    const result=f.setup();
    expect(result.status,result.stderr).toBe(0);
    const report=JSON.parse(result.stdout);
    expect(report.installed.length).toBe(8);
    const read=(dir:string,file:string)=>readFileSync(join(dir,file),'utf8');
    const codex=read(f.env.CODEX_HOME,'skills/capsule/SKILL.md');
    const alias=read(f.env.CODEX_HOME,'skills/cap/SKILL.md');
    const claude=read(f.env.CLAUDE_CONFIG_DIR,'skills/capsule/SKILL.md');
    const slash=read(f.env.CLAUDE_CONFIG_DIR,'commands/cap.md');
    expect(codex).toMatch(/^name: capsule$/m);expect(alias).toMatch(/^name: cap$/m);
    expect(alias).toMatch(/^description: Explicit \$cap shortcut/m);
    expect(alias.slice(alias.indexOf('\n# Capsule'))).toBe(codex.slice(codex.indexOf('\n# Capsule')));
    expect(codex).toContain('CODEX_THREAD_ID');
    expect(codex).not.toContain('--caller-id');
    expect(codex).not.toContain('CLAUDE_SESSION_ID');
    expect(claude).toContain('--caller-id');
    expect(claude).not.toContain('CODEX_THREAD_ID');
    expect(claude).not.toContain('codex resume');
    expect(slash).toContain('$ARGUMENTS');
    for(const rendered of [codex,alias,claude,slash]){
      expect(rendered).not.toContain('{{CAP}}');
      expect(rendered).not.toMatch(/^cap /m);
    }
    // Invoke the shell-quoted launcher copied verbatim from the installed recipe.
    const call=codex.match(/^(.+) save --harness codex --allow-active-caller-turn -o .* --json$/m)![1];
    for(const verb of ['move --harness codex','move SESSION_ID --dir','sessions -a --json','load "','inspect "','save --share -w none -s none --from IMAGE_ID']){
      expect(codex).toContain(call+' '+verb);
    }
    expect(claude).toContain(call+' save --harness claude');
    expect(codex).toContain(call+' update --yes --expected VERSION`, then separately `'+call+' doctor --json');
    expect(codex).not.toContain(' && ');
    for(const file of report.installed.filter((file:string)=>file.endsWith('.md')&&!file.endsWith('README.md'))){
      const target=readFileSync(file,'utf8').match(/\]\(([^)]+recall\/README\.md|recall\/README\.md)\)/)?.[1];
      expect(target).toBeTruthy();
      const guide=readFileSync(resolve(file,'..',target!),'utf8');
      expect(readFileSync(file,'utf8')).toContain(call+' history --status --json');
      expect(guide).toContain(call+' history --status --json');
      expect(guide).toContain(call+' recall --list-hosts --json');
      expect(guide).toContain(call+' recall --pick-hosts 2,5,9-12 --list-id LIST_ID --json');
      expect(guide).toContain(call+' recall --except-hosts 3,8 --list-id LIST_ID --json');
      expect(guide).toContain(call+' recall --local --json');
      expect(guide).toContain(call+' recall --host laptop --host devbox --json');
      expect(guide).toContain(call+' recall --pick-hosts 1-5 --list-id LIST_ID --json');
      expect(guide).not.toContain(call+' recall --all-hosts --json');
      expect(guide).not.toContain(call+' recall --json');
      expect(guide).toContain(call+' recall export --index --json');
      expect(guide).toContain('conversations.json');
      expect(guide).toContain('MyActivity.json');
      expect(guide).toContain('https://takeout.google.com/');
      expect(guide).toContain('--source local');
      expect(guide).toContain('searchable: true');
      expect(guide).toContain(call+' history --json');
      expect(guide).toContain(call+' history --session ID --json');
      expect(readFileSync(file,'utf8')).not.toContain(call+' recall --json');
    }
    expect(codex).toContain('Launcher: `'+call+'`');
    const help=spawnSync('/bin/sh',['-c',call+' --help'],{env:{...f.env,PATH:'/no-command-search'},encoding:'utf8'});
    expect(help.status,help.stderr).toBe(0);expect(help.stdout).toContain('save [1|id]');
    expect(JSON.parse(f.setup().stdout)).toMatchObject({command:report.command,installed:[],existing:report.installed});
    expect(existsSync(join(f.env.HOME,'.codex'))).toBe(false);
  }finally{f.close();}
});

test('first chat lists project sessions through the installed launcher without a global CLI or history collection',()=>{
  const f=fixture();
  try{
    const pool=join(f.env.CODEX_HOME,'sessions','2025','01','01');
    mkdirSync(pool,{recursive:true});
    const project=join(f.root,'project');
    const seed=spawnSync(process.execPath,[resolve(import.meta.dir,'../examples/quickstart/setup.ts'),f.root],{env:f.env,encoding:'utf8'});
    expect(seed.status,seed.stderr).toBe(0);
    const setup=f.call('setup');
    expect(setup.hosts.codex.status).toBe('installed');
    const run=(...args:string[])=>{
      const result=spawnSync(setup.command,[...args,'--json'],{cwd:project,env:f.env,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    };
    expect(run('doctor').integrations.codexSkill).toBe(true);
    const list=()=>run('sessions','--dir',project).sessions;
    expect(list()).toEqual([]);
    const rollout=readFileSync(join(f.root,'rollout.jsonl'),'utf8');
    writeFileSync(join(pool,'rollout-example.jsonl'),rollout);
    const sessions=list();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({id:JSON.parse(rollout.split('\n')[0]).payload.id,harness:'codex',status:'ready',index:1});
    expect(sessions[0].firstMessage).toStartWith('Review the evidence');
    expect(run('history','--status')).toMatchObject({hasHistory:false,needsRecall:true});
    expect(existsSync(join(f.env.CAPSULE_HOME,'history'))).toBe(false);
  }finally{f.close();}
});

test('installed conversation-only and text-sharing recipes strip Git changes and project rules',()=>{
  const f=fixture();
  try{
    const env={...f.env,PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1'};
    const project=join(f.root,'project'),receiver=join(f.root,'receiver');
    const run=(cwd:string,command:string,...args:string[])=>{
      const result=spawnSync(command,args,{cwd,env,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);
      return result.stdout;
    };
    run(f.root,process.execPath,resolve(import.meta.dir,'../examples/quickstart/setup.ts'),f.root);
    mkdirSync(join(env.HOME,'Desktop'),{recursive:true});
    const git=(...args:string[])=>run(project,'git',...args);
    git('init','-q','-b','fixture');
    git('add','.');
    git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','base');
    git('clone','-q','.',receiver);
    const rules=join(receiver,'AGENTS.md'),original=readFileSync(rules,'utf8');
    writeFileSync(join(project,'AGENTS.md'),'Local rule');
    git('add','AGENTS.md');
    writeFileSync(join(project,'mentor-private.txt'),'Local revision');
    writeFileSync(join(project,'extra.txt'),'Untracked');
    const cliJson=(...args:string[])=>JSON.parse(run(project,process.execPath,cli,...args,'--json'));
    cliJson('setup','--skills');
    cliJson('save','--session',join(f.root,'rollout.jsonl'),'--harness','codex','-o',join(env.HOME,'Desktop/team-agent.capsule'));
    const lines=readFileSync(join(env.CODEX_HOME,'skills/cap/SKILL.md'),'utf8').split('\n');
    const execute=(verb:string,values:Record<string,string>={})=>{
      let line=lines.find(line=>line.includes('/bin/cap')&&line.includes(' '+verb+' ')&&line.endsWith(' --json'));
      if(!line)throw new Error('Missing recipe for '+verb);
      for(const [key,value] of Object.entries(values))line=line.replace(key,value);
      return JSON.parse(run(receiver,'/bin/sh','-c',line));
    };
    const source=execute('inspect');
    expect(source.workspaceMode).toBe('git');
    expect(source.gitState).toBeDefined();
    expect(source.resources).toBeDefined();
    const imported=execute('import');
    const copy=execute('save --from',{SOURCE_REF:imported.ref});
    const checked=execute('inspect CHAT_REF',{CHAT_REF:copy.ref});
    const shared=execute('save --share',{IMAGE_ID:imported.image,'1,3-4':'1'});
    const text=cliJson('inspect',shared.archive);
    expect(text.content.chat).toBe('text');
    expect(text.turns).toBe(1);
    for(const info of [checked,text]){
      expect(info).toMatchObject({workspaceMode:'none',workspaceFiles:0,skills:[],content:{skills:'none'}});
      expect(info.gitState).toBeUndefined();
      expect(info.resources).toBeUndefined();
    }
    const loaded=execute('load CHAT_REF',{CHAT_REF:copy.ref});
    expect(readFileSync(loaded.session,'utf8')).toContain('Review the evidence');
    expect(run(receiver,'git','status','--porcelain')).toBe('');
    expect(readFileSync(rules,'utf8')).toBe(original);
  }finally{f.close();}
},15000);

test('setup preserves independent skills, edited installed skills and redirected destinations',()=>{
  const f=fixture();
  try{
    const dir=join(f.env.CLAUDE_CONFIG_DIR,'commands'),file=join(dir,'cap.md');
    mkdirSync(dir,{recursive:true});writeFileSync(file,'My own command');
    expect(f.setup().status).toBe(1);expect(readFileSync(file,'utf8')).toBe('My own command');
    expect(existsSync(join(f.env.CODEX_HOME,'skills/cap/SKILL.md'))).toBe(false);
    rmSync(file);
    symlinkSync(f.root,file);expect(f.setup().status).toBe(1);rmSync(file);
    expect(f.setup().status).toBe(0);
    writeFileSync(file,'My edited command');
    expect(f.setup().status).toBe(1);expect(readFileSync(file,'utf8')).toBe('My edited command');
  }finally{f.close();}
});

test('two hosts setting up the same home concurrently publish one complete set',async()=>{
  const f=fixture();
  try{
    const run=async()=>{
      const child=spawn(process.execPath,[cli,'setup','--skills','--json'],{cwd:f.root,env:f.env,stdio:['ignore','pipe','pipe']});
      let stdout='',stderr='';
      child.stdout.on('data',chunk=>{stdout+=chunk;});child.stderr.on('data',chunk=>{stderr+=chunk;});
      const code=await new Promise((ok,fail)=>{child.once('close',ok);child.once('error',fail);});
      expect(code,stderr).toBe(0);return JSON.parse(stdout);
    };
    const results=await Promise.all([run(),run()]);
    expect(results.map(r=>r.installed.length).sort()).toEqual([0,8]);
    expect(results[0].command).toBe(results[1].command);
  }finally{f.close();}
});

test('one-prompt setup preserves disabled plugins and user settings while respecting package locks',()=>{
  const f=fixture();
  try{
    const pi=join(f.env.HOME,'.pi/agent'),dsh=join(f.env.HOME,'.dsh'),profile=join(dsh,'profiles/desktop');
    const env={...f.env,PATH:'/no-host-binaries',DSH_HOME:dsh,PI_CODING_AGENT_DIR:pi};
    const call=(...argv:string[])=>{
      const result=spawnSync(process.execPath,[cli,...argv,'--json'],{env,cwd:f.root,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);
      return JSON.parse(result.stdout);
    };
    mkdirSync(profile,{recursive:true});mkdirSync(pi,{recursive:true});
    for(const dir of [f.env.CODEX_HOME,f.env.CLAUDE_CONFIG_DIR])mkdirSync(join(dir,'sessions'),{recursive:true});
    writeFileSync(join(pi,'settings.json'),JSON.stringify({theme:'dark',packages:[{source:'npm:other',skills:[]}]}));
    const manifest=join(profile,'package.json'),patch=join(profile,'cordis.patch.yml');
    writeFileSync(manifest,JSON.stringify({name:'custom',dsh:{profile:{bundles:['existing-bundle']}},dependencies:{other:'2.0.1'}}));
    writeFileSync(patch,'# personal configuration\n- id: agent-capsule\n  disabled: true\n');
    writeFileSync(join(profile,'lock'),String(process.pid));mkdirSync(join(pi,'settings.json.lock'));
    const blocked=call('setup');
    expect(blocked.dshDesktop.status).toBe('skipped');
    expect(blocked.dshDesktop.reason).toContain('disabled');
    expect(readFileSync(join(profile,'lock'),'utf8')).toBe(String(process.pid));
    expect(blocked.pi.status).toBe('locked');
    rmSync(join(profile,'lock'));mkdirSync(join(profile,'.plugin-manager'));
    writeFileSync(join(profile,'.plugin-manager/run.json'),JSON.stringify({pid:process.pid,grouped:false}));
    expect(call('setup','--dsh-desktop').dshDesktop.status).toBe('locked');
    rmSync(join(profile,'.plugin-manager/run.json'));rmSync(join(pi,'settings.json.lock'),{recursive:true});
    const installed=call('setup');
    expect(installed.dshDesktop.status).toBe('skipped');
    expect(installed.pi).toEqual({status:'installed',restartRequired:true});
    expect(JSON.parse(readFileSync(manifest,'utf8'))).toMatchObject({name:'custom',dependencies:{other:'2.0.1'},dsh:{profile:{bundles:['existing-bundle']}}});
    expect(readFileSync(patch,'utf8')).toBe('# personal configuration\n- id: agent-capsule\n  disabled: true\n');
    const settings=JSON.parse(readFileSync(join(pi,'settings.json'),'utf8'));
    expect(settings.theme).toBe('dark');expect(settings.packages[0]).toEqual({source:'npm:other',skills:[]});
    const again=call('setup');
    expect(again.dshDesktop.status).toBe('skipped');
    expect(again.pi.status).toBe('already-installed');expect(call('setup','--skills').pi.status).toBe('skipped');
    const doctor=call('doctor');
    expect(doctor.integrations).toEqual({antigravitySkill:false,launcherPath:true,codexSkill:true,claudeSkill:true,dshDesktopPlugin:false,dshWebPlugin:false,piExtension:true,piRoamPlugin:false,piRoamSkill:false,dshProfile:'desktop',dshPlugin:false});
    for(const name of registeredHarnesses){
      const present=['pi','dsh','claude','codex'].includes(name);
      expect(doctor.harnesses.find((h:{name:string})=>h.name===name).installed).toBe(present);
    }
    expect(again.hosts.t3code.status).toBe('skipped');
    expect(doctor.harnesses.find((h:{name:string})=>h.name==='pi-roam')).toMatchObject({installed:false,canReceive:true});
    expect(readFileSync(join(f.env.CODEX_HOME,'skills/cap/SKILL.md'),'utf8')).toContain('Launcher: `');
  }finally{f.close();}
});

test('a moved development checkout rebinds owned entries and leaves unrelated packages and Pi filters intact',()=>{
  const f=fixture();
  try{
    const pi=join(f.root,'pi'),dsh=join(f.root,'dsh'),profile=join(dsh,'profiles','desktop');
    const env={...f.env,PI_CODING_AGENT_DIR:pi,DSH_HOME:dsh,PATH:'/no-host-binaries'};
    const invoke=(...args:string[])=>spawnSync(process.execPath,[cli,...args,'--json'],{cwd:f.root,env,encoding:'utf8'});
    const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
    const put=(p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v));
    expect(dshIntegration.install(dsh,true).status).toBe('installed');
    expect(invoke('setup','--pi').status).toBe(0);
    const manifest=join(profile,'package.json'),link=join(profile,'node_modules/agent-capsule');
    const state=join(pi,'settings.json'),receipt=join(pi,'.capsule-extension.json');
    const original=read(state).packages[0];
    const former=join(f.root,'removed-prefix','node_modules/agent-capsule');
    const m=read(manifest);m.dependencies['agent-capsule']='link:'+former;put(manifest,m);
    rmSync(link);symlinkSync(former,link);
    put(receipt,{source:former});
    put(state,{packages:[{source:former,skills:[]},'../a-different-package']});
    const unavailable=JSON.parse(invoke('doctor').stdout).integrations;
    expect(unavailable.dshDesktopPlugin).toBe(false);expect(unavailable.piExtension).toBe(false);
    expect(dshIntegration.install(dsh,true).status).toBe('installed');
    const moved=invoke('setup','--pi');
    expect(moved.status,moved.stderr).toBe(0);
    expect(JSON.parse(moved.stdout)).toMatchObject({pi:{status:'installed'}});
    expect(read(manifest).dependencies['agent-capsule']).toBe('link:'+original);
    expect(read(state).packages).toEqual([{source:original,skills:[]},'../a-different-package']);
    const ready=JSON.parse(invoke('doctor').stdout).integrations;
    expect(ready.dshDesktopPlugin).toBe(true);expect(ready.piExtension).toBe(true);
    rmSync(link);symlinkSync(join(f.root,'different-broken-link'),link);
    expect(()=>dshIntegration.install(dsh,true)).toThrow('Repair or remove it in the DSH plugin manager');
  }finally{f.close();}
});

test('Antigravity App and CLI share an owned /cap Skill with the correct launcher',()=>{
  const f=fixture();
  try{
    const env={...f.env,PATH:'/no-host-binaries'};
    const run=(...args:string[])=>spawnSync(process.execPath,[cli,...args,'--json'],{env,cwd:f.root,encoding:'utf8'});
    const read=(...args:string[])=>{
      const reply=run(...args);
      expect(reply.status,reply.stderr).toBe(0);
      return JSON.parse(reply.stdout);
    };
    const state=join(env.HOME,'.gemini','antigravity');
    const skill=join(env.HOME,'.gemini','config','skills','cap','SKILL.md');
    expect(read('setup','--antigravity').antigravity.status).toBe('installed');
    expect(existsSync(env.CODEX_HOME)).toBe(false);
    expect(existsSync(state)).toBe(false);
    const installed=readFileSync(skill,'utf8');
    expect(installed).toMatch(/^name: cap$/m);
    expect(installed).not.toContain('{{CAP}}');
    expect(installed).not.toMatch(/^cap /m);
    expect(read('doctor').integrations.antigravitySkill).toBe(true);
    mkdirSync(state,{recursive:true});
    expect(read('setup').antigravity.status).toBe('already-installed');
    expect(read('doctor').harnesses.find((h:{name:string})=>h.name==='antigravity')).toMatchObject({installed:true,state,canReceive:false});
    writeFileSync(skill,installed+'Local instructions\n');
    expect(read('doctor').integrations.antigravitySkill).toBe(false);
    expect(run('setup','--antigravity').status).toBe(1);
    expect(readFileSync(skill,'utf8')).toBe(installed+'Local instructions\n');
  }finally{f.close();}
});

test('selecting multiple Skill hosts preflights all files before publishing the shared launcher',()=>{
  const f=fixture();
  try{
    const userHome=f.env.HOME, profile=join(userHome,'.gemini','config','skills','cap');
    mkdirSync(profile,{recursive:true});
    writeFileSync(join(profile,'SKILL.md'),'Independent override');
    const run=()=>spawnSync(process.execPath,[cli,'setup','--skills','--antigravity','--json'],{cwd:f.root,env:f.env,encoding:'utf8'});
    expect(run().status).toBe(1);
    for(const path of [join(f.env.CODEX_HOME,'skills/cap/SKILL.md'),join(f.env.CLAUDE_CONFIG_DIR,'commands/cap.md'),
      join(f.env.CAPSULE_HOME,'bin/cap')])expect(existsSync(path)).toBe(false);
    expect(readFileSync(join(profile,'SKILL.md'),'utf8')).toBe('Independent override');
    rmSync(join(profile,'SKILL.md'));
    const installs=JSON.parse(run().stdout);
    for(const host of ['claude','codex','antigravity'])expect(installs.hosts[host].status).toBe('installed');
    expect(installs.hosts.dsh).toEqual(installs.dshDesktop);
    expect(installs.hosts.pi).toEqual(installs.pi);
    expect(installs.hosts.antigravity).toEqual(installs.antigravity);
    const again=JSON.parse(run().stdout);
    expect(again.installed).toEqual([]);
    expect(again.existing).toHaveLength(10);
  }finally{f.close();}
});

test('every host declares a distinct doctor receipt and an installer matching its catalog',()=>{
  const healthFields=new Set<string>();
  for(const id of registeredHarnesses){
    const integration=hostIntegrations[id];
    expect(healthFields.has(integration.healthField)).toBe(false);
    healthFields.add(integration.healthField);
    expect(integration.kind).toBe(harnessCatalog[id].setup);
    expect(integration.option).toBeTruthy();
  }
});

test('raw skill recipes use a runnable default launcher and include self-bootstrap guidance',()=>{
  for(const host of ['codex','claude','antigravity']){
    const raw=readFileSync(resolve(import.meta.dir,'../skills',host,'SKILL.md'),'utf8');
    expect(raw).not.toContain('{{CAP}}');
    expect(raw).toContain('~/.capsule/bin/cap');
    expect(raw).toContain('npm install -g agent-capsule');
  }
});

test('setupText and setup JSON errors give actionable recovery steps for locks and edited files',()=>{
  const f=fixture();
  try{
    const dsh=join(f.root,'dsh'),profile=join(dsh,'profiles','desktop'),pi=join(f.root,'pi');
    mkdirSync(profile,{recursive:true});mkdirSync(pi,{recursive:true});
    writeFileSync(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:[]}},dependencies:{}}));
    writeFileSync(join(profile,'lock'),'999999\n');
    const staleLock=dshIntegration.install(dsh,false,'desktop',{desktop:true,web:false,bundled:undefined,webCli:undefined,live:[]});
    expect(staleLock.status).toBe('locked');
    expect(staleLock.reason).toContain('Do not delete the lock file manually');
    writeFileSync(join(profile,'lock'),String(process.pid)+'\n');
    mkdirSync(join(profile,'.plugin-manager'),{recursive:true});
    writeFileSync(join(profile,'.plugin-manager','run.json'),JSON.stringify({pid:process.pid,grouped:false}));
    const activeLock=dshIntegration.install(dsh,false,'desktop',{desktop:true,web:false,bundled:undefined,webCli:undefined,live:[]});
    expect(activeLock.status).toBe('locked');
    expect(activeLock.reason).toContain('cap setup --dsh-desktop');
    const fakeResult={
      command:join(f.env.CAPSULE_HOME,'bin','cap'),installed:[],existing:[],
      hosts:{t3code:{status:'skipped',restartRequired:false},pi:{status:'locked',restartRequired:false,reason:'Pi settings are locked by another process.'},dsh:activeLock,codex:{status:'skipped',restartRequired:false},claude:{status:'skipped',restartRequired:false},antigravity:{status:'skipped',restartRequired:false},'pi-roam':{status:'skipped',restartRequired:false}},
      piRoam:{status:'skipped',restartRequired:false},
      antigravity:{status:'skipped',restartRequired:false},
      dshDesktop:staleLock,
      dshWeb:{status:'skipped',restartRequired:false,reason:'DSH Web setup requires pnpm.'},
      pi:{status:'locked',restartRequired:false,reason:'Pi settings are locked by another process.'},
      dshProfile:'desktop',
    } as ReturnType<typeof setupCapsule>;
    const rendered=setupText(fakeResult,{columns:100});
    expect(rendered).toContain('Never delete the lock file manually');
    expect(rendered).toContain('cap setup --dsh-desktop');
    expect(rendered).toContain('cap setup --dsh-profile web');
    expect(rendered).toContain('cap setup --pi');
    expect(rendered).toContain('cap doctor');

    const conflictDir=join(f.env.CLAUDE_CONFIG_DIR,'commands');
    mkdirSync(conflictDir,{recursive:true});
    writeFileSync(join(conflictDir,'cap.md'),'My edited command');
    const failed=f.setup();
    expect(failed.status).toBe(1);
    const body=JSON.parse(failed.stderr);
    expect(body.code).toBe('SETUP_FILE_CONFLICT');
    expect(body.next).toContain('cap setup');
  }finally{f.close();}
});
