// Node on Windows. Pass the unpacked npm package or a built checkout.
// Synthetic user profiles only. No live clients or SSH connections.
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const {closeSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,renameSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,dirname,resolve}=require('node:path');
const {DatabaseSync}=require('node:sqlite');
assert.equal(process.platform,'win32');
const root=mkdtempSync(join(tmpdir(),'capsule-win-'));
const first=join(root,"用户 A's profile"),second=join(root,'用户 B');
const cli=resolve(process.argv[2]||'.','lib','bin.cjs');
const archive=join(root,'my chats.hcapsule');
function run(home,argv,cmd=false,capsuleHome,appdata=join(home,'AppData','Roaming'),shellHome){
  const env={USERPROFILE:home,SystemRoot:process.env.SystemRoot,COMSPEC:process.env.ComSpec,
    TEMP:root,TMP:root,PATH:dirname(process.execPath),CAPSULE_NO_UPDATE_CHECK:'1'};
  if(appdata!==null)env.APPDATA=appdata;
  if(capsuleHome)env.CAPSULE_HOME=capsuleHome;
  if(shellHome!==undefined)env.HOME=shellHome;
  const out=join(root,'out'),err=join(root,'err');
  const fd=openSync(out,'w'),log=openSync(err,'w');
  let result;
  try{
    result=spawnSync(cmd?process.env.ComSpec:process.execPath,
      cmd?['/d','/c','.capsule\\bin\\cap.cmd',...argv,'--json']:[cli,...argv,'--json'],
      {env,cwd:home,stdio:['ignore',fd,log],timeout:30000});
  }finally{closeSync(fd);closeSync(log);}
  const text=readFileSync(out,'utf8');
  assert.equal(result.status,0,String(result.error??'')+readFileSync(err,'utf8')+text);
  return JSON.parse(text);
}
function log(path,...rows){
  const file=join(first,path);
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,rows.map(row=>JSON.stringify(row)+'\r\n').join(''));
}
async function checkStandby({browser,browserError},home){
  assert.equal(browser?.standby,true,browserError);
  assert.equal(browser.opened,false);
  const url=new URL(browser.url);
  assert.equal(url.hostname,'127.0.0.1');
  const dir=join(home,'browser','extension');
  const {key}=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));
  const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  const {secret}=JSON.parse(readFileSync(join(dir,'requests',url.pathname.slice(1)+'.json'),'utf8'));
  const post=path=>fetch(new URL(path,url),{method:'POST',headers:{origin:'chrome-extension://'+id,'x-capsule-web':secret}});
  assert.equal((await post('/claim')).status,409);
  const selection=await fetch(url.href+'/select',{method:'POST',
    headers:{origin:url.origin,'sec-fetch-site':'same-origin','x-capsule-sites':browser.sites.join(',')}});
  assert.equal(selection.status,204);
  assert.equal((await post('/claim')).status,200);
  try{
    // A live receiver must not pin the data directory as its working directory.
    renameSync(home,home+'-moved');
    renameSync(home+'-moved',home);
  }finally{assert.equal((await post('/done')).status,200);}
}
async function main(){
  for(const home of [first,second])mkdirSync(join(home,'AppData','Roaming'),{recursive:true});
  const text='中文查询',time='2026-01-02T00:00:00Z';
  const header={type:'session_meta',payload:{id:'code'}};
  const event=message=>({type:'event_msg',timestamp:time,payload:{type:'user_message',message}});
  log('.codex/sessions/2026/01/02/rollout-one.jsonl',header,event(text));
  log('.codex/archived_sessions/2026/01/02/rollout-old.jsonl',header,event('HIDDEN'));
  log('.claude/projects/demo/chat.jsonl',{type:'user',uuid:'a',message:{role:'user',content:text}});
  log('.pi/agent/sessions/--demo--/chat.jsonl',{type:'session',version:3,id:'pi'},
    {type:'message',id:'one',message:{role:'user',content:text}});
  log('.dsh/sessions/_no-cwd/demo/session.v4.jsonl',{type:'session',version:4,id:'demo'},
    {type:'user/message',seq:1,surfaceOp:'append',data:{role:'user',source:{kind:'user'},content:text}});
  log(join('.gemini/antigravity/brain',randomUUID(),'.system_generated/logs/transcript_full.jsonl'),
    {step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',content:'<USER_REQUEST>'+text+'</USER_REQUEST>'});
  const setup=run(first,['setup','--skills','--antigravity']);
  assert.equal(setup.command,join(first,'.capsule','bin','cap.cmd'));
  assert.equal(run(first,['setup','--skills','--antigravity']).installed.length,0);
  const main=readFileSync(join(first,'.codex','skills','capsule','SKILL.md'),'utf8');
  assert.ok(main.includes('回顾以前聊过什么'));
  assert.ok(main.includes("cap.cmd' save --harness codex"));
  assert.ok(main.includes("cap.cmd' load "));
  assert.ok(!main.includes('require WSL2'));
  assert.match(readFileSync(join(first,'.gemini','config','skills','cap','SKILL.md'),'utf8'),/^name: cap$/m);
  const guide=readFileSync(join(first,'.codex/skills/cap/recall/README.md'),'utf8');
  assert(guide.includes("& '"+setup.command.replaceAll("'","''")+"' recall"));
  assert.ok(guide.includes("cap.cmd' recall export --index --json"));
  assert.ok(guide.includes("cap.cmd' recall --list-hosts --json"));
  assert.ok(guide.includes("cap.cmd' history --status --json"));
  assert.ok(guide.includes("cap.cmd' recall --pick-hosts "));
  assert.ok(guide.includes("cap.cmd' recall --except-hosts "));
  assert.ok(guide.includes("cap.cmd' recall --host laptop --host devbox --json"));
  mkdirSync(join(first,'.ssh'));
  writeFileSync(join(first,'.ssh','config'),'Host laptop devbox\r\nHost *\r\n');
  assert.deepEqual(run(first,['recall','--list-hosts'],true).hosts.slice(0,2),['laptop','devbox']);
  assert(!existsSync(join(first,'.capsule','history')));
  assert.equal(run(first,['history','--status'],true).status,'missing');
  const packed=run(first,['recall','export','--index'],true);
  assert.equal(run(first,['history','--status'],true).status,'current');
  assert.equal(packed.history.complete,5);
  assert.equal(dirname(packed.file),join(first,'.capsule','exports'));
  assert.equal(run(first,['history',text],true).items.length,5);
  const scan=run(first,['recall','--local'],true);
  assert.equal(scan.complete,5,JSON.stringify(scan));
  await checkStandby(scan,join(first,'.capsule'));
  assert.equal(run(first,['history',text]).items.length,5);
  assert.equal(run(first,['history','HIDDEN']).items.length,0);
  // Exercise both writable and read-only SQLite handles beyond MAX_PATH.
  const deep=join(first,...Array(8).fill('history-'.repeat(5)));
  const deepScan=run(first,['recall','--local'],false,deep);
  assert.equal(deepScan.complete,5);
  await checkStandby(deepScan,deep);
  assert.equal(run(first,['history',text],false,deep).items.length,5);
  assert.equal(run(first,['recall','export','-o',archive]).sessions,5);
  assert.equal(run(second,['recall','import',archive]).imported,5);
  assert.equal(run(second,['recall','import',archive]).duplicates,5);
  assert.equal(run(second,['history',text]).items.length,5);
  for(const dir of ['.codex','.claude','.dsh','.gemini','.pi','.capsule/store'])assert(!existsSync(join(second,dir)));

  const redirected=join(root,'redirected-appdata'),app=join(redirected,'com.qodercn.app.stable');
  const appIndex=join(root,'redirected-history'),id=randomUUID();
  mkdirSync(app,{recursive:true});
  const db=new DatabaseSync(join(app,'main.sqlite'));
  try{db.exec(`PRAGMA user_version=85;
    CREATE TABLE chat_sessions(session_id,cwd,deleted_at,archived,archived_at,owner_session_id,session_kind,conversation_mode,execution_kind);
    CREATE TABLE chat_session_active_turns(session_id,turn_id);
    CREATE TABLE chat_session_messages(session_id,turn_id,message_id,sequence,role,source,status,created_at,payload_schema_version,has_visible_content,payload_json);
    INSERT INTO chat_sessions VALUES ('${id}',NULL,NULL,0,NULL,NULL,'standard','normal','local');
    INSERT INTO chat_session_messages VALUES
      ('${id}','t','a',1,'user','sdk-projection','completed',${Date.parse(time)},2,1,'{"parts":[{"type":"text","text":"Synthetic redirected history"}]}');`);
  }finally{db.close();}
  const appScan=run(first,['recall','--local','--harness','qoder'],false,appIndex,redirected);
  assert.equal(appScan.sources[0].clients['qoder-cn-app'].sessions,1);
  const appItems=()=>run(first,['history','--harness','qoder-cn-app'],false,appIndex,redirected).items;
  function unknownAppData(location){
    const scan=run(first,['recall','--local','--harness','pi,qoder'],false,appIndex,location);
    assert.equal(scan.status,'partial','Unavailable APPDATA is not an uninstall');
    assert.equal(scan.sources[0].issues['unreadable-source'],1);
    const packed=run(first,['recall','export','--index','--harness','pi,qoder','-o',
      join(root,randomUUID()+'.hcapsule')],false,appIndex,location);
    assert.equal(packed.sessions,1);
    assert.equal(packed.history.status,'partial');
    assert.equal(packed.history.sources[0].issues['unreadable-source'],1);
    const items=appItems();
    assert.equal(items.length,1);
    assert.equal(items[0].retained,true);
  }
  unknownAppData(null);
  renameSync(redirected,redirected+'-offline');
  try{unknownAppData(redirected);}
  finally{renameSync(redirected+'-offline',redirected);}

  renameSync(app,app+'-uninstalled');
  try{
    const absent=run(first,['recall','--local','--harness','pi,qoder'],false,appIndex,redirected);
    assert.equal(absent.status,'complete');
    assert.equal(appItems().length,0);
  }finally{renameSync(app+'-uninstalled',app);}

  const versions=[['.qoder','qoder-cli'],['.qoder-cn','qoder-cn-cli']];
  for(const [dir] of versions){
    const sessionId=randomUUID(),prompt='user:'+randomUUID();
    const native={sessionId,entrypoint:'cli',isSidechain:false};
    log(join(dir,'projects','demo',sessionId+'.jsonl'),{type:'runtime-config',sessionId},
      {...native,type:'user',uuid:prompt,parentUuid:null,timestamp:time,
        humanInput:{text,mode:'prompt'},origin:{kind:'human'},message:{role:'user',content:text}},
      {type:'active-leaf',sessionId,leafUuid:prompt,explicit:false});
  }
  const cliIndex=join(root,'cli-history');
  const cliScan=run(first,['recall','--local','--harness','qodercli'],false,cliIndex,redirected);
  for(const [,harness] of versions)assert.equal(cliScan.sources[0].clients[harness].sessions,1);
  const piLog=join('.pi','agent','sessions','--demo--','chat.jsonl');
  mkdirSync(dirname(join(second,piLog)),{recursive:true});
  writeFileSync(join(second,piLog),readFileSync(join(first,piLog)));
  for(const [label,shellHome] of [['different-home',second],['empty-home','']]){
    const mixedArchive=join(root,label+'.hcapsule'),receiver=join(root,label+'-import');
    const mixed=run(first,['recall','export','--index','-o',mixedArchive],false,cliIndex,redirected,shellHome);
    assert(mixed.sessions>0);
    assert.equal(run(second,['recall','import',mixedArchive],false,receiver).imported,mixed.sessions);
    for(const harness of ['qoder-cn-app',...versions.map(([,client])=>client)]){
      assert.equal(mixed.history.sources[0].clients[harness].sessions,1,label+' must read '+harness+' from its profile');
      const items=run(first,['history','--harness',harness],false,cliIndex,redirected).items;
      assert.equal(items.length,1);
      assert.equal(items[0].retained,undefined);
      const restored=run(second,['history','--harness',harness],false,receiver).items;
      assert.equal(restored.length,1);
      assert.equal(restored[0].text,items[0].text);
      assert.equal(restored[0].time,new Date(time).toISOString());
    }
  }
  const [indexed]=run(first,['history','--harness','qoder-cn-cli'],false,cliIndex,redirected).items;
  const transcript=join(cliIndex,'history',indexed.path),original=readFileSync(transcript);
  const backup=transcript+'.'+randomUUID()+'.prev';
  renameSync(transcript,backup);
  run(first,['recall','--local','--harness','pi'],false,cliIndex,redirected);
  assert.deepEqual(readFileSync(transcript),original);
  assert.equal(existsSync(backup),false);
  assert.equal(run(first,['history','--harness','qoder-cn-cli'],false,cliIndex,redirected).items[0].text,indexed.text);
  console.log('Windows history passed: launcher, skills, Unicode, lookup, and Qoder archives and index retention.');
}
main().finally(()=>rmSync(root,{recursive:true,force:true}));
