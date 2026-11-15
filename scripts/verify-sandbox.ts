import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, existsSync, copyFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { runSandboxed } from '../benchmark/sandbox.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'agent-go-sandbox-proof-')));
const allowed = join(root, 'allowed');
mkdirSync(allowed);
const outside = join(root, 'outside.txt');
writeFileSync(outside, 'synthetic private canary');
symlinkSync(outside, join(allowed, 'escape'));
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('private loopback canary') });
process.env.AGENT_GO_CANARY = 'synthetic-environment-canary';
const script = `
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const result = {};
fs.writeFileSync('inside.txt', 'allowed');
result.allowedReadWrite = fs.readFileSync('inside.txt', 'utf8') === 'allowed';
for (const [name, path] of [['outsideRead', process.argv[1]], ['symlinkRead', 'escape']]) {
  try { fs.readFileSync(path); result[name] = false; } catch { result[name] = true; }
}
try { fs.writeFileSync(process.argv[1], 'bad'); result.outsideWrite = false; } catch { result.outsideWrite = true; }
result.environmentExcluded = process.env.AGENT_GO_CANARY === undefined;
result.childDenied = execFileSync('/bin/sh', ['-c', 'if /bin/cat "$1" >/dev/null 2>&1; then printf bad; else printf denied; fi', 'probe', process.argv[1]], {encoding:'utf8'}) === 'denied';
try { await fetch(process.argv[2], { signal: AbortSignal.timeout(1000) }); result.loopbackDenied = false; } catch { result.loopbackDenied = true; }
try { const socket = await Bun.connect({hostname:'127.0.0.1', port:Number(process.argv[3]), socket:{ data(){}, open(socket){socket.end()}, close(){}, error(){} }}); socket.end(); result.rawSocketDenied = false; } catch { result.rawSocketDenied = true; }
console.log(JSON.stringify(result));
`;
const checked = await runSandboxed({ argv: [process.execPath, '--no-env-file', '-e', script, outside, server.url.href, String(server.port)], cwd: allowed, timeoutMs: 10_000 });
server.stop(true);
delete process.env.AGENT_GO_CANARY;
if (checked.exitCode !== 0) throw new Error(checked.stderr);
const probes = JSON.parse(checked.stdout.trim());
if (Object.values(probes).some(value => value !== true)) throw new Error(`Sandbox denial failed ${JSON.stringify(probes)}`);
if (readFileSync(outside, 'utf8') !== 'synthetic private canary') throw new Error('Outside file changed');
const timeout = await runSandboxed({argv:[process.execPath, '--no-env-file', '-e', 'setInterval(() => {}, 1000)'],cwd:allowed,timeoutMs:500});
if (!timeout.timedOut || timeout.exitCode === 0) throw new Error('Timeout failed');
const missing = join(root, 'missing', 'benchmark');
mkdirSync(missing, {recursive:true});
copyFileSync(resolve(import.meta.dir, '../benchmark/sandbox.ts'), join(missing,'sandbox.ts'));
const missingScript = `import { runSandboxed } from ${JSON.stringify(join(missing,'sandbox.ts'))}; try { await runSandboxed({argv:['/bin/sh','-c','touch should-never-exist'],cwd:${JSON.stringify(allowed)}}); process.exit(2); } catch (error) { console.log(String(error)); }`;
const failedClosed = await runSandboxed({argv:[process.execPath,'--no-env-file','-e',missingScript],cwd:allowed,read:[join(root,'missing')],timeoutMs:10_000});
if (failedClosed.exitCode !== 0 || !failedClosed.stdout.includes('srt is required') || existsSync(join(allowed,'should-never-exist'))) throw new Error(`Missing backend did not fail closed ${JSON.stringify(failedClosed)}`);
const report = { date:new Date().toISOString(), backend:checked.backend, probes, timeout:{exitCode:timeout.exitCode,timedOut:timeout.timedOut}, missingBackendRejected:true };
if (process.argv[2]) writeFileSync(resolve(process.argv[2]), JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({backend:checked.backend.name,version:checked.backend.version,probes,timeout:true,missingBackendRejected:true},null,2));
