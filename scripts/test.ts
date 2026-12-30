import {spawn} from 'node:child_process';
import {existsSync, mkdtempSync, readdirSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';

const root=resolve(import.meta.dir,'..');
const requested=process.argv[2]??'--all';
const windows=process.platform==='win32';
const mode=windows && (requested==='--all'||requested==='--check') ? '--unit'
  :requested==='--check'?'--corpus-portable':requested;
if(mode==='--unit'){
  // Only synthetic, in-memory or read-only cases. A new integration test
  // must never start running against the developer's profile by discovery.
  const cases=['native-replay','pi-roam-durable','claude-string-blob','source-only-tool-history','session-format-docs','cli-ui'];
  const paths=cases.map(name=>'./test/'+name+'.test.ts');
  const result=Bun.spawnSync([process.execPath,'--no-env-file','test',...paths],{cwd:root,stdio:['inherit','inherit','inherit']});
  process.exit(result.exitCode??1);
}
if(windows)throw new Error('The sandbox corpus requires Linux or macOS. Run bun run test:unit on Windows.');
const {runSandboxed,sandboxToolPath}=await import('../src/sandbox.ts');
if(!['--all','--corpus','--corpus-portable'].includes(mode))throw new Error('Use --all, --unit, --check, --corpus or --corpus-portable');
// These trusted coordinators establish a separate sandbox for each program.
// macOS prevents establishing a new Seatbelt policy inside an existing one.
const coordinators=mode==='--all'?['benchmark.test.ts','rebuild.test.ts','cache-harness.test.ts']:[];
const portableCases=['regression-corpus.test.ts','chat-surface-matrix.test.ts','ephemeral-workspace.test.ts','caller-checkpoint.test.ts'];
const files=mode==='--all'?readdirSync(join(root,'test')).filter(name=>name.endsWith('.test.ts')&&!coordinators.includes(name)):
  mode==='--corpus'?[...portableCases,'desktop-pool.test.ts']:portableCases;
const directory=realpathSync(mkdtempSync(join(tmpdir(),'agent-go-suite-')));
const env:Record<string,string>={AGENT_GO_TEST_TMP:directory};
const runtimes:string[]=[];
for (const key of ['PI_RUNTIME','DSH_RUNTIME','NODE24']) {
  const path = process.env['CAPSULE_'+key] ?? process.env['AGENT_GO_'+key];
  if (!path) continue;
  const resolved = resolve(path);
  env['CAPSULE_'+key] = env['AGENT_GO_'+key] = resolved;
  runtimes.push(resolved);
}
if(mode!=='--corpus-portable'){
  const selected=process.env.CAPSULE_CODEX_BIN??process.env.CAPSULE_CODEX_BINARY??Bun.which('codex');
  if(!selected)throw new Error('Set CAPSULE_CODEX_BIN to the official native Codex executable for the RC-005 app-server gate.');
  const binary=realpathSync(selected);
  runtimes.push(binary);
  env.CAPSULE_CODEX_BIN=binary;
  env.CAPSULE_CORPUS_NATIVE='1';
}
const nodeExecutable=env.AGENT_GO_NODE24??Bun.which('node');
const toolDirs:string[]=[];
if(nodeExecutable){
  const resolvedNode=existsSync(nodeExecutable)?realpathSync(nodeExecutable):resolve(nodeExecutable);
  toolDirs.push(dirname(resolve(nodeExecutable)));
  runtimes.push(dirname(resolve(nodeExecutable)),dirname(resolvedNode));
  // npm in Node's bin directory is usually a symlink into the bundled npm package.
  const npm=resolve(dirname(resolvedNode),'../lib/node_modules/npm');
  if(files.includes('release-workflow.test.ts') && existsSync(join(npm,'bin/npm-cli.js')))runtimes.push(npm);
  if(resolvedNode.startsWith('/opt/homebrew/')||nodeExecutable.startsWith('/opt/homebrew/')){
    for(const brewDir of ['/opt/homebrew/bin','/opt/homebrew/opt','/opt/homebrew/Cellar','/opt/homebrew/etc/openssl@3']){
      if(existsSync(brewDir))runtimes.push(brewDir);
    }
  }
}
env.PATH=sandboxToolPath(toolDirs);
try{
  const result=await runSandboxed({argv:[process.execPath,'--no-env-file','test',...files.map(name=>join(root,'test',name))],
    cwd:directory,read:[root,directory,...runtimes],write:[directory],localNetwork:true,unixSockets:[directory],env,timeoutMs:600000});
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if(result.exitCode!==0)process.exitCode=result.exitCode;
  const coordinatorHome=mkdtempSync(join(directory,'coordinator-home-'));
  for(const file of coordinators){
    const code=await new Promise<number>((complete,reject)=>{
      const child=spawn(process.execPath,['--no-env-file','test',join(root,'test',file)],{
        cwd:root,env:{PATH:process.env.PATH,...env,HOME:coordinatorHome,TMPDIR:directory},stdio:'inherit',
      });
      child.on('error',reject);
      child.on('close',code=>complete(code??1));
    });
    if(code!==0)process.exitCode=code;
  }
}finally{rmSync(directory,{recursive:true,force:true});}
