import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runSandboxed } from './sandbox.ts';
import { checkWindowsRebuild, runWindowsRebuild } from './windows-rebuild.ts';
import { inside } from './paths.ts';
import { fingerprintFile, policyFile, validatePolicyManifest, verifyReference, type Fingerprint, type PolicyManifest, type RebuildContract } from './workspace/policy.ts';

export interface RebuildOptions {
  sandbox: boolean;
  ids?: string[];
  read?: string[];
  timeoutMs?: number;
}

function verifyFingerprint(workspace: string, expected: Fingerprint): void {
  const actual = fingerprintFile(policyFile(workspace, expected.path));
  if (actual.sha256 !== expected.sha256 || actual.bytes !== expected.bytes) throw new Error(`Rebuild fingerprint differs ${expected.path}`);
}

function prepareOutputDirectories(workspace: string, manifest: PolicyManifest, contract: RebuildContract): string[] {
  return contract.paths.map(path => {
    const target = policyFile(workspace, path);
    const decision = manifest.entries.find(entry => entry.path === path && entry.rebuild?.id === contract.id)!;
    if (process.platform === 'win32' && decision.kind !== 'directory' &&
        (decision.kind !== 'file' || lstatSync(target,{throwIfNoEntry:false})?.isFile()===false))
      throw new Error('Expected a regular Windows rebuild output file');
    mkdirSync(decision.kind === 'directory' ? target : dirname(target), {recursive: true});
    return target;
  });
}

/** The caller explicitly authorizes a bounded local rebuild by selecting --sandbox. */
export async function rebuildFromRecovery(recoveryFile: string, options: RebuildOptions) {
  if (options.sandbox !== true) throw new Error('Rebuild execution requires --sandbox');
  const descriptor = JSON.parse(readFileSync(recoveryFile, 'utf8'));
  if (typeof descriptor.workspace !== 'string') throw new Error('Recovery descriptor needs a workspace');
  const workspace = resolve(descriptor.workspace);
  const reference = descriptor.policyManifest ?? descriptor.policy;
  let value: unknown = reference;
  if (typeof reference === 'string') {
    const path = resolve(dirname(recoveryFile), reference);
    if (!inside(dirname(recoveryFile), path)) throw new Error('Recovery policy path escapes its directory');
    value = JSON.parse(readFileSync(path, 'utf8'));
  }
  const manifest = validatePolicyManifest(value);
  const selected = options.ids ? manifest.rebuilds.filter(contract => options.ids!.includes(contract.id)) : manifest.rebuilds;
  if (options.ids?.some(id => !manifest.rebuilds.some(contract => contract.id === id))) throw new Error('Unknown rebuild id');
  for (const entry of manifest.entries.filter(entry => entry.action === 'reference')) verifyReference(workspace, entry);
  const executions: {id: string; verifiedOutputs: Fingerprint[]; exitCode: number; sandbox: unknown}[] = [];
  const destination = join(dirname(recoveryFile), 'rebuild-verification.json');
  const record = (status: 'verified' | 'failed', error?: string) => {
    const result = {version: 1, operation: 'sandbox-rebuild', status, workspace, image: descriptor.image,
      completedAt: new Date().toISOString(), executions, ...(error ? {error} : {})};
    const temporary = `${destination}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify(result, null, 2)+'\n', {flag: 'wx', mode: 0o600});
    renameSync(temporary, destination);
    return result;
  };
  try {
    for (const contract of selected) {
      if (process.platform === 'win32') checkWindowsRebuild(workspace, contract);
      for (const fingerprint of contract.locks) verifyFingerprint(workspace, fingerprint);
      const writable = prepareOutputDirectories(workspace, manifest, contract);
      const cwd = policyFile(workspace, contract.cwd);
      if (!existsSync(cwd)) throw new Error(`Missing rebuild working directory ${contract.cwd}`);
      const run = process.platform === 'win32' ? runWindowsRebuild : runSandboxed;
      const result = await run({argv: contract.argv, cwd, read: [workspace, ...(options.read ?? [])], write: writable,
        timeoutMs: options.timeoutMs ?? 120_000});
      if (result.timedOut || result.exitCode !== 0) {
        const detail = result.timedOut ? 'timeout' : 'failure' in result ? result.failure : undefined;
        throw new Error(`Sandbox rebuild ${contract.id} failed with exit ${result.exitCode}${detail ? ' ('+detail+')' : ''}`);
      }
      if (process.platform === 'win32') checkWindowsRebuild(workspace, contract);
      for (const fingerprint of contract.locks) verifyFingerprint(workspace, fingerprint);
      for (const fingerprint of contract.outputs) verifyFingerprint(workspace, fingerprint);
      executions.push({id: contract.id, verifiedOutputs: contract.outputs, exitCode: result.exitCode, sandbox: result.backend});
    }
    return record('verified');
  } catch (error) {
    record('failed', error instanceof Error ? error.message : String(error));
    throw error;
  }
}
