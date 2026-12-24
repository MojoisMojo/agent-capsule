// Node on Windows. Pass the unpacked npm package or a built checkout.
// Synthetic user profiles only. No live clients or SSH connections.
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {closeSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join,dirname,resolve}=require('node:path');
assert.equal(process.platform,'win32');
const root=mkdtempSync(join(tmpdir(),'capsule-win-'));
const first=join(root,"用户 A's profile"),second=join(root,'用户 B');
const cli=resolve(process.argv[2]||'.','lib','bin.cjs');
const archive=join(root,'my chats.hcapsule');
function run(home,argv,cmd=false){
  const env={USERPROFILE:home,SystemRoot:process.env.SystemRoot,COMSPEC:process.env.ComSpec,
    TEMP:root,TMP:root,PATH:dirname(process.execPath),CAPSULE_NO_UPDATE_CHECK:'1'};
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
try{
  mkdirSync(second);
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
  assert.ok(main.includes('回顾以前聊了什么'));
  assert.ok(main.includes("cap.cmd' history --status --json"));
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
  assert.equal(run(first,['history',text]).items.length,5);
  assert.equal(run(first,['history','HIDDEN']).items.length,0);
  assert.equal(run(first,['recall','export','-o',archive]).sessions,5);
  assert.equal(run(second,['recall','import',archive]).imported,5);
  assert.equal(run(second,['recall','import',archive]).duplicates,5);
  assert.equal(run(second,['history',text]).items.length,5);
  for(const dir of ['.codex','.claude','.dsh','.gemini','.pi','.capsule/store'])assert(!existsSync(join(second,dir)));
  console.log('Windows history passed: launcher, skills, five clients, Unicode, archive exclusion, import, repeat and lookup.');
}finally{rmSync(root,{recursive:true,force:true});}
