import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Store } from './store.ts';
import {verifiedVersions,versionTier} from './harness-compatibility.ts';
import type {Harness} from './types.ts';
import { sqliteBackend } from './sqlite.ts';
import { zstdBackend } from './zstd.ts';

function executable(name: string): string | null {
  for (const directory of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
    const path = join(directory, name);
    try {
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return path;
    } catch { /* Continue searching PATH. */ }
  }
  return null;
}

export function doctor(store: Store) {
  const harnesses = Object.entries(verifiedVersions).map(([name, expected]) => {
    const path = executable(name);
    if (!path) return { name, expected, installed: false, compatibility: 'unavailable' };
    const result = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 2500, maxBuffer: 32768 });
    const version = result.status === 0 ? (result.stdout + result.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?\b/)?.[0] : undefined;
    return { name, path, expected, version, installed: true, compatibility: version === expected ? 'verified-baseline' :
      versionTier(name as Harness,version)==='compatible-candidate' ? 'requires-format-check' : 'unverified' };
  });
  const dependencies = process.platform === 'darwin' ? ['sandbox-exec'] : process.platform === 'linux' ? ['bwrap', 'socat'] : [];
  let sandboxRuntime = false;
  try { import.meta.resolve('@anthropic-ai/sandbox-runtime'); sandboxRuntime = true; } catch { /* Optional installation context. */ }
  const tools = Object.fromEntries(dependencies.map(name => [name, executable(name)]));
  const runtime = process.versions.bun ? { name:'bun', version:process.versions.bun } : { name:'node', version:process.versions.node };
  return { runtime, codecs:{sqlite:sqliteBackend,zstd:zstdBackend}, platform:{ os:process.platform, arch:process.arch }, harnesses,
    store:{ path:store.root, ...store.fsck() }, sandbox:{ runtimeInstalled:sandboxRuntime, tools,
      dependenciesDetected: sandboxRuntime && dependencies.length > 0 && Object.values(tools).every(Boolean), boundaryTested:false } };
}
