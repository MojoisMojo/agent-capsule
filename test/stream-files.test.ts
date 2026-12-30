import { afterEach, expect, test } from 'bun:test';
import { lstatSync, mkdirSync, mkdtempSync, openSync, closeSync, writeSync, writeFileSync, readFileSync, renameSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Store, sync } from '../src/store.ts';
import { snapshotFile, restoreFile, hashFile, readFileChunks } from '../src/workspace/file-stream.ts';
import { sanitizeText, relocateTextChunks } from '../src/stream-sanitizer.ts';
import { saveCapture, load } from '../src/image.ts';
import type { Capture, FileNode } from '../src/types.ts';

const roots: string[] = [];
afterEach(() => { for (const path of roots.splice(0)) rmSync(path, {recursive: true, force: true}); });
function fixture() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'agent-go-stream-'));
  roots.push(root); return {root, store: new Store(join(root, 'store'))};
}
function* pieces(text: string, width = 31) { for (let offset = 0; offset < text.length; offset += width) yield text.slice(offset, offset + width); }
function sanitize(text: string, json = false, width = 31) {
  const report = {count: 0}; return {text: [...sanitizeText(pieces(text, width), report, json)].join(''), report};
}
function randomFile(path: string, bytes: number) {
  const descriptor = openSync(path, 'wx');
  const block = Buffer.alloc(64 * 1024);
  let state = 0x31415926;
  try {
    for (let offset = 0; offset < bytes; offset += block.length) {
      for (let index = 0; index < block.length; index++) { state ^= state << 13; state ^= state >>> 17; state ^= state << 5; block[index] = state & 255; }
      writeSync(descriptor, block.subarray(0, Math.min(block.length, bytes - offset)));
    }
  } finally { closeSync(descriptor); }
}

test('streaming credential matching consumes long tokens and private keys across boundaries', () => {
  const api = `sk-${'A'.repeat(200_000)}`;
  const bearer = `Bearer ${'B'.repeat(200_000)}`;
  const pem = `-----BEGIN RSA PRIVATE KEY-----\n${'C'.repeat(200_000)}\n-----END RSA PRIVATE KEY-----`;
  const result = sanitize(`你好𠮷 before ${api}\n${bearer}\n${pem}\nafter 🌿`);
  expect(result.text).toBe('你好𠮷 before [REDACTED]\n[REDACTED]\n[REDACTED]\nafter 🌿');
  expect(result.report.count).toBe(3);
  expect(sanitize(`bearer ${'X'.repeat(200_000)}\n`).text).toBe('[REDACTED]\n');
});

test('JSON lexical redaction preserves unchanged raw strings and recognizes escaped credential text', () => {
  const original = '{"text":"\\u4f60好𠮷","empty":"","value":12}';
  expect(sanitize(original, true, 1).text).toBe(original);
  const input = '{"api\\u004bey":"' + 'Q'.repeat(200_000) + '","message":"s\\u006b-' + 'X'.repeat(50) + '","password":"","secret":12}';
  const result = sanitize(input, true, 13);
  expect(JSON.parse(result.text)).toEqual({apiKey:'[REDACTED]', message:'[REDACTED]', password:'', secret:12});
  expect(result.report.count).toBe(2);
  const pem = JSON.stringify({note: `-----BEGIN PRIVATE KEY-----\n${'P'.repeat(80_000)}\n-----END PRIVATE KEY-----`, after: 'kept'});
  expect(JSON.parse(sanitize(pem, true, 1).text)).toEqual({note: '[REDACTED]', after: 'kept'});
});

test('streamed UTF8 files and JSONL survive capture and restore with bounded transforms', () => {
  const {root,store} = fixture();
  const path = join(root, 'source.jsonl');
  const first = JSON.stringify({text:'你好𠮷'.repeat(18_000), apiKey:'sensitive value'});
  const second = JSON.stringify({value:'Bearer ' + 'K'.repeat(100_000)});
  writeFileSync(path, first + '\n' + second + '\n');
  const report = {count:0};
  const file = snapshotFile(store,path,report,{json:true});
  const target = join(root,'target.jsonl');
  restoreFile(store,file,target);
  const rows = readFileSync(target,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(rows).toEqual([{text:'你好𠮷'.repeat(18_000),apiKey:'[REDACTED]'},{value:'[REDACTED]'}]);
  expect(report.count).toBe(2);
});

test.each([
  ['small.json', JSON.stringify({text: '-----BEGIN PRIVATE KEY-----'})],
  ['large.json', JSON.stringify({padding: 'x'.repeat(80_000), text: '-----BEGIN RSA PRIVATE KEY-----\nsecret'})],
  ['large.jsonl', JSON.stringify({padding: 'x'.repeat(80_000)}) + '\n' + JSON.stringify({text: '-----BEGIN EC PRIVATE KEY-----\nsecret'}) + '\n'],
  ['cross-fields.json', JSON.stringify({first: '-----BEGIN PRIVATE KEY-----secret', second: '-----END PRIVATE KEY-----'})],
  ['cross-rows.jsonl', JSON.stringify({text: '-----BEGIN PRIVATE KEY-----secret'}) + '\n' + JSON.stringify({text: '-----END PRIVATE KEY-----'}) + '\n'],
])('unterminated PEM in %s rejects capture before a ref is published', (name, text) => {
  const {root, store} = fixture();
  const workspace = join(root, 'workspace'); mkdirSync(workspace);
  writeFileSync(join(workspace, name), text);
  const capture: Capture = {harness: 'pi', harnessVersion: 'fixture',
    native: JSON.stringify({type: 'session', version: 3, id: 'invalid-pem', cwd: workspace}) + '\n',
    context: {messages: []}, model: {}, notes: []};
  expect(() => saveCapture(store, capture, {workspace, session: '', ref: 'invalid'})).toThrow('Unterminated private key');
  expect(store.readRef('invalid')).toBeNull();
});

test('path mappings cross buffers without cascading or splitting Unicode', () => {
  const source = ('𠮷'.repeat(16_000)) + '/old/root/a /old/rootSuffix /old/root /target/root';
  const mapped = [...relocateTextChunks(pieces(source, 7), [['/old/root','/target/root'],['/target/root','/other']])].join('');
  expect(mapped).toBe('𠮷'.repeat(16_000) + '/target/root/a /old/rootSuffix /target/root /other');
});

test('legacy fixed v1 chunk nodes restore byte-exactly and corrupt chunks do not publish a file', () => {
  const {root,store} = fixture();
  const first = Buffer.alloc(1024 * 1024, 7);
  const second = Buffer.from([0,255,12]);
  const file: FileNode = {kind:'file',mode:0o640,chunks:[store.put(first),store.put(second)]};
  const destination = join(root,'legacy.bin');
  restoreFile(store,file,destination);
  expect(hashFile(destination)).toBe(createHash('sha256').update(first).update(second).digest('hex'));
  writeFileSync(store.objectPath(file.chunks[1]),'corrupt');
  expect(()=>restoreFile(store,file,join(root,'bad.bin'))).toThrow('Corrupt object');
  expect(readdirSync(root)).not.toContain('bad.bin');
  expect(readdirSync(root).some(name=>name.startsWith('.agent-go-file-'))).toBe(false);
});

test('fstat detects concurrent payload writes before a file node is returned', () => {
  const {root,store} = fixture();
  const path = join(root,'changing.bin');
  randomFile(path,2 * 1024 * 1024);
  const original = store.put.bind(store);
  let changed = false;
  store.put = bytes => { const id = original(bytes); if (!changed) {changed=true;writeFileSync(path,'changed');} return id; };
  expect(()=>snapshotFile(store,path,{count:0})).toThrow('File changed during capture');
});

test('hashing and capture reject a same-size replacement after the initial path check', () => {
  const {root,store}=fixture();
  const path=join(root,'source.bin');
  writeFileSync(path,'one');
  const expected=lstatSync(path,{bigint:true});
  expect(hashFile(path,expected)).toBe(createHash('sha256').update('one').digest('hex'));
  renameSync(path,join(root,'previous.bin'));
  writeFileSync(path,'two');
  expect(()=>hashFile(path,expected)).toThrow('File changed during capture');
  expect(()=>snapshotFile(store,path,{count:0},{expected})).toThrow('File changed during capture');
});

test('capture rejects pathname replacement while its original descriptor remains unchanged', () => {
  const {root, store} = fixture();
  const path = join(root, 'replaced.bin');
  randomFile(path, 2 * 1024 * 1024);
  const original = store.put.bind(store);
  let changed = false;
  store.put = bytes => {
    const id = original(bytes);
    if (!changed) {
      changed = true;
      const replacement = join(root, 'replacement.bin');
      randomFile(replacement, 2 * 1024 * 1024);
      // Windows refuses to replace an open target directly. Move the original
      // aside first so the reader still holds it while the name is reused.
      if(process.platform==='win32')renameSync(path,join(root,'old.bin'));
      renameSync(replacement, path);
    }
    return id;
  };
  expect(() => snapshotFile(store, path, {count: 0})).toThrow('File changed during capture');
});

test('CDC insertion at byte zero transfers less than 4 MiB for a 64 MiB archive', () => {
  const {root,store} = fixture();
  const workspace = join(root,'workspace'); mkdirSync(workspace);
  const path = join(workspace,'archive.bin');
  randomFile(path,64 * 1024 * 1024);
  const capture: Capture = {harness:'pi',harnessVersion:'fixture',native:JSON.stringify({type:'session',version:3,id:'cdc-fixture',cwd:workspace})+'\n',context:{messages:[]},model:{},notes:[]};
  const saved = saveCapture(store,capture,{workspace,session:'',ref:'latest'});
  const target = new Store(join(root,'target-store'));
  sync(store,target,saved.image,'latest');
  const replacement = join(root,'replacement');
  const descriptor = openSync(replacement,'wx');
  try { writeSync(descriptor,Buffer.from('0123456789abcdef')); for(const block of readFileChunks(path)) writeSync(descriptor,block); }
  finally { closeSync(descriptor); }
  renameSync(replacement,path);
  const next = saveCapture(store,capture,{workspace,session:'',ref:'latest'});
  const delta = sync(store,target,next.image,'latest');
  expect(delta.transferredBytes).toBeLessThan(4 * 1024 * 1024);
  expect(delta.transferredBytes).toBeGreaterThan(16);
  const restored = load(target,'latest',join(root,'restored'));
  expect(hashFile(join(restored.workspace,'archive.bin'))).toBe(hashFile(path));
  console.log(JSON.stringify({cdcInsertionBytes:16,inputBytes:64*1024*1024,transferredBytes:delta.transferredBytes,transferredObjects:delta.transferredObjects}));
},120_000);
