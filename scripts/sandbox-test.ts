import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { runSandboxed } from '../benchmark/sandbox.ts';
import { sandboxToolPath } from '../src/sandbox.ts';

const args = process.argv.slice(2);
let split = args.indexOf('--');
const hasSeparator = split >= 0;
if (!hasSeparator) {
  split = 0;
  while (split < args.length && args[split].startsWith('--')) split += ['--local-network','--pty'].includes(args[split]) ? 1 : 2;
}
if (split >= args.length) throw new Error('Use bun scripts/sandbox-test.ts [--read PATH] [--write PATH] [--local-network] -- COMMAND ARGS');
const read = [resolve(import.meta.dir, '..')];
const write: string[] = [];
const unixSockets: string[] = [];
const machServices: string[] = [];
let localNetwork = false;
let allowPty = false;
for (let index = 0; index < split; index++) {
  if (args[index] === '--read') read.push(resolve(args[++index]));
  else if (args[index] === '--write') write.push(resolve(args[++index]));
  else if (args[index] === '--unix-socket') unixSockets.push(resolve(args[++index]));
  else if (args[index] === '--mach-service') machServices.push(args[++index]);
  else if (args[index] === '--pty') allowPty = true;
  else if (args[index] === '--local-network') localNetwork = true;
  else throw new Error(`Unknown sandbox option ${args[index]}`);
}
const directory = realpathSync(mkdtempSync(join(tmpdir(), 'agent-go-tests-')));
const env: Record<string, string> = { AGENT_GO_TEST_TMP: directory };
if (process.env.PI_CODING_AGENT_DIR) env.PI_CODING_AGENT_DIR = resolve(process.env.PI_CODING_AGENT_DIR);
for (const key of ['NODE24','PI_RUNTIME','DSH_RUNTIME','PACKAGE','INSTALL_TEST_ROOT']) {
  const path = process.env['CAPSULE_'+key] ?? process.env['AGENT_GO_'+key];
  if (path) env['CAPSULE_'+key] = env['AGENT_GO_'+key] = resolve(path);
}
const nodeExecutable = env.AGENT_GO_NODE24 ?? Bun.which('node');
const toolDirs: string[] = [];
if (nodeExecutable) {
  const resolvedNode = existsSync(nodeExecutable) ? realpathSync(nodeExecutable) : resolve(nodeExecutable);
  toolDirs.push(dirname(resolve(nodeExecutable)));
  read.push(dirname(resolve(nodeExecutable)), dirname(resolvedNode));
  if (resolvedNode.startsWith('/opt/homebrew/') || nodeExecutable.startsWith('/opt/homebrew/')) {
    for (const brewDir of ['/opt/homebrew/bin', '/opt/homebrew/opt', '/opt/homebrew/Cellar', '/opt/homebrew/etc/openssl@3']) {
      if (existsSync(brewDir)) read.push(brewDir);
    }
  }
}
env.PATH = sandboxToolPath(toolDirs);
const result = await runSandboxed({ argv: args.slice(split + (hasSeparator ? 1 : 0)), cwd: directory, read: [...read, directory], write: [directory, ...write],
  env, localNetwork, allowPty, unixSockets: [directory, ...unixSockets], ...(machServices.length ? { machServices } : {}), timeoutMs: 300_000 });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exit(result.exitCode);
