import { afterEach, expect, test } from 'bun:test';
import { closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createPolicyManifest, fingerprintFile, loadPolicy, pathAllocation, policyFile, validatePolicyManifest, verifyReference } from '../src/workspace/policy.ts';

const roots: string[] = [];
afterEach(() => { for (const path of roots.splice(0)) rmSync(path, {recursive: true, force: true}); });
function fixture() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'agent-go-policy-'));
  roots.push(root);
  return root;
}
function configure(root: string, rules: unknown[]) { writeFileSync(join(root,'.agentgo-policy.json'), JSON.stringify({version: 1, rules})); }

test('explicit rules override ignore/default selection and preserve protected credentials', () => {
  const root = fixture();
  writeFileSync(join(root,'.agentgoignore'),'*.tmp\n');
  configure(root,[{pattern:'cache/needed.bin',action:'keep'}, {pattern:'report.tmp',action:'keep'}]);
  const policy = loadPolicy(root);
  expect(policy.decide('cache','directory','git-selection').action).toBe('keep');
  expect(policy.decide('cache/needed.bin','file','git-selection').source.file).toBe('.agentgo-policy.json');
  expect(policy.decide('cache/needed.bin','file','git-selection').action).toBe('keep');
  expect(policy.decide('cache/other.bin','file','git-selection').action).toBe('omit');
  expect(policy.decide('report.tmp','file').action).toBe('keep');
  expect(policy.decide('other.tmp','file').action).toBe('omit');
  configure(root,[{pattern:'assets/*.bin',action:'reference',reference:{missing:'defer'}}]);
  expect(loadPolicy(root).decide('assets','directory','git-selection').action).toBe('keep');
  configure(root,[{pattern:'.env',action:'keep'}]);
  expect(() => loadPolicy(root).decide('.env','file','credential-file')).toThrow('protected');
});

test('classification retains sparse physical allocation and validates path containment', () => {
  const root = fixture();
  const path = join(root,'sparse.bin');
  const fd = openSync(path,'wx');
  try { ftruncateSync(fd, 100 * 1024 ** 3); } finally { closeSync(fd); }
  expect(pathAllocation(root,'sparse.bin')).toEqual({logicalBytes:100 * 1024 ** 3, physicalBytes:0, files:1});
  expect(() => policyFile(root,'../outside')).toThrow();
  const other = fixture();
  symlinkSync(other,join(root,'escape'));
  expect(() => policyFile(root,'escape/private')).toThrow('escapes');
});

test('reference manifests bind bytes and SHA while recording explicit missing behavior', () => {
  const root = fixture();
  writeFileSync(join(root,'weights.bin'),'synthetic-asset');
  configure(root,[{pattern:'weights.bin',action:'reference',reference:{missing:'defer',source:'https://example.invalid/model'}}]);
  const policy = loadPolicy(root);
  const manifest = createPolicyManifest(root,[policy.decide('weights.bin','file')],policy);
  expect(manifest.entries[0].reference?.sha256).toBe(fingerprintFile(join(root,'weights.bin')).sha256);
  expect(verifyReference(root,manifest.entries[0]).status).toBe('verified');
  rmSync(join(root,'weights.bin'));
  expect(verifyReference(root,manifest.entries[0]).status).toBe('deferred');
  manifest.entries[0].reference!.missing='error';
  expect(() => verifyReference(root,manifest.entries[0])).toThrow('missing');
});

test('rebuild manifest fingerprints kept locks and expected source outputs', () => {
  const root = fixture();
  mkdirSync(join(root,'cache'));
  writeFileSync(join(root,'project.lock'),'seed1');
  writeFileSync(join(root,'cache','generated.bin'),'generated');
  configure(root,[{pattern:'cache/',action:'rebuild',rebuild:{id:'cache',argv:['/usr/bin/true'],locks:[{path:'project.lock'}],outputs:[{path:'cache/generated.bin'}]}}]);
  const policy = loadPolicy(root);
  const manifest = createPolicyManifest(root,[policy.decide('cache','directory')],policy);
  expect(manifest.rebuilds[0].locks[0].sha256).toBe(fingerprintFile(join(root,'project.lock')).sha256);
  expect(manifest.rebuilds[0].outputs[0].bytes).toBe(9);
  expect(manifest.entries[0].action).toBe('rebuild');
  const damaged=structuredClone(manifest);
  damaged.rebuilds[0].outputs[0].path='../outside';
  expect(() => validatePolicyManifest(damaged)).toThrow();
  expect(readFileSync(join(root,'cache/generated.bin'),'utf8')).toBe('generated');
});

test('omitted symlinks are inventoried without following their external target', () => {
  const root = fixture();
  const outside = fixture();
  writeFileSync(join(outside,'private.bin'),'external material');
  symlinkSync(outside,join(root,'external-cache'));
  configure(root,[{pattern:'external-cache',action:'omit'}]);
  const policy = loadPolicy(root);
  const manifest = createPolicyManifest(root,[policy.decide('external-cache','link')],policy);
  expect(manifest.entries[0].logicalBytes).toBe(0);
  expect(manifest.entries[0].files).toBe(0);
  expect(() => pathAllocation(root,'external-cache')).toThrow('escapes');
});

test('ambiguous pruned parents and embedded credentials are rejected', () => {
  const root = fixture();
  configure(root,[{pattern:'cache/',action:'omit'},{pattern:'cache/needed',action:'keep'}]);
  expect(() => loadPolicy(root).decide('cache','directory')).toThrow('conflicts');
  configure(root,[{pattern:'x',action:'rebuild',rebuild:{id:'bad',argv:['/bin/echo',`sk-${'x'.repeat(30)}`],locks:[],outputs:[]}}]);
  expect(() => loadPolicy(root)).toThrow('credentials');
});
