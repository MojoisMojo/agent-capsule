import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { inside } from './paths.ts';

// SRT 0.0.83 restores writable mounts before read-only mounts over a denied
// Linux subtree. A read mount on a workspace would hide its writable cache.
// Only split ancestors of declared outputs, leaving other subtrees intact.
function linuxReadMounts(read: string[], write: string[]): string[] {
  function cover(path: string): string[] {
    if (write.includes(path) || !write.some(output => inside(path, output))) return [path];
    return readdirSync(path, {withFileTypes: true}).flatMap(entry => {
      const child = join(path, entry.name);
      if (entry.isSymbolicLink()) {
        // A read-only parent used to expose the symlink itself. Never turn a
        // link to a hidden target into a new read permission during expansion.
        let target: string;
        try { target = realpathSync(child); } catch { return []; }
        if (!read.some(root => inside(root, target))) return [];
      }
      return cover(child);
    });
  }
  return [...new Set(read.flatMap(cover))];
}

/** Only explicit tool locations and system directories enter the child PATH.
 * A search path does not grant extra filesystem access to the sandbox. */
export function sandboxToolPath(extra:string[]=[], platform:NodeJS.Platform=process.platform,
    arch:NodeJS.Architecture=process.arch, executable=process.execPath):string {
  const dirs=[...extra,dirname(executable)];
  if (platform==='darwin' && arch==='arm64') dirs.push('/opt/homebrew/bin');
  dirs.push('/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin');
  return [...new Set(dirs)].join(':');
}

export interface SandboxOptions {
  argv: string[];
  cwd: string;
  read?: string[];
  write?: string[];
  env?: Record<string, string>;
  input?: string;
  timeoutMs?: number;
  networkDomains?: string[];
  localNetwork?: boolean;
  machServices?: string[];
  /** A native interactive host may need a pseudoterminal inside its sandbox. */
  allowPty?: boolean;
  unixSockets?: string[];
  rssLimitBytes?: number;
  monitorIntervalMs?: number;
}

export async function runSandboxed(options: SandboxOptions) {
  if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Capsule tests require an available srt backend on macOS or Linux');
  let cli: string;
  try {
    await import('@anthropic-ai/sandbox-runtime');
    cli = fileURLToPath(new URL('./cli.js', import.meta.resolve('@anthropic-ai/sandbox-runtime')));
  }
  catch { throw new Error('Install @anthropic-ai/sandbox-runtime to run --sandbox'); }
  if (!existsSync(cli)) throw new Error('Install @anthropic-ai/sandbox-runtime to run --sandbox');
  if (!options.argv.length) throw new Error('A sandbox command is required');
  for (const name of Object.keys(options.env ?? {})) {
    if (/KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|CREDENTIAL/i.test(name)) throw new Error(`Credentials belong outside the sandbox environment (${name})`);
  }
  const cwd = realpathSync(resolve(options.cwd));
  // SRT places UNIX-LISTEN proxy sockets in TMPDIR. Linux sockaddr_un
  // provides 107 pathname bytes plus the terminating NUL.
  const prefix = join(tmpdir(), '.agent-go-srt-');
  const shortControl = process.platform === 'linux' && Buffer.byteLength(prefix + 'XXXXXX/claude-socks-0000000000000000.sock') > 107;
  const control = realpathSync(mkdtempSync(shortControl ? '/tmp/capsule-srt-' : prefix));
  const paths = (values: string[]) => [...new Set(values.flatMap(value => {
    const absolute = resolve(value);
    return existsSync(absolute) ? [absolute, realpathSync(absolute)] : [absolute];
  }))];
  const configFile = join(control, 'policy.json');
  const darwinClt = process.platform === 'darwin' && existsSync('/Library/Developer/CommandLineTools')
    ? ['/Library/Developer/CommandLineTools'] : [];
  // On Linux bwrap launches the SRT package's filter *inside* the restricted
  // filesystem. Grant that executable alone, including its canonical path.
  const seccomp = process.platform === 'linux' ? resolve(cli, '../../vendor/seccomp', process.arch, 'apply-seccomp') : undefined;
  const allowRead = paths(['/System', '/usr', '/bin', '/sbin', '/dev', '/private/etc',
    ...(process.platform === 'darwin' ? ['/etc'] : []), '/private/var/db/dyld',
    process.execPath, '/private/var/select', ...darwinClt, ...(seccomp ? [seccomp] : []), cwd, control, ...(options.read ?? [])]);
  const allowWrite = paths([control, ...(options.write ?? [cwd])]);
  const settings = {
    ...(options.allowPty && process.platform === 'darwin' ? {allowPty:true} : {}),
    ...(seccomp ? { seccomp: {applyPath: seccomp} } : {}),
    network: {
      allowedDomains: options.networkDomains ?? [], deniedDomains: [], strictAllowlist: true,
      allowLocalBinding: options.localNetwork ?? false, allowUnixSockets: options.unixSockets ?? [],
      ...(options.machServices ? { allowMachLookup: options.machServices } : {}),
    },
    filesystem: {
      denyRead: ['/'],
      allowRead: process.platform === 'linux' ? linuxReadMounts(allowRead, allowWrite) : allowRead,
      allowWrite,
      denyWrite: [configFile],
    },
  };
  writeFileSync(configFile, JSON.stringify(settings), { mode: 0o600 });
  const backend = { name: 'srt', version: JSON.parse(readFileSync(resolve(cli, '../../package.json'), 'utf8')).version as string,
    platform: process.platform, policySha256: createHash('sha256').update(JSON.stringify(settings)).digest('hex'), settings };
  const env = {
    PATH: sandboxToolPath(),
    HOME: control, TMPDIR: control, LANG: 'en_US.UTF-8',
    // SRT masks startup files even in a synthetic HOME. Git treats an
    // inaccessible global config as fatal. Read repository config normally.
    ...(process.platform === 'linux' ? {GIT_CONFIG_GLOBAL:'/dev/null', GIT_CONFIG_NOSYSTEM:'1'} : {}),
    ...(darwinClt.length ? { DEVELOPER_DIR: '/Library/Developer/CommandLineTools' } : {}),
    BUN_CONFIG_NO_CLEAR_TERMINAL: '1', ...options.env,
  };
  return new Promise<{ stdout: string; stderr: string; exitCode: number; timedOut: boolean; backend: typeof backend; resources:{peakObservedTreeRssBytes:number;rssLimitBytes?:number;rssLimitExceeded:boolean;monitorSamples:number;monitorIntervalMs:number} }>((resolveResult, reject) => {
    // Keep srt's protected launcher directory separate from disposable test Git
    // repositories. The command's cwd and writable paths remain explicit.
    const child = spawn(process.execPath, [cli, '--settings', configFile, '--', '/usr/bin/env', `TMPDIR=${cwd}`,
      '/bin/sh', '-c', 'cd "$1" && shift && exec "$@"', 'agent-go', cwd, ...options.argv], {
      cwd: control, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let peakObservedTreeRssBytes=0,monitorSamples=0,rssLimitExceeded=false;
    const monitorIntervalMs=options.monitorIntervalMs??25;
    const kill = () => {
      if (child.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch (error: any) { if (error.code !== 'ESRCH') throw error; }
    };
    const timer = setTimeout(() => { timedOut = true; kill(); }, options.timeoutMs ?? 30_000);
    const monitor=options.rssLimitBytes?setInterval(()=>{
      try {
        const rows=execFileSync('ps',['-axo','pid=,ppid=,pgid=,rss='],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim().split('\n').map(line=>line.trim().split(/\s+/).map(Number));
        const members=new Set<number>(child.pid?[child.pid]:[]);
        for(let pass=0;pass<rows.length;pass++){let changed=false;for(const [pid,parent,group]of rows)if((members.has(parent)||group===child.pid)&&!members.has(pid)){members.add(pid);changed=true;}if(!changed)break;}
        const rss=rows.reduce((sum,[pid,,,kilobytes])=>sum+(members.has(pid)?kilobytes*1024:0),0);
        monitorSamples++;peakObservedTreeRssBytes=Math.max(peakObservedTreeRssBytes,rss);
        if(rss>options.rssLimitBytes!){rssLimitExceeded=true;kill();}
      } catch(error){stderr+=`RSS monitor failed: ${String(error)}\n`;rssLimitExceeded=true;kill();}
    },monitorIntervalMs):undefined;
    const append = (target: 'stdout' | 'stderr', chunk: Buffer) => {
      if (target === 'stdout') stdout += chunk.toString(); else stderr += chunk.toString();
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 16 * 1024 * 1024) kill();
    };
    child.stdout.on('data', chunk => append('stdout', chunk));
    child.stderr.on('data', chunk => append('stderr', chunk));
    child.stdin.on('error', error => { if ((error as any).code !== 'EPIPE') reject(error); });
    child.on('error', error => { clearTimeout(timer); if(monitor)clearInterval(monitor);rmSync(control, { recursive: true, force: true }); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if(monitor)clearInterval(monitor);
      rmSync(control, { recursive: true, force: true });
      resolveResult({ stdout, stderr, exitCode: code ?? 1, timedOut, backend,resources:{peakObservedTreeRssBytes,rssLimitBytes:options.rssLimitBytes,rssLimitExceeded,monitorSamples,monitorIntervalMs} });
    });
    child.stdin.end(options.input ?? '');
  });
}
