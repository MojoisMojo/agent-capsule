import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Store} from '../src/store.ts';
import {displayText} from '../src/cli-confirm.ts';

const cli=resolve(import.meta.dir,'../lib/cli.js'),node=process.env.CAPSULE_NODE24??Bun.which('node')!;
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});

// Write only after each prompt. An unexpected prompt hangs until the timeout
// instead of consuming input intended for a later step.
const terminal=String.raw`
import errno, json, os, pty, sys
actions=json.loads(sys.argv[1])
pid,fd=pty.fork()
if not pid: os.execv(sys.argv[2],sys.argv[2:])
pending=b""
while True:
    try: data=os.read(fd,8192)
    except OSError as e:
        if e.errno==errno.EIO: break
        raise
    if not data: break
    sys.stdout.buffer.write(data)
    if actions:
        pending+=data
        if actions[0][0].encode() in pending:
            prompt,answer,*change=actions.pop(0)
            if change:
                with open(change[0],'a') as f: f.write('\n')
            os.write(fd,answer.encode())
            pending=b""
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid,0)[1]))
`;

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap-feedback-')));roots.push(root);
  const setup=spawnSync(process.execPath,[resolve(import.meta.dir,'../examples/quickstart/setup.ts'),root]);
  if(setup.status!==0)throw new Error(setup.stderr.toString());
  const home=join(root,'home'),project=join(root,'project'),capsule=join(home,'.capsule');
  const sessions=join(home,'.codex/sessions/2025/01/01'),file=join(sessions,'rollout-example.jsonl');
  mkdirSync(sessions,{recursive:true});
  copyFileSync(join(root,'rollout.jsonl'),file);
  const env={HOME:home,CAPSULE_HOME:capsule,CODEX_HOME:join(home,'.codex'),TMPDIR:root,PATH:process.env.PATH,
    TERM:'xterm',TERM_SESSION_ID:'feedback-test',LANG:'C.UTF-8',GIT_CONFIG_NOSYSTEM:'1'};
  const tty=(args:string[],actions:string[][]=[],extra:Record<string,string>={})=>{
    const child=spawnSync(Bun.which('python3')!,['-c',terminal,JSON.stringify(actions),node,cli,...args,'--workspace',project],
      {cwd:project,env:{...env,...extra},timeout:8000,encoding:'utf8'});
    if(child.error)throw child.error;
    return {status:child.status,text:child.stdout+child.stderr};
  };
  return {root,project,file,tty,store:new Store(join(capsule,'store'))};
}

const prompt='[Y/n]';
test('a selected session and scope are visible before Enter publishes the image',()=>{
  const f=fixture();
  expect(f.tty(['sessions']).text).toContain('Review the evidence');
  const run=f.tty(['save','1','demo'],[[prompt,'\r']]);
  expect(run.status,run.text).toBe(0);
  expect(run.text).toContain('Selected  Codex');
  expect(run.text).toContain('Review the evidence');
  expect(run.text).toContain('Scope     full');
  expect(run.text).toContain('Image     demo');
  expect(f.store.readRef('demo')).toBeTruthy();
});

test('negative, unrecognized, interrupt and EOF responses never publish or export',()=>{
  const f=fixture(),archive=join(f.root,'demo.capsule');
  for(const answer of ['no\r','maybe\r','\x03','\x04']){
    const run=f.tty(['save','demo','--workspace-mode','skeleton','--include','notes','-o',archive],[[prompt,answer]]);
    expect(run.status,run.text).toBe(130);
    expect(run.text).toContain('Scope     skeleton');
    expect(run.text).toContain('Include   notes');
    expect(run.text).toContain(archive);
    expect(f.store.readRef('demo')).toBeNull();
    expect(existsSync(archive)).toBe(false);
  }
},15000);

test('move confirms the actual receiving scope and cancels before restore',()=>{
  const f=fixture(),args=['mv','--to','claude'],dest=join(f.root,'new-project');
  const local=f.tty(args,[[prompt,'n\r']]);
  expect(local.status,local.text).toBe(130);
  expect(local.text).toContain('Scope     none');
  expect(local.text).toContain('reuse source project');
  const fresh=f.tty([...args,'--into',dest],[[prompt,'n\r']]);
  expect(fresh.text).toContain('Scope     full');
  expect(fresh.text).toContain('create new project');
  expect(existsSync(dest)).toBe(false);
  expect(existsSync(join(f.root,'home/.claude/projects'))).toBe(false);
});

test('the picked session must still match after the confirmation delay',()=>{
  const f=fixture(),run=f.tty(['save','demo','--pick'],[['ID prefix:','1\r'],[prompt,'y\r',f.file]]);
  expect(run.status,run.text).toBe(1);
  expect(run.text).toContain('Session changed');
  expect(f.store.readRef('demo')).toBeNull();
});

test('SSH preflight chooses the scope before asking, without copying a cancelled capture',()=>{
  const f=fixture(),bin=join(f.root,'bin'),dest=join(f.root,'peer-project');
  mkdirSync(bin);
  writeFileSync(join(bin,'ssh'),'#!'+Bun.which('sh')+'\nexec "$NODE_BIN" "$CAP_CLI" transport-stdio\n',{mode:0o755});
  const env={PATH:bin+':'+process.env.PATH,NODE_BIN:node,CAP_CLI:cli};
  const args=['move','--host','peer','--into',dest,'--to','pi','--ref','demo'];
  for(const mode of ['full','none']){
    const run=f.tty(args,[[prompt,'n\r']],env);
    expect(run.status,run.text).toBe(130);
    expect(run.text).toContain('Scope     '+mode);
    expect(run.text).toContain('peer:'+dest);
    expect(f.store.readRef('demo')).toBeNull();
    if(mode==='full')mkdirSync(dest);
  }
});

test('explicit consent, CI and JSON never wait for confirmation',()=>{
  const f=fixture();
  for(const flag of ['-y','--yes','--json','CI']){
    const run=f.tty(['save','demo',...flag==='CI'?[]:[flag]],[],flag==='CI'?{CI:'true'}:{});
    expect(run.status,run.text).toBe(0);
    expect(run.text).not.toContain(prompt);
    if(flag==='--json')expect(JSON.parse(run.text).image).toBe(f.store.readRef('demo'));
  }
},15000);

test('terminal previews remove injected control characters and redact secrets',()=>{
  const text=displayText('title\n\x1b[2K\u202e https://name:example@host/');
  expect(text).not.toMatch(/[\p{Cc}\p{Cf}]|example/gu);
});
