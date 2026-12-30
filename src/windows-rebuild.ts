import {createHash} from 'node:crypto';
import {execFileSync, spawn} from 'node:child_process';
import {existsSync, lstatSync, readFileSync, realpathSync, unlinkSync, utimesSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, relative, resolve, win32} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {SandboxRuntimeConfig} from '@anthropic-ai/sandbox-runtime';
import {assertHostName} from './platform/fs.ts';
import {inside} from './paths.ts';
import type {RebuildContract} from './workspace/policy.ts';

const setup = 'Windows rebuild requires SRT. For a global npm install, run npm.cmd install -g @anthropic-ai/sandbox-runtime@0.0.83 then srt.cmd windows-install --skip-profile-grant once (administrator approval required).';

export function windowsSandboxHelper(entry:string) {
  return resolve(dirname(entry),'..','vendor','srt-win',process.arch,'srt-win.exe');
}

// A Windows write grant follows the object. Never grant a junction target,
// a second name for a retained file, or a path broadened by normalization.
export function checkWindowsRebuild(workspace: string, contract: RebuildContract) {
  const root = realpathSync(workspace);
  if (dirname(root)===root || root.startsWith('\\\\')) throw new Error('Windows rebuild needs a local project directory');
  for (const path of [contract.cwd, ...contract.paths, ...contract.locks.map(f => f.path), ...contract.outputs.map(f => f.path)]) {
    if (path === '.') continue;
    let current = root;
    for (const part of path.split('/')) {
      if (!part || part === '.' || part === '..') throw new Error('Invalid Windows rebuild path');
      assertHostName(part, 'win32');
      current = join(current, part);
      const info = lstatSync(current, {throwIfNoEntry:false});
      if (info && (info.isSymbolicLink() || (info.isFile() && info.nlink > 1) || relative(current, realpathSync(current))))
        throw new Error('Windows rebuild paths must not use links or aliases');
    }
  }
  for (const path of contract.paths) {
    const target = path.toLowerCase();
    if (contract.locks.some(lock => lock.path.toLowerCase()===target || lock.path.toLowerCase().startsWith(target+'/')))
      throw new Error('Rebuild locks must be outside Windows write grants');
  }
}

type Request = {argv:string[]; cwd:string; read:string[]; write:string[]; timeoutMs:number};
const literal = (path:string) => ({path, literal:true as const});

export function windowsRebuildPolicy(helper:string, read:string[], write:string[]):SandboxRuntimeConfig {
  // srt-win grants access through NTFS ACLs. A deny on the volume root
  // would modify the host drive, unlike a Linux mount namespace.
  return {
    windows:{backend:'srt-win', srtWin:{path:helper}},
    network:{allowedDomains:[], deniedDomains:[], strictAllowlist:true, allowLocalBinding:false},
    filesystem:{allowRead:read.map(literal), allowWrite:write.map(literal), denyWrite:[], denyRead:[]},
  };
}

const failureCodes = ['EACCES','EPERM','ENOENT','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ERR_ASSERTION','ENOSPC'];

// SRT accepts one command string. Use a fixed interpreter inside the job
// and pass the entire argv as data, including quotes and shell characters.
// Exiting the job's first process on timeout closes the whole process tree.
const relay = `
  const [argv, timeout] = JSON.parse(Buffer.from(process.argv[1], 'base64url').toString());
  const [file, ...args] = argv;
  const path = require('node:path');
  const fs = require('node:fs');
  // Node walks each ancestor of the main script, including private
  // directories above the workspace. Ask the OS about the file directly
  // before skipping that walk. Never change how a linked main resolves.
  function needsDirectEntry(main) {
    if (!['node','node.exe'].includes(path.basename(file).toLowerCase()) ||
        !main || main.startsWith('-') || !/[.][cm]?js$/i.test(main)) return false;
    try { fs.realpathSync(main); return false; }
    catch (error) {
      if (error.syscall !== 'lstat' || !['EPERM','EACCES'].includes(error.code)) return false;
    }
    try {
      return fs.lstatSync(main).isFile() && !path.relative(path.resolve(main), fs.realpathSync.native(main));
    } catch { return false; }
  }
  if (needsDirectEntry(args[0])) args.unshift('--preserve-symlinks-main');
  // Never relay build output, paths or the proxy environment.
  const codes = ${JSON.stringify(failureCodes)};
  function fail(stage, status, text) {
    const reason = codes.find(code => text.includes(code));
    fs.writeSync(2, '[capsule:' + stage + (reason ? ':' + reason : '') + ']');
    process.exit(status);
  }
  const child = require('node:child_process').spawn(file, args, {shell:false, stdio:['ignore','ignore','pipe']});
  let start = '';
  child.stderr.on('data', chunk => {
    if (start.length < 4096) start += chunk.subarray(0,4096-start.length).toString();
  });
  child.on('error', error => fail('spawn',127,error.code || ''));
  const deadline = setTimeout(() => process.exit(124), timeout);
  child.on('exit', code => {
    clearTimeout(deadline);
    if (code === 0) process.exit(0);
    // Exit can precede the last stderr chunk on Windows. Drain the pipe
    // until close, but bound the wait if a descendant inherited it.
    const finish = () => fail('build',code ?? 1,start);
    child.once('close',finish);
    setTimeout(finish,250);
  });
`;

export function windowsRebuildCommand(argv:string[], timeoutMs:number) {
  const args = [...(process.versions.bun ? ['--no-env-file'] : []), '-e', relay, '--'];
  return {shell:{exe:process.execPath, args}, data:Buffer.from(JSON.stringify([argv,timeoutMs])).toString('base64url')};
}

async function runtime() {
  try {
    const entry = fileURLToPath(import.meta.resolve('@anthropic-ai/sandbox-runtime'));
    const version = JSON.parse(readFileSync(resolve(entry,'../../package.json'),'utf8')).version as string;
    const srt = await import('@anthropic-ai/sandbox-runtime');
    if (!srt.getWindowsSandboxUserStatusAsync || !srt.SandboxManager.getWindowsProfileRead)
      throw new Error('SRT lacks the Windows grants API');
    const helper = realpathSync(srt.VENDORED_SRT_WIN_EXE);
    return {srt, helper, version};
  } catch (cause) {
    throw new Error(setup, {cause});
  }
}

// srt-win may report an extended-length spelling for a previously granted
// path. Never revoke that grant merely because Node used a shorter spelling.
export function newWindowsGrants(requested:string[], existing:string[]) {
  const key = (path:string) => win32.toNamespacedPath(path).toLowerCase();
  const held = new Set(existing.map(key));
  return requested.filter(path => !held.has(key(path)));
}

export function windowsFailureDetail(stderr:string) {
  const marker = /\[capsule:(spawn|build)(?::([A-Z_]+))?\]/.exec(stderr);
  if (!marker) {
    // SRT launch failures can include local paths. Only name a known operation.
    const operation = ['CreateProcessWithLogonW','CreateProcessAsUserW','exec --write-root',
      'seclogon_disabled','mapped_drive_cwd','wfp_loopback_mismatch'].find(name => stderr.includes(name));
    return operation ? 'Windows sandbox startup, '+operation : 'Windows sandbox startup';
  }
  const stage = marker[1]==='spawn' ? 'command launch' : 'build command';
  return failureCodes.includes(marker[2]) ? stage+', '+marker[2] : stage;
}

function runBroker(helper:string, wrapped:{argv:string[];env:NodeJS.ProcessEnv}, cwd:string, timeoutMs:number) {
  const [broker,...args] = wrapped.argv;
  if (broker !== helper) throw new Error('Unexpected Windows sandbox broker');
  return new Promise<{exitCode:number;failure?:string}>((done,reject) => {
    // The relay handles the build deadline. Allow extra time for the
    // broker to log on, create the job and finish closing its handles.
    const child = spawn(broker,args,{cwd,env:wrapped.env,shell:false,windowsHide:true,stdio:['ignore','ignore','pipe'],
      timeout:timeoutMs+15_000});
    let tail = '';
    child.stderr.on('data', chunk => { tail = (tail+chunk.toString()).slice(-4096); });
    child.once('error',cause => reject(new Error('Could not start Windows sandbox broker',{cause})));
    child.once('close',code => {
      const exitCode=child.killed ? 124 : code ?? 1;
      done(exitCode ? {exitCode, failure:windowsFailureDetail(tail)} : {exitCode});
    });
  });
}

export async function runWindowsRebuild({argv,cwd,read,write,timeoutMs}:Request) {
  const {srt, helper, version} = await runtime();
  const manager = srt.SandboxManager;
  const srtWin = srt.resolveSrtWin({path:helper});
  const user = await srt.getWindowsSandboxUserStatusAsync({srtWin});
  if (!user.provisioned || !user.credPresent) throw new Error(setup);
  if (user.profileGrant) throw new Error('SRT has an existing profile read grant. Use a Windows account without a profile grant for Capsule rebuilds.');
  if (user.persistentGrants?.state === 'unknown') throw new Error('Cannot determine existing SRT write grants');
  const fresh = newWindowsGrants(write,user.persistentGrants?.roots ?? []);
  const reads = read.map(path => realpathSync(path));
  // Normally the runtime is already machine-readable. A per-user install
  // needs access to the executable, never a grant on the complete profile.
  if (inside(homedir(),process.execPath)) reads.push(realpathSync(process.execPath));
  const settings = windowsRebuildPolicy(helper,reads,write);
  const backend = {name:'srt', version, platform:'win32', settings,
    policySha256:createHash('sha256').update(JSON.stringify(settings)).digest('hex')};
  const created:string[] = [];
  try {
    for (const path of write) {
      if (!inside(reads[0],path) || inside(path,helper) || inside(path,process.execPath) || inside(path,reads[0]))
        throw new Error('Invalid Windows sandbox write grant');
      // SRT drops grants on absent targets. Create missing file targets
      // exclusively instead of making the entire parent writable.
      if (!existsSync(path)) {
        writeFileSync(path,'',{flag:'wx'});
        created.push(path);
        // An untouched placeholder must never verify as an empty output.
        utimesSync(path,0,0);
      }
    }
    try {
      await manager.initialize(settings);
      if (manager.getWindowsProfileRead()!=='absent') throw new Error('Unexpected SRT profile read grant');
      const {data,shell} = windowsRebuildCommand(argv,timeoutMs);
      const wrapped = await manager.wrapWithSandboxArgv(data,shell,undefined,undefined,cwd);
      const result = await runBroker(helper,wrapped,cwd,timeoutMs);
      return {...result,timedOut:result.exitCode===124,backend};
    } finally {
      // reset releases session reads, but srt-win keeps write ACLs until
      // explicitly forgotten. Never use --all on a shared installation.
      try { await manager.reset(); }
      finally {
        if (fresh.length) execFileSync(helper,['acl','forget',...fresh],{windowsHide:true,stdio:'ignore',timeout:60_000});
      }
    }
  } finally {
    for (const path of created) {
      const info = lstatSync(path,{throwIfNoEntry:false});
      if (info?.isFile() && info.size===0 && info.mtimeMs===0) unlinkSync(path);
    }
  }
}
