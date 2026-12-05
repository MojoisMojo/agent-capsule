import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { Store, saveCapture, load, fork, sync, type Capture } from '../src/index.ts';
import { relocate, relocateText, scrubJson } from '../src/paths.ts';

const directories: string[] = [];
afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(process.env.AGENTI_TEST_TMP ?? tmpdir(), 'agenti-'));
  directories.push(root);
  const workspace = join(root, 'source');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'AGENTS.md'), 'Use the project conventions.\n');
  writeFileSync(join(workspace, 'data.txt'), 'one\n');
  const session = join(root, 'session.jsonl');
  const capture: Capture = { harness: 'pi', harnessVersion: '1.5.2',
    native: `${JSON.stringify({ type: 'session', version: 3, id: 'sample', cwd: workspace, timestamp: '2026-01-01T00:00:00Z' })}\n`,
    context: { messages: [{ role: 'system', content: `Working directory ${workspace}`, timestamp: 0 }, { role: 'user', content: 'Continue', timestamp: 1 }] },
    model: { provider: 'test', modelId: 'test' }, notes: [] };
  writeFileSync(session, capture.native);
  const store = new Store(join(root, 'store'));
  return { root, workspace, session, capture, store, options: { workspace, session, ref: 'latest' } };
}

describe('content-addressed images', () => {
  test('identical named saves reuse the root without allocating unreachable children', () => {
    const f = fixture();
    const first = saveCapture(f.store,f.capture,f.options);
    const before = f.store.fsck();
    for (let index=0;index<3;index++)
      expect(saveCapture(f.store,f.capture,f.options).image).toBe(first.image);
    const after = f.store.fsck();
    expect(after.valid).toBe(true);
    expect(after.objects).toBe(before.objects);
    expect(after.unreferenced).toBe(0);
  });

  test('native text credentials are case insensitive and incomplete private keys prevent ref publication',()=>{
    const f=fixture();
    const token='SyntheticOnly'.repeat(20000);
    const cleaned=scrubJson({content:'bearer '+token+'\nUTF-8 中文 🌱'});
    expect(cleaned.value).toEqual({content:'[REDACTED]\nUTF-8 中文 🌱'});
    expect(cleaned.count).toBe(1);
    f.capture.context.messages=[{role:'user',content:'-----BEGIN PRIVATE KEY-----'}];
    expect(()=>saveCapture(f.store,f.capture,f.options)).toThrow('Unterminated private key');
    expect(f.store.readRef('latest')).toBeNull();
  });
  test('stable saves reuse objects and restore workspace and native cwd', () => {
    const f = fixture();
    const first = saveCapture(f.store, f.capture, f.options);
    const again = saveCapture(f.store, f.capture, f.options);
    expect(again.image).toBe(first.image);
    const result = load(f.store, 'latest', join(f.root, 'restored'));
    expect(readFileSync(join(result.workspace, 'data.txt'), 'utf8')).toBe('one\n');
    expect(JSON.parse(readFileSync(result.session, 'utf8').trim()).cwd).toBe(result.workspace);
    expect(readFileSync(join(f.root, 'restored/recovery.json'), 'utf8')).toContain(first.image);
  });
  test('sync transfers only missing objects and is idempotent', () => {
    const f = fixture();
    writeFileSync(join(f.workspace, 'large.bin'), Buffer.alloc(2 * 1024 * 1024, 3));
    const first = saveCapture(f.store, f.capture, f.options);
    const target = new Store(join(f.root, 'remote'));
    const initial = sync(f.store, target, first.image, 'latest');
    expect(initial.transferredBytes).toBeGreaterThan(1024 * 1024);
    expect(sync(f.store, target, 'latest').transferredObjects).toBe(0);
    f.capture.context.messages = [...f.capture.context.messages as any[], { role: 'assistant', content: 'next', timestamp: 2 }];
    const next = saveCapture(f.store, f.capture, { ...f.options, parent: first.image });
    const delta = sync(f.store, target, next.image, 'latest');
    expect(delta.transferredBytes).toBeLessThan(4096);
    expect(target.resolve('latest')).toBe(next.image);
  });
  test('fork shares snapshot objects while obtaining a new native identity', () => {
    const f = fixture();
    const parent = saveCapture(f.store, f.capture, f.options).image;
    const child = fork(f.store, parent, 'child');
    expect(f.store.image(child.image).workspace).toBe(f.store.image(parent).workspace);
    const restored = load(f.store, 'child', join(f.root, 'fork'));
    expect(restored.sessionId).toBe(child.branch);
    expect(f.store.resolve('latest')).toBe(parent);
  });
  test('fork preserves a ref published concurrently while creating the branch', () => {
    const f = fixture();
    const parent = saveCapture(f.store, f.capture, f.options).image;
    const putJson = f.store.putJson.bind(f.store);
    f.store.putJson = value => {
      const id = putJson(value);
      f.store.publish('child', parent, null);
      return id;
    };
    expect(() => fork(f.store, parent, 'child')).toThrow('Ref changed concurrently');
    expect(f.store.resolve('child')).toBe(parent);
  });
  test('credentials are excluded or scrubbed in snapshots', () => {
    const f = fixture();
    const secret = `sk-${'x'.repeat(30)}`;
    writeFileSync(join(f.workspace, '.env'), `KEY=${secret}`);
    writeFileSync(join(f.workspace, 'settings.json'), JSON.stringify({ apiKey: secret, enabled: true }));
    writeFileSync(join(f.workspace, 'notes.txt'), `Example ${secret}`);
    writeFileSync(join(f.workspace, 'private.pem'), '-----BEGIN PRIVATE KEY-----\nfixture-private-data\n-----END PRIVATE KEY-----\n');
    const saved = saveCapture(f.store, f.capture, f.options);
    const restored = load(f.store, saved.image, join(f.root, 'clean'));
    expect(saved.report.excluded).toContain('.env');
    expect(saved.report.count).toBe(3);
    expect(readFileSync(join(restored.workspace, 'settings.json'), 'utf8')).not.toContain(secret);
    expect(readFileSync(join(restored.workspace, 'notes.txt'), 'utf8')).not.toContain(secret);
    expect(readFileSync(join(restored.workspace, 'private.pem'), 'utf8')).not.toContain('fixture-private-data');
  });
  test('corruption is rejected before a destination is published', () => {
    const f = fixture();
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const object = f.store.image(saved).native[0];
    writeFileSync(f.store.objectPath(object), 'corrupt');
    expect(() => load(f.store, saved, join(f.root, 'bad'))).toThrow('Corrupt object');
    expect(readdirSync(f.root)).not.toContain('bad');
  });
  test.each(['..', '/tmp/escape', 'a/b', 'a\\b', '\0'])('rejects tree path %j', name => {
    const f = fixture();
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const tree = f.store.putJson({ kind: 'tree', entries: [{ name, kind: 'link', target: 'inside' }] });
    const malicious = f.store.putJson({ ...f.store.image(saved), workspace: tree });
    expect(() => load(f.store, malicious, join(f.root, 'bad'))).toThrow('Invalid path component');
  });
  test('omits escaping links, rejects them in strict mode and restores safe links', () => {
    const f = fixture();
    symlinkSync('data.txt', join(f.workspace, 'safe'));
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const restored = load(f.store, saved, join(f.root, 'safe-copy'));
    expect(readFileSync(join(restored.workspace, 'safe'), 'utf8')).toBe('one\n');
    symlinkSync('../../external', join(f.workspace, 'bad'));
    expect(saveCapture(f.store,f.capture,f.options).report.skippedExternalSymlinks).toEqual(['bad']);
    expect(() => saveCapture(f.store,f.capture,{...f.options,strictSymlinks:true})).toThrow('External symbolic link');
    const evilTree = f.store.putJson({ kind: 'tree', entries: [{ name: 'bad', kind: 'link', target: '/tmp' }] });
    const malicious = f.store.putJson({ ...f.store.image(saved), workspace: evilTree });
    expect(() => load(f.store, malicious, join(f.root, 'malicious'))).toThrow('Symbolic link escapes');
    expect(readdirSync(f.root).filter(path => path.startsWith('.agenti-'))).toEqual([]);
  });
  test('an existing destination and published ref survive failed retries', () => {
    const f = fixture();
    const saved = saveCapture(f.store, f.capture, f.options).image;
    load(f.store, saved, join(f.root, 'copy'));
    expect(() => load(f.store, saved, join(f.root, 'copy'))).toThrow('Destination already exists');
    expect(f.store.resolve('latest')).toBe(saved);
    expect(() => f.store.publish('../escape', saved)).toThrow();
  });
  test('duplicate entries and unknown formats fail closed', () => {
    const f = fixture();
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const tree = f.store.putJson({ kind: 'tree', entries: [{ name: 'x', kind: 'link', target: 'data.txt' }, { name: 'x', kind: 'link', target: 'data.txt' }] });
    expect(() => load(f.store, f.store.putJson({ ...f.store.image(saved), workspace: tree }), join(f.root, 'bad'))).toThrow('Duplicate');
    expect(() => load(f.store, f.store.putJson({ ...f.store.image(saved), version: 99 }), join(f.root, 'bad'))).toThrow('Unsupported');
  });
  test('path mappings match boundaries and do not cascade', () => {
    expect(relocateText('/a/file /ab/file /a', [['/a', '/target'], ['/target', '/other']])).toBe('/target/file /ab/file /target');
    const argumentsJson = JSON.stringify({ path: '/a/file' }).replaceAll('/', '\\/');
    const mapped = relocate({ arguments: argumentsJson }, [['/a', '/target']]) as { arguments: string };
    expect(JSON.parse(mapped.arguments).path).toBe('/target/file');
  });
  test('capture inside an unrelated ignored ancestor preserves local files', () => {
    const f = fixture();
    execFileSync('git', ['init', '-q', f.root]);
    writeFileSync(join(f.root, '.gitignore'), '/source/\n');
    const image = saveCapture(f.store, f.capture, f.options).image;
    const result = load(f.store, image, join(f.root, 'restored'));
    expect(readFileSync(join(result.workspace, 'AGENTS.md'), 'utf8')).toContain('project conventions');
  });
  test('compare-and-swap rejects a stale publisher and preserves the current ref', () => {
    const f = fixture();
    const first = saveCapture(f.store, f.capture, f.options).image;
    writeFileSync(join(f.workspace, 'data.txt'), 'changed');
    const second = saveCapture(f.store, f.capture, f.options).image;
    expect(f.store.image(second).parent).toBe(first);
    expect(() => f.store.publish('latest', first, first)).toThrow('Ref changed concurrently');
    expect(f.store.resolve('latest')).toBe(second);
    expect(saveCapture(f.store, f.capture, f.options).image).toBe(second);
  });
  test('rejects symlink ancestor traversal while keeping publication atomic', () => {
    const f = fixture();
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const tree = f.store.putJson({ kind: 'tree', entries: [
      { name: 'x', kind: 'link', target: '.' },
      { name: 'escape', kind: 'link', target: 'x/../outside' },
    ] });
    const malicious = f.store.putJson({ ...f.store.image(saved), workspace: tree });
    expect(() => load(f.store, malicious, join(f.root, 'escaped'))).toThrow('Symbolic link escapes destination');
    expect(readdirSync(f.root)).not.toContain('escaped');
    symlinkSync('.', join(f.workspace, 'x'));
    symlinkSync('x/../outside', join(f.workspace, 'escape'));
    symlinkSync(f.workspace+'/x/../outside',join(f.workspace,'absolute-escape'));
    expect(saveCapture(f.store,f.capture,f.options).report.skippedExternalSymlinks).toEqual(['absolute-escape','escape']);
    expect(() => saveCapture(f.store,f.capture,{...f.options,strictSymlinks:true})).toThrow('Symbolic link escapes destination');
  });
  test('restores Git HEAD, index, staged changes and untracked working files', () => {
    const f = fixture();
    const git = (...args: string[]) => execFileSync('git', ['-C', f.workspace, ...args], { encoding: 'utf8' });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'initial');
    writeFileSync(join(f.workspace, '.git/hooks/pre-commit'), '#!/bin/sh\nprintf verified > hook-ran\n', { mode: 0o755 });
    writeFileSync(join(f.workspace, 'data.txt'), 'staged\n');
    git('add', 'data.txt');
    writeFileSync(join(f.workspace, 'AGENTS.md'), 'working change\n');
    writeFileSync(join(f.workspace, 'untracked.txt'), 'untracked\n');
    const expectedStatus = git('status', '--porcelain');
    const saved = saveCapture(f.store, f.capture, f.options).image;
    const restored = load(f.store, saved, join(f.root, 'restored'));
    const actualStatus = execFileSync('git', ['-C', restored.workspace, 'status', '--porcelain'], { encoding: 'utf8' });
    expect(actualStatus).toBe(expectedStatus);
    expect(execFileSync('git', ['-C', restored.workspace, 'rev-parse', 'HEAD'], { encoding: 'utf8' })).toBe(git('rev-parse', 'HEAD'));
    execFileSync('git', ['-C', restored.workspace, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'continued']);
    expect(readFileSync(join(restored.workspace, 'hook-ran'), 'utf8')).toBe('verified');
  });
  test('linked worktrees become self-contained with their own branch and index', () => {
    const f = fixture();
    const git = (...args: string[]) => execFileSync('git', ['-C', f.workspace, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'initial');
    const linked = join(f.root, 'linked');
    git('worktree', 'add', '-b', 'linked-branch', linked);
    // Recent Git versions create refs/ even before this worktree has any private refs.
    const linkedGit = (...args: string[]) => execFileSync('git', ['-C', linked, ...args], {encoding:'utf8'});
    mkdirSync(join(linkedGit('rev-parse', '--absolute-git-dir').trim(), 'refs'), {recursive:true});
    git('update-ref', 'refs/worktree/main-only', 'HEAD');
    linkedGit('update-ref', 'refs/worktree/linked-only', 'HEAD');
    writeFileSync(join(linked, 'data.txt'), 'linked change\n');
    execFileSync('git', ['-C', linked, 'add', 'data.txt']);
    const capture = { ...f.capture, native: f.capture.native.split(f.workspace).join(linked),
      context: JSON.parse(JSON.stringify(f.capture.context).split(f.workspace).join(linked)) };
    const image = saveCapture(f.store, capture, { ...f.options, workspace: linked }).image;
    const target = load(f.store, image, join(f.root, 'restored'));
    const targetGit = (...args: string[]) => execFileSync('git', ['-C', target.workspace, ...args], { encoding: 'utf8' });
    expect(targetGit('branch', '--show-current').trim()).toBe('linked-branch');
    expect(targetGit('rev-parse', '--verify', 'HEAD')).toBe(linkedGit('rev-parse', 'HEAD'));
    expect(targetGit('for-each-ref', '--format=%(refname) %(objectname)')).toBe(linkedGit('for-each-ref', '--format=%(refname) %(objectname)'));
    expect(targetGit('reflog', 'show', 'linked-branch')).toBe(linkedGit('reflog', 'show', 'linked-branch'));
    expect(targetGit('status', '--porcelain')).toBe(execFileSync('git', ['-C', linked, 'status', '--porcelain'], { encoding: 'utf8' }));
    expect(targetGit('rev-parse', '--git-common-dir').trim()).toBe('.git');
  });
  test('Git authentication settings are scrubbed while remotes remain usable', () => {
    const f = fixture();
    const git = (...args: string[]) => execFileSync('git', ['-C', f.workspace, ...args], { encoding: 'utf8' });
    git('init', '-q');
    git('add', '.');
    const monitor = join(f.workspace, 'monitor.sh');
    writeFileSync(monitor, '#!/bin/sh\nprintf invoked > monitor-ran\n', { mode: 0o755 });
    git('config', 'core.fsmonitor', monitor);
    git('config', 'credential.helper', '!echo private-credential');
    git('config', 'http.extraheader', 'Authorization: Bearer private-credential');
    git('remote', 'add', 'origin', 'https://user:private-credential@service.example/repo.git');
    const image = saveCapture(f.store, f.capture, f.options).image;
    expect(readdirSync(f.workspace)).not.toContain('monitor-ran');
    const target = load(f.store, image, join(f.root, 'restored'));
    const config = readFileSync(join(target.workspace, '.git/config'), 'utf8');
    expect(config).not.toContain('private-credential');
    expect(config).toContain('https://service.example/repo.git');
    expect(readFileSync(join(f.workspace, '.git/config'), 'utf8')).toContain('private-credential');
  });
});
