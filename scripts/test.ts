import {spawn} from 'node:child_process';
import {failedTestFiles} from './test-diagnostics.ts';
import {existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {portable, posixGroups, testFiles, units, windowsGroups, windowsIdentity} from './test-suites.ts';

const root=resolve(import.meta.dir,'..');
const requested=process.argv[2]??'--all';
const windows=process.platform==='win32';
const mode=windows && (requested==='--all'||requested==='--check') ? '--unit'
  :requested==='--check'?'--corpus-portable':requested;

function runDirect(argv: string[]) {
  const result = Bun.spawnSync(argv, {cwd: root, stdio: ['inherit', 'inherit', 'inherit']});
  if (!result.success) process.exit(result.exitCode || 1);
}

function runSynthetic(cases: string[], args: string[] = []) {
  const paths = testFiles(cases).map(file => './test/' + file);
  runDirect([process.execPath, '--no-env-file', 'test', ...paths, ...args]);
}

if (mode === '--unit' || windows) {
  if (mode === '--unit') runSynthetic(units);
  else if (Object.hasOwn(windowsGroups, mode)) {
    runSynthetic(windowsGroups[mode as keyof typeof windowsGroups]);
    if (mode === '--history') runDirect(['node', 'test/history-windows-runner.cjs']);
    if (mode === '--platform') runSynthetic(windowsIdentity.cases, ['-t', windowsIdentity.pattern]);
  } else throw new Error('The sandbox corpus requires Linux or macOS. Run bun run check:pr on Windows.');
  process.exit(0);
}

const group = Object.hasOwn(posixGroups, mode) ? posixGroups[mode as keyof typeof posixGroups] : undefined;
if (!group && !['--all', '--corpus', '--corpus-portable'].includes(mode)) throw new Error('Unknown test suite: ' + mode);
const {runSandboxed,sandboxToolPath}=await import('../src/sandbox.ts');
// These trusted coordinators establish a separate sandbox for each program.
// macOS prevents establishing a new Seatbelt policy inside an existing one.
const coordinators=mode==='--all'?['benchmark.test.ts','rebuild.test.ts','cache-harness.test.ts']:[];
const files=mode==='--all'?readdirSync(join(root,'test')).filter(name=>name.endsWith('.test.ts')&&!coordinators.includes(name)):
  testFiles(group??(mode==='--corpus'?[...portable,'desktop-pool']:portable));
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
if(mode==='--all'||mode==='--corpus'){
  const selected=process.env.CAPSULE_CODEX_BIN??process.env.CAPSULE_CODEX_BINARY??Bun.which('codex');
  if(!selected)throw new Error('Set CAPSULE_CODEX_BIN to the official native Codex executable for the RC-005 app-server gate.');
  const binary=realpathSync(selected);
  runtimes.push(binary);
  env.CAPSULE_CODEX_BIN=binary;
  env.CAPSULE_CORPUS_NATIVE='1';
}
const nodeExecutable=env.AGENT_GO_NODE24??Bun.which('node');
const toolDirs:string[]=[];
// Ubuntu's awk symlink runs through the hidden alternatives directory.
// Point the release test directly at the already readable system binary.
if(process.platform==='linux' && files.includes('release-workflow.test.ts')){
  const awk=Bun.which('awk');
  if(awk){
    const bin=mkdtempSync(join(directory,'tools-'));
    symlinkSync(realpathSync(awk),join(bin,'awk'));
    toolDirs.push(bin);
  }
}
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
    allowPty:files.includes('cli-feedback.test.ts'),
    cwd:directory,read:[root,directory,...runtimes],write:[directory],localNetwork:true,unixSockets:[directory],env,timeoutMs:600000});
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if(result.exitCode!==0){
    process.exitCode=result.exitCode;
    if(process.env.GITHUB_ACTIONS==='true'){
      for(const location of failedTestFiles(files,result.stderr))
        console.error('::error::Sandbox test failed in '+location);
    }
  }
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
