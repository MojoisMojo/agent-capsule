import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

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
  unixSockets?: string[];
  rssLimitBytes?: number;
  monitorIntervalMs?: number;
}

export async function runSandboxed(options: SandboxOptions) {
  if (!['darwin', 'linux'].includes(process.platform)) throw new Error('Agent Go tests require an available srt backend on macOS or Linux');
  let cli: string;
  try { cli = fileURLToPath(new URL('./cli.js', import.meta.resolve('@anthropic-ai/sandbox-runtime'))); }
  catch { throw new Error('srt is required. Install project dependencies before executing test programs.'); }
  if (!existsSync(cli)) throw new Error('srt is required. Install project development dependencies before executing test programs.');
  if (!options.argv.length) throw new Error('A sandbox command is required');
  for (const name of Object.keys(options.env ?? {})) {
    if (/KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|CREDENTIAL/i.test(name)) throw new Error(`Credentials belong outside the sandbox environment (${name})`);
  }
  const cwd = realpathSync(resolve(options.cwd));
  const control = realpathSync(mkdtempSync(join(tmpdir(), '.agent-go-srt-')));
  const paths = (values: string[]) => [...new Set(values.flatMap(value => {
    const absolute = resolve(value);
    return existsSync(absolute) ? [absolute, realpathSync(absolute)] : [absolute];
  }))];
  const configFile = join(control, 'policy.json');
  const darwinClt = process.platform === 'darwin' && existsSync('/Library/Developer/CommandLineTools')
    ? ['/Library/Developer/CommandLineTools'] : [];
  const settings = {
    network: {
      allowedDomains: options.networkDomains ?? [], deniedDomains: [], strictAllowlist: true,
      allowLocalBinding: options.localNetwork ?? false, allowUnixSockets: options.unixSockets ?? [],
      ...(options.machServices ? { allowMachLookup: options.machServices } : {}),
    },
    filesystem: {
      denyRead: ['/'],
      allowRead: paths(['/System', '/usr', '/bin', '/sbin', '/dev', '/private/etc',
        ...(process.platform === 'darwin' ? ['/etc'] : []), '/private/var/db/dyld',
        process.execPath, '/private/var/select', ...darwinClt, cwd, control, ...(options.read ?? [])]),
      allowWrite: paths([control, ...(options.write ?? [cwd])]),
      denyWrite: [configFile],
    },
  };
  writeFileSync(configFile, JSON.stringify(settings), { mode: 0o600 });
  const backend = { name: 'srt', version: JSON.parse(readFileSync(resolve(cli, '../../package.json'), 'utf8')).version as string,
    platform: process.platform, policySha256: createHash('sha256').update(JSON.stringify(settings)).digest('hex'), settings };
  const env = {
    PATH: sandboxToolPath(),
    HOME: control, TMPDIR: control, LANG: 'en_US.UTF-8',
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
