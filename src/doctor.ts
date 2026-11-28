import { spawnSync } from 'node:child_process';
import {executable,hostLocation} from './host-locations.ts';
import {integrationStatus} from './host-setup.ts';
import { Store } from './store.ts';
import {verifiedVersions,versionTier} from './harness-compatibility.ts';
import type {Harness} from './types.ts';
import { sqliteBackend } from './sqlite.ts';
import { zstdBackend } from './zstd.ts';

export function doctor(store: Store) {
  const harnesses = Object.entries(verifiedVersions).map(([name, expected]) => {
    const {binary:path,app,state,stateDetected,detected}=hostLocation(name as Harness);
    if (!path) return { name, expected, installed:detected, app, state:stateDetected?state:undefined, compatibility:detected?'unverified':'unavailable' };
    const result = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 2500, maxBuffer: 32768 });
    const version = result.status === 0 ? (result.stdout + result.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?\b/)?.[0] : undefined;
    return { name, path, app, state:stateDetected?state:undefined, expected, version, installed: true, compatibility: version === expected ? 'verified-baseline' :
      versionTier(name as Harness,version)==='compatible-candidate' ? 'requires-format-check' : 'unverified' };
  });
  const dependencies = process.platform === 'darwin' ? ['sandbox-exec'] : process.platform === 'linux' ? ['bwrap', 'socat'] : [];
  let sandboxRuntime = false;
  try { import.meta.resolve('@anthropic-ai/sandbox-runtime'); sandboxRuntime = true; } catch { /* Optional installation context. */ }
  const tools = Object.fromEntries(dependencies.map(name => [name, executable(name) ?? null]));
  const runtime = process.versions.bun ? { name:'bun', version:process.versions.bun } : { name:'node', version:process.versions.node };
  return { runtime, integrations:integrationStatus(), codecs:{sqlite:sqliteBackend,zstd:zstdBackend}, platform:{ os:process.platform, arch:process.arch }, harnesses,
    store:{ path:store.root, ...store.fsck() }, sandbox:{ runtimeInstalled:sandboxRuntime, tools,
      dependenciesDetected: sandboxRuntime && dependencies.length > 0 && Object.values(tools).every(Boolean), boundaryTested:false } };
}
