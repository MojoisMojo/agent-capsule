// This tree binds the historical three-host, cross-OS, domain and release manifests.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {historicalDigests} from './historical-digests.ts';

export const launchRevision = '10b523a1850c61a9e6b0ec4beb11c051402b63ab';
const trees = new Map<string, string[]>();

export function launchFiles(root: string, prefixes: string[]) {
  let files = trees.get(root);
  if (!files) {
    files = execFileSync('git', ['-C', root, 'ls-tree', '-rz', '--name-only', launchRevision])
      .toString().split('\0').filter(Boolean);
    trees.set(root, files);
  }
  return files.filter(file => prefixes.some(prefix => file === prefix || file.startsWith(prefix + '/'))).sort();
}

export function checkLaunchFiles(root: string, recorded: Record<string, string>, expected: string[]) {
  assert.deepEqual(Object.keys(recorded).sort(), [...expected].sort(), 'Historical launch source set changed');
  const digests = historicalDigests(root, launchRevision, expected);
  for (const file of expected) assert.equal(recorded[file], digests.get(file), 'Historical launch source drift ' + file);
}
export function launchPackage(root: string) {
  return JSON.parse(execFileSync('git', ['-C', root, 'show', launchRevision + ':package.json'], {encoding:'utf8'}));
}
