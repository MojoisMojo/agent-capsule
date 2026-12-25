// One source of truth for the pinned host runtimes used by maintainer builds.
// The same pins feed this local bootstrap and .github/workflows/*.
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import pinsFile from '../runtime-pins.json' with {type: 'json'};

export type RuntimeName = 'pi' | 'dsh';
export interface RuntimePin {repository: string; revision: string}
export const runtimePins = pinsFile as Record<RuntimeName, RuntimePin>;

const root = resolve(import.meta.dir, '..');
const names: RuntimeName[] = ['pi', 'dsh'];

function git(directory: string, args: string[], stdio: 'pipe' | 'inherit' = 'pipe'): string {
  const output = execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', directory, ...args], {
    encoding: 'utf8', stdio: stdio === 'pipe' ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
  });
  return typeof output === 'string' ? output.trim() : '';
}

function revision(directory: string): string | undefined {
  if (!existsSync(join(directory, '.git'))) return undefined;
  try { return git(directory, ['rev-parse', 'HEAD']); } catch { return undefined; }
}

function prepareSource(name: RuntimeName, pin: RuntimePin): {path: string; source: 'environment' | 'cache'; fetched: boolean} {
  const envName = `CAPSULE_${name.toUpperCase()}_RUNTIME`;
  const legacyName = `AGENT_GO_${name.toUpperCase()}_RUNTIME`;
  const configured = process.env[envName] ?? process.env[legacyName];
  if (configured) {
    const path = resolve(configured);
    if (!existsSync(path)) throw new Error(`${envName} does not exist: ${path}`);
    const actual = revision(path);
    if (actual !== pin.revision) {
      throw new Error(`${envName} is at ${actual ?? 'an unknown revision'}, expected ${pin.revision}; point it at a clean checkout or unset it to use .cache/runtimes/${name}`);
    }
    return {path, source: 'environment', fetched: false};
  }

  const path = join(root, '.cache', 'runtimes', name);
  mkdirSync(path, {recursive: true});
  if (!existsSync(join(path, '.git'))) {
    git(path, ['init', '-q'], 'inherit');
    git(path, ['remote', 'add', 'origin', `https://github.com/${pin.repository}.git`], 'inherit');
  } else {
    // Re-point a cache checkout at the pinned repository even if a previous
    // bootstrap used a different URL. Removing first keeps this idempotent.
    try { git(path, ['remote', 'remove', 'origin']); } catch {}
    git(path, ['remote', 'add', 'origin', `https://github.com/${pin.repository}.git`], 'inherit');
  }
  let fetched = false;
  if (revision(path) !== pin.revision) {
    // GitHub serves reachable commits by SHA, so a depth-1 fetch is enough and
    // leaves no full history in the developer checkout.
    git(path, ['fetch', '--depth', '1', 'origin', pin.revision], 'inherit');
    const checkoutOptions = process.platform === 'win32' ? ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false'] : [];
    git(path, [...checkoutOptions, 'checkout', '-q', '--detach', 'FETCH_HEAD'], 'inherit');
    fetched = true;
  }
  const actual = revision(path);
  if (actual !== pin.revision) throw new Error(`Could not check out ${name} at ${pin.revision} in ${path}`);
  return {path, source: 'cache', fetched};
}

function prepareDependencies(name: RuntimeName, directory: string): 'installed' | 'cached' | 'skipped' {
  // Building the two projectors only requires source. Native host tests
  // need the upstream package managers and POSIX tooling separately.
  if (process.platform === 'win32' || process.env.CAPSULE_DEV_SETUP_SKIP_DEPS === '1') return 'skipped';
  const marker = join(root, '.cache', 'runtimes', `${name}.deps-ready`);
  if (existsSync(marker)) return 'cached';
  if (name === 'pi') {
    // The Pi monorepo is npm-workspace based; scripts are not needed to compile
    // the pinned projectors, so keep the bootstrap deterministic and offline-safe.
    execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd: directory, stdio: 'inherit'});
  } else {
    // DSH pins pnpm 11.28.5 in package.json. bunx avoids requiring a global pnpm.
    execFileSync('bunx', ['pnpm@11.28.5', 'install', '--frozen-lockfile', '--ignore-scripts'], {cwd: directory, stdio: 'inherit'});
  }
  writeFileSync(marker, `${name} dependencies prepared\n`);
  return 'installed';
}

export interface RuntimeSetupOptions {
  installDependencies?: boolean;
  exportEnvironment?: boolean;
}

export interface PreparedRuntime {name: RuntimeName; path: string; revision: string; source: 'environment' | 'cache'; fetched: boolean; dependencies: 'installed' | 'cached' | 'skipped'}

export function ensureRuntimes(options: RuntimeSetupOptions = {}): PreparedRuntime[] {
  const prepared: PreparedRuntime[] = [];
  for (const name of names) {
    const pin = runtimePins[name];
    const source = prepareSource(name, pin);
    const dependencies = options.installDependencies === false ? 'skipped' : prepareDependencies(name, source.path);
    if (options.exportEnvironment) {
      process.env[`CAPSULE_${name.toUpperCase()}_RUNTIME`] = source.path;
      delete process.env[`AGENT_GO_${name.toUpperCase()}_RUNTIME`];
    }
    prepared.push({name, path: source.path, revision: pin.revision, source: source.source, fetched: source.fetched, dependencies});
  }
  return prepared;
}
