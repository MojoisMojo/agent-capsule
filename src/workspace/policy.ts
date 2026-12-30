import {physicalBytes} from '../platform/fs.ts';
import { createHash } from 'node:crypto';
import { constants, closeSync, existsSync, fstatSync, lstatSync, openSync, readSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { isAbsolute, join, posix, resolve } from 'node:path';
import { assertContainedLink, inside, isExternalConfigLink } from '../paths.ts';

export type PolicyAction = 'keep' | 'rebuild' | 'reference' | 'omit';
export type PolicyKind = 'file' | 'directory' | 'link' | 'special';
export interface Fingerprint { path: string; sha256: string; bytes: number }
export interface RebuildDeclaration {
  id: string;
  argv: string[];
  cwd?: string;
  locks: { path: string; sha256?: string }[];
  outputs: { path: string; sha256?: string }[];
}
export interface ReferenceDeclaration { sha256?: string; bytes?: number; missing: 'error' | 'defer'; source?: string }
export interface PolicyRule {
  pattern: string;
  action: PolicyAction;
  reason?: string;
  rebuild?: RebuildDeclaration;
  reference?: ReferenceDeclaration;
}
export interface PolicySource { file: string; rule: number; pattern: string }
export interface PolicyDecision {
  path: string;
  kind: PolicyKind;
  action: PolicyAction;
  source: PolicySource;
  reason: string;
  explicit: boolean;
  rebuild?: RebuildDeclaration;
  reference?: ReferenceDeclaration;
}
export interface PolicyManifestEntry {
  path: string;
  kind: PolicyKind;
  action: PolicyAction;
  source: PolicySource;
  reason: string;
  logicalBytes: number;
  physicalBytes: number;
  files: number;
  allocationIncomplete?: boolean;
  rebuild?: { id: string };
  reference?: ReferenceDeclaration & { expectedPath: string; sha256: string; bytes: number };
}
export interface RebuildContract {
  id: string;
  argv: string[];
  cwd: string;
  paths: string[];
  locks: Fingerprint[];
  outputs: Fingerprint[];
}
export interface PolicyManifest {
  kind: 'policy-manifest';
  version: 1;
  sources: { path: string; sha256: string }[];
  entries: PolicyManifestEntry[];
  rebuilds: RebuildContract[];
  skippedExternalSymlinks?: string[];
}

const actions = new Set(['keep', 'rebuild', 'reference', 'omit']);
const credential = /\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;

/** Portable policy paths are rooted in the selected workspace. */
export function policyPath(path: string): string {
  if (!path || path.includes('\0') || path.includes('\\') || isAbsolute(path) || /^[A-Za-z]:/.test(path)) throw new Error('Policy paths must be relative POSIX paths');
  const normalized = posix.normalize(path);
  if (normalized === '..' || normalized.startsWith('../') || normalized.startsWith('/')) throw new Error('Policy path escapes workspace');
  return normalized.replace(/^\.\//, '');
}

export function policyFile(root: string, path: string): string {
  const local = policyPath(path);
  const boundary = realpathSync(root);
  let current = boundary;
  for (const component of local.split('/')) {
    if (component === '.') continue;
    current = join(current, component);
    if (existsSync(current)) {
      current = realpathSync(current);
      if (!inside(boundary, current)) throw new Error('Policy path escapes workspace');
    }
  }
  return current;
}

function glob(pattern: string): RegExp {
  const rooted = pattern.startsWith('/') || pattern.includes('/');
  const clean = pattern.replace(/^\//, '').replace(/\/$/, '');
  if (!clean || clean.includes('\\') || clean.split('/').includes('..')) throw new Error(`Invalid policy pattern ${pattern}`);
  let expression = '';
  for (let index = 0; index < clean.length; index++) {
    const char = clean[index];
    if (char === '*' && clean[index + 1] === '*') {
      index++;
      if (clean[index + 1] === '/') { expression += '(?:.*/)?'; index++; }
      else expression += '.*';
    } else if (char === '*') expression += '[^/]*';
    else if (char === '?') expression += '[^/]';
    else expression += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${rooted ? '^' : '(?:^|/)'}${expression}(?:/.*)?$`);
}

function validateRule(value: unknown): PolicyRule {
  if (!value || typeof value !== 'object') throw new Error('Policy rule must be an object');
  const rule = value as PolicyRule;
  if (typeof rule.pattern !== 'string' || !actions.has(rule.action)) throw new Error('Policy rule needs pattern and keep/rebuild/reference/omit action');
  glob(rule.pattern);
  if (rule.reason !== undefined && typeof rule.reason !== 'string') throw new Error('Policy reason must be text');
  if (credential.test(JSON.stringify(rule))) throw new Error('Policy declarations cannot embed credentials');
  if (rule.action === 'rebuild') {
    const rebuild = rule.rebuild;
    if (!rebuild || typeof rebuild.id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(rebuild.id)
      || !Array.isArray(rebuild.argv) || !rebuild.argv.length || rebuild.argv.some(part => typeof part !== 'string' || !part || part.includes('\0'))
      || !Array.isArray(rebuild.locks) || !rebuild.locks.length || !Array.isArray(rebuild.outputs) || !rebuild.outputs.length) {
      throw new Error('Rebuild rules need id, argv, nonempty locks and outputs');
    }
    policyPath(rebuild.cwd ?? '.');
    for (const item of [...rebuild.locks, ...rebuild.outputs]) {
      if (!item || typeof item.path !== 'string') throw new Error('Rebuild fingerprints need a path');
      policyPath(item.path);
      if (item.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(item.sha256)) throw new Error('Invalid expected SHA-256');
    }
  }
  if (rule.action === 'reference') {
    const reference = rule.reference;
    if (!reference || !['error', 'defer'].includes(reference.missing)) throw new Error('Reference rules need an explicit missing policy');
    if (reference.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(reference.sha256)) throw new Error('Invalid reference SHA-256');
    if (reference.bytes !== undefined && (!Number.isSafeInteger(reference.bytes) || reference.bytes < 0)) throw new Error('Invalid reference byte count');
    if (reference.source !== undefined && typeof reference.source !== 'string') throw new Error('Reference source must be text');
    if (reference.source?.includes('://')) {
      const url = new URL(reference.source);
      if (url.username || url.password) throw new Error('Reference URLs cannot contain credentials');
    }
  }
  return rule;
}

export class WorkspacePolicy {
  readonly rules: { rule: PolicyRule; source: PolicySource; matches: RegExp }[] = [];
  readonly sources: { path: string; sha256: string }[] = [];
  constructor(readonly root: string) {}

  add(rule: PolicyRule, source: PolicySource) {
    this.rules.push({ rule: validateRule(rule), source, matches: glob(rule.pattern) });
  }

  hasKeepDescendant(path: string, afterIndex = -1): boolean {
    return this.rules.some(({ rule }, index) => {
      if (index <= afterIndex) return false;
      if (rule.action !== 'keep') return false;
      const prefix = rule.pattern.replace(/^\//, '').split(/[?*]/, 1)[0];
      return !prefix || prefix.startsWith(`${path}/`);
    });
  }

  requiresTraversal(path: string): boolean {
    return this.rules.some(({rule}) => {
      if (rule.action === 'omit') return false;
      const prefix = rule.pattern.replace(/^\//, '').split(/[?*]/, 1)[0];
      return !prefix || prefix.startsWith(`${path}/`);
    });
  }

  decide(path: string, kind: PolicyKind, defaultExcludedReason?: string): PolicyDecision {
    const local = policyPath(path);
    const selected = this.rules.filter(item => item.matches.test(local)).at(-1);
    const protectedPath = defaultExcludedReason === 'credential-file' || local.split('/').includes('.git');
    if (selected && protectedPath && selected.rule.action !== 'omit') throw new Error(`Policy cannot include protected path ${local}`);
    if (selected) {
      if (kind === 'directory' && selected.rule.action !== 'keep' && this.hasKeepDescendant(local, this.rules.indexOf(selected))) {
        throw new Error(`Policy directory ${local} conflicts with a nested keep rule; keep the parent and classify its children explicitly`);
      }
      return {path: local, kind, action: selected.rule.action, source: selected.source, reason: selected.rule.reason ?? 'explicit policy rule',
        explicit: true, ...(selected.rule.rebuild ? {rebuild: selected.rule.rebuild} : {}), ...(selected.rule.reference ? {reference: selected.rule.reference} : {})};
    }
    const container = kind === 'directory' && !protectedPath && this.requiresTraversal(local);
    return {path: local, kind, action: defaultExcludedReason && !container ? 'omit' : 'keep',
      source: {file: 'built-in', rule: 0, pattern: container ? 'explicit-policy-parent' : '*'},
      reason: container ? 'parent of an explicit policy path' : defaultExcludedReason ?? 'selected workspace state', explicit: false};
  }
}

function readPolicyInput(path: string): Buffer {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, {bigint: true});
    if (!before.isFile() || before.size > 1024n * 1024n) throw new Error('Policy input exceeds 1MiB or is not a regular file');
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    let count = 0;
    while (offset < buffer.length && (count = readSync(descriptor, buffer, offset, buffer.length - offset, null))) offset += count;
    const after = fstatSync(descriptor, {bigint: true});
    const current = lstatSync(path, {bigint: true});
    if (before.size !== BigInt(offset) || before.size !== after.size || before.ino !== current.ino || before.dev !== current.dev
      || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Policy configuration changed during capture');
    return buffer.subarray(0, offset);
  } finally { closeSync(descriptor); }
}

export function loadPolicy(root: string): WorkspacePolicy {
  const policy = new WorkspacePolicy(resolve(root));
  for (const ignoreName of ['.agentgoignore', '.capsuleignore']) {
    const ignore = join(policy.root, ignoreName);
    if (isExternalConfigLink(policy.root,ignore) || !existsSync(ignore)) continue;
    const bytes = readPolicyInput(ignore);
    policy.sources.push({path: ignoreName, sha256: createHash('sha256').update(bytes).digest('hex')});
    bytes.toString('utf8').split(/\r?\n/).forEach((line, index) => {
      const value = line.trim();
      if (!value || value.startsWith('#')) return;
      const keep = value.startsWith('!');
      const pattern = keep ? value.slice(1) : value;
      policy.add({pattern, action: keep ? 'keep' : 'omit'}, {file: ignoreName, rule: index + 1, pattern});
    });
  }
  for (const configName of ['.agentgo-policy.json', '.capsule-policy.json']) {
    const configuration = join(policy.root, configName);
    if (isExternalConfigLink(policy.root,configuration) || !existsSync(configuration)) continue;
    const bytes = readPolicyInput(configuration);
    const parsed = JSON.parse(bytes.toString('utf8'));
    if (parsed.version !== 1 || !Array.isArray(parsed.rules)) throw new Error('Expected policy version 1 and rules array');
    policy.sources.push({path: configName, sha256: createHash('sha256').update(bytes).digest('hex')});
    parsed.rules.forEach((rule: unknown, index: number) => policy.add(rule as PolicyRule,
      {file: configName, rule: index + 1, pattern: (rule as PolicyRule).pattern}));
  }
  return policy;
}

export function fingerprintFile(path: string): {sha256: string; bytes: number} {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(descriptor, {bigint: true});
    if (!before.isFile()) throw new Error('Policy fingerprints require regular files');
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(256 * 1024);
    let count: number;
    while ((count = readSync(descriptor, buffer, 0, buffer.length, null))) hash.update(buffer.subarray(0, count));
    const after = fstatSync(descriptor, {bigint: true});
    const pathState = lstatSync(path, {bigint: true});
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs
      || before.ctimeNs !== after.ctimeNs || after.ino !== pathState.ino || after.dev !== pathState.dev) throw new Error('Policy source changed while fingerprinting');
    return {sha256: hash.digest('hex'), bytes: Number(before.size)};
  } finally { closeSync(descriptor); }
}

export interface PathAllocation { logicalBytes: number; physicalBytes: number; files: number; allocationIncomplete?: boolean }

export function pathAllocation(root: string, path: string, validateLinks = true, known?: ReadonlyMap<string, PathAllocation>, prune?: (path:string)=>boolean): PathAllocation {
  const local = policyPath(path);
  const allocation = known?.get(local);
  if (allocation) return allocation;
  const parent = policyFile(root, posix.dirname(local));
  const absolute = join(parent, posix.basename(local));
  const state = lstatSync(absolute);
  if (state.isSymbolicLink()) {
    if (validateLinks) assertContainedLink(root, absolute, readlinkSync(absolute));
    return {logicalBytes: 0, physicalBytes: 0, files: 0};
  }
  if (state.isDirectory()) {
    if(prune?.(local))return {logicalBytes:0,physicalBytes:0,files:0,allocationIncomplete:true};
    try {
      return readdirSync(absolute).reduce<PathAllocation>((total, name) => {
        const child = pathAllocation(root, posix.join(path, name), validateLinks, known,prune);
        return {logicalBytes: total.logicalBytes + child.logicalBytes, physicalBytes: total.physicalBytes + child.physicalBytes,
          files: total.files + child.files, ...(total.allocationIncomplete || child.allocationIncomplete ? {allocationIncomplete:true} : {})};
      }, {logicalBytes: 0, physicalBytes: 0, files: 0});
    } catch (error) {
      if (validateLinks || !['EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
      return {logicalBytes:0, physicalBytes:0, files:0, allocationIncomplete:true};
    }
  }
  return {logicalBytes: state.isFile() ? state.size : 0, physicalBytes: physicalBytes(state), files: state.isFile() ? 1 : 0};
}

function capturedFingerprint(root: string, item: {path: string; sha256?: string}): Fingerprint {
  const actual = fingerprintFile(policyFile(root, item.path));
  if (item.sha256 && item.sha256 !== actual.sha256) throw new Error(`Declared fingerprint differs for ${item.path}`);
  return {path: policyPath(item.path), ...actual};
}

export function createPolicyManifest(root: string, decisions: Iterable<PolicyDecision>, policy = loadPolicy(root), known?: ReadonlyMap<string, PathAllocation>): PolicyManifest {
  const manifest: PolicyManifest = {kind: 'policy-manifest', version: 1, sources: policy.sources, entries: [], rebuilds: []};
  const contracts = new Map<string, RebuildContract>();
  for (const decision of decisions) {
    const allocation = pathAllocation(root, decision.path, decision.action !== 'omit', known);
    const entry: PolicyManifestEntry = {path: decision.path, kind: decision.kind, action: decision.action, source: decision.source, reason: decision.reason, ...allocation};
    if (decision.action === 'rebuild') {
      if (decision.kind !== 'file' && decision.kind !== 'directory') throw new Error('Rebuild paths must be regular files or directories');
      const declared = decision.rebuild!;
      const contract = {id: declared.id, argv: declared.argv, cwd: policyPath(declared.cwd ?? '.'), paths: [decision.path],
        locks: declared.locks.map(item => capturedFingerprint(root, item)), outputs: declared.outputs.map(item => capturedFingerprint(root, item))};
      const previous = contracts.get(contract.id);
      if (previous) {
        if (JSON.stringify({...previous, paths: []}) !== JSON.stringify({...contract, paths: []})) throw new Error(`Conflicting rebuild id ${contract.id}`);
        previous.paths.push(decision.path);
      } else contracts.set(contract.id, contract);
      entry.rebuild = {id: contract.id};
    }
    if (decision.action === 'reference') {
      if (decision.kind !== 'file') throw new Error(`Reference policy needs a regular file ${decision.path}`);
      const actual = fingerprintFile(policyFile(root, decision.path));
      const declared = decision.reference!;
      if (declared.sha256 && declared.sha256 !== actual.sha256 || declared.bytes !== undefined && declared.bytes !== actual.bytes) throw new Error(`Reference fingerprint differs for ${decision.path}`);
      entry.reference = {...declared, expectedPath: decision.path, ...actual};
    }
    if(decision.reason==='external-symlink' && !decision.explicit)(manifest.skippedExternalSymlinks ??= []).push(entry.path);
    manifest.entries.push(entry);
  }
  manifest.rebuilds = [...contracts.values()];
  return validatePolicyManifest(manifest);
}

export function verifyReference(root: string, entry: PolicyManifestEntry) {
  if (!entry.reference) throw new Error('Expected a reference entry');
  const path = policyFile(root, entry.reference.expectedPath);
  if (!existsSync(path)) {
    if (entry.reference.missing === 'error') throw new Error(`Required reference is missing ${entry.path}`);
    return {path: entry.path, status: 'deferred' as const};
  }
  const actual = fingerprintFile(path);
  if (actual.sha256 !== entry.reference.sha256 || actual.bytes !== entry.reference.bytes) throw new Error(`Reference content differs ${entry.path}`);
  return {path: entry.path, status: 'verified' as const};
}

export function validatePolicyManifest(value: unknown): PolicyManifest {
  const manifest = value as PolicyManifest;
  if (!manifest || manifest.kind !== 'policy-manifest' || manifest.version !== 1 || !Array.isArray(manifest.sources)
    || !Array.isArray(manifest.entries) || !Array.isArray(manifest.rebuilds)) throw new Error('Unsupported policy manifest');
  if(manifest.skippedExternalSymlinks!==undefined){
    if(!Array.isArray(manifest.skippedExternalSymlinks))throw new Error('Invalid skipped external symlink list');
    for(const path of manifest.skippedExternalSymlinks)policyPath(path);
  }
  for (const source of manifest.sources) {
    policyPath(source.path);
    if (!/^[a-f0-9]{64}$/.test(source.sha256)) throw new Error('Invalid policy source hash');
  }
  const paths = new Set<string>();
  for (const entry of manifest.entries) {
    const path = policyPath(entry.path);
    if (path === '.' || paths.has(path) || !actions.has(entry.action) || !['file', 'directory', 'link', 'special'].includes(entry.kind)) throw new Error('Invalid policy manifest entry');
    paths.add(path);
    if (![entry.logicalBytes, entry.physicalBytes, entry.files].every(number => Number.isSafeInteger(number) && number >= 0)) throw new Error('Invalid policy allocation');
    if (entry.reference) {
      if (entry.action !== 'reference' || entry.kind !== 'file' || policyPath(entry.reference.expectedPath) !== path
        || !/^[a-f0-9]{64}$/.test(entry.reference.sha256) || !Number.isSafeInteger(entry.reference.bytes)
        || entry.reference.bytes < 0 || !['error', 'defer'].includes(entry.reference.missing)) throw new Error('Invalid reference manifest');
    }
  }
  const ids = new Set<string>();
  for (const contract of manifest.rebuilds) {
    if (!Array.isArray(contract.paths) || !contract.paths.length || ids.has(contract.id)) throw new Error('Invalid rebuild contract identity');
    ids.add(contract.id);
    validateRule({pattern: contract.paths[0], action: 'rebuild', rebuild: contract});
    for (const path of contract.paths) {
      if (policyPath(path) === '.' || !manifest.entries.some(entry => entry.path === path && entry.action === 'rebuild' && entry.rebuild?.id === contract.id)) throw new Error('Rebuild path lacks a matching decision');
    }
    for (const fingerprint of [...contract.locks, ...contract.outputs]) {
      if (!/^[a-f0-9]{64}$/.test(fingerprint.sha256) || !Number.isSafeInteger(fingerprint.bytes) || fingerprint.bytes < 0) throw new Error('Rebuild fingerprints require captured hash and size');
    }
    for (const lock of contract.locks) {
      if (contract.paths.some(path => lock.path === path || lock.path.startsWith(`${path}/`))) throw new Error('Rebuild locks must be kept outside omitted rebuild paths');
    }
    for (const output of contract.outputs) {
      if (!contract.paths.some(path => output.path === path || output.path.startsWith(`${path}/`))) throw new Error('Rebuild output must belong to a declared rebuild path');
    }
  }
  for (const entry of manifest.entries) {
    if (entry.action === 'rebuild' && (!entry.rebuild || !ids.has(entry.rebuild.id))) throw new Error('Rebuild decision has no contract');
    if (entry.action === 'reference' && !entry.reference) throw new Error('Reference decision has no fingerprint');
  }
  return manifest;
}
