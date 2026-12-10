import {afterEach, expect, test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {PassThrough} from 'node:stream';
import {FrameReader, writeFrame, writeObject} from '../src/binary-frames.ts';
import {incomingStore} from '../src/distribution.ts';
import {serveSSHStdio} from '../src/ssh.ts';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createBundle, unbundle} from '../src/bundle.ts';
import {saveCapture} from '../src/image.ts';
import {Store} from '../src/store.ts';
import type {Capture} from '../src/types.ts';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive:true, force:true}); });

function fixture() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'portable-'));
  roots.push(root);
  const workspace = join(root, 'source');
  mkdirSync(workspace);
  const content = Buffer.from(Array.from({length:512 * 1024}, (_,i) => i % 251));
  writeFileSync(join(workspace,'asset.bin'), content);
  writeFileSync(join(workspace,'script'), 'hello\r\n', {mode:0o755});
  chmodSync(join(workspace,'script'), 0o751);
  symlinkSync('script', join(workspace,'alias'));
  const session = join(root,'session.jsonl');
  const capture: Capture = {harness:'pi', harnessVersion:'1.5.2',
    native:JSON.stringify({type:'session', version:3, id:'portable', cwd:workspace, timestamp:'2026-01-01T00:00:00Z'}) + '\n',
    context:{messages:[{role:'user', content:'investigate'}]}, model:{provider:'fixture', modelId:'fixture'}, notes:[]};
  writeFileSync(session, capture.native);
  const store = new Store(join(root,'store'));
  const first = saveCapture(store, capture, {workspace,session,ref:'first'}).image;
  capture.context.messages = [{role:'user', content:'investigate'}, {role:'assistant', content:'continue'}];
  const next = saveCapture(store, capture, {workspace,session,ref:'next',parent:first}).image;
  return {root,store,first,next};
}

test('AGB complete and base-relative streams are deterministic and independently importable', async () => {
  const {root,store,first,next} = fixture();
  const full = join(root,'full.agb'), delta = join(root,'delta.agb'), copy = join(root,'copy.agb');
  const initial = await createBundle(store,'first',full);
  expect(initial.transferredBytes).toBeGreaterThan(512 * 1024);
  await createBundle(store,first,copy);
  expect(readFileSync(copy).equals(readFileSync(full))).toBe(true);
  await expect(createBundle(store,'next',full)).rejects.toThrow();
  const patch = await createBundle(store,'next',delta,'first');
  expect(patch.transferredBytes).toBeLessThan(4096);
  expect(lstatSync(delta).size).toBeLessThan(8192);
  const target = new Store(join(root,'target'));
  await expect(unbundle(target,delta,{ref:'release'})).rejects.toThrow();
  expect(target.fsck().objects).toBe(0);
  const decoded = await unbundle(target,full,{ref:'release',expected:null});
  expect(decoded.image).toBe(first);
  expect(decoded.transferredBytes).toBe(initial.transferredBytes);
  await expect(unbundle(target,delta,{ref:'release',expected:null})).rejects.toThrow('concurrently');
  expect(target.resolve('release')).toBe(first);
  expect(target.fsck().unreferenced).toBe(0);
  expect((await unbundle(target,delta,{ref:'release',expected:first})).image).toBe(next);
  expect(target.resolve('release')).toBe(next);
  expect(target.fsck().valid).toBe(true);
  const empty = join(root,'same.agb');
  expect((await createBundle(store,'next',empty,'next')).transferredObjects).toBe(0);
  expect((await unbundle(target,empty)).transferredBytes).toBe(0);
});

test('AGB rejects incomplete, damaged or surplus bytes before publication and checks self-containment on a warm store', async () => {
  const {root,store,first} = fixture();
  const full = join(root,'full.agb');
  await createBundle(store, first, full);
  const bytes = readFileSync(full);
  const target = new Store(join(root,'target'));
  const bad = join(root,'bad.agb');
  const swapped = Buffer.from(bytes);
  swapped[swapped.length - 1] ^= 0xff;
  const invalid = [bytes.subarray(0,-1), swapped, Buffer.concat([bytes,Buffer.from([0])])];
  for (const input of invalid) {
    writeFileSync(bad,input);
    await expect(unbundle(target,bad,{ref:'next'})).rejects.toThrow();
    expect(target.readRef('next')).toBeNull();
    expect(target.fsck().objects).toBe(0);
  }
  await unbundle(target,full,{ref:'valid'});
  const headerEnd = 12 + bytes.readUInt32BE(8);
  const header = JSON.parse(bytes.toString('utf8',12,headerEnd));
  header.objects--;
  const reduced = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(reduced.length);
  const firstFrameEnd = headerEnd + 4 + bytes.readUInt32BE(headerEnd);
  const firstFrame = JSON.parse(bytes.toString('utf8',headerEnd+4,firstFrameEnd));
  writeFileSync(bad,Buffer.concat([bytes.subarray(0,8), length, reduced, bytes.subarray(firstFrameEnd + firstFrame.size)]));
  await expect(unbundle(target,bad,{ref:'next'})).rejects.toThrow('Incomplete bundle inventory');
  expect(target.readRef('next')).toBeNull();
  expect(target.resolve('valid')).toBe(first);
});

test('SSH helper negotiates push, pull, incremental reuse and atomic remote restore over isolated process pipes', () => {
  const {root, store, first, next} = fixture();
  const cli = resolve(import.meta.dir,'../src/cli.ts');
  const bin = join(root,'bin');
  mkdirSync(bin);
  // Test the OpenSSH argv boundary separately from real network/OS coverage.
  // The shim accepts only the exact argv contract, then runs its remote command.
  writeFileSync(join(bin,'ssh'), [
    '#!/bin/sh', 'set -eu',
    '[ "$#" = 8 ] && [ "$1" = -T ] && [ "$2" = -p ] && [ "$3" = 2222 ] && [ "$4" = -l ] && [ "$5" = runner ] && [ "$6" = -- ] && [ "$7" = peer ] || exit 97',
    'exec /bin/sh -c "$8"',''].join('\n'),{mode:0o755});
  const remoteBin = join(bin, "agent go's");
  writeFileSync(remoteBin,'#!/bin/sh\nexec "$TEST_BUN" "$TEST_CLI" "$@"\n',{mode:0o755});
  const peer = join(root,"peer 倉庫's");
  const uri = 'ssh://runner@peer:2222' + encodeURI(peer);
  const env = {...process.env, PATH:bin+':'+process.env.PATH, AGENT_GO_SSH_REMOTE_BIN:remoteBin, TEST_BUN:process.execPath, TEST_CLI:cli};
  const invoke = (...args:string[]) => JSON.parse(execFileSync(process.execPath,[cli,...args],{env,encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}));
  const push = (selector:string) => invoke('sync',selector,'--store',store.root,'--to',uri,'--ref','team');
  expect(push('first').image).toBe(first);
  const repeated = push('first');
  expect(repeated.transferredBytes).toBe(0);
  expect(repeated.wire.controlBytes).toBeLessThan(1024);
  expect(repeated.wire.controlBytes).toBe(repeated.wire.sentBytes+repeated.wire.receivedBytes);
  const increment = push('next');
  expect(increment.transferredBytes).toBeLessThan(4096);
  expect(increment.wire.controlBytes).toBeLessThan(2048);
  const into = join(root,'remote output');
  const migrated = invoke('migrate','next','--store',store.root,'--to',uri,'--ref','team','--into',into,'--isolated-state');
  expect(migrated.transferredObjects).toBe(0);
  expect(migrated.restored.image).toBe(next);
  expect(readlinkSync(join(into,'workspace/alias'))).toBe('script');
  expect(lstatSync(join(into,'workspace/script')).mode & 0o777).toBe(0o751);
  expect(readFileSync(join(into,'workspace/script'),'utf8')).toBe('hello\r\n');
  expect(existsSync(migrated.restored.session)).toBe(true);
  expect(() => invoke('migrate','next','--store',store.root,'--to',uri,'--into',into,'--isolated-state')).toThrow();
  expect(readdirSync(root).some(name=>name.startsWith('.agenti-'))).toBe(false);
  const local = join(root,'pulled');
  const pull = () => invoke('sync','team','--from',uri,'--store',local,'--ref','local');
  expect(pull().transferredBytes).toBeGreaterThan(512 * 1024);
  const again = pull();
  expect(again.transferredObjects).toBe(0);
  expect(again.wire.controlBytes).toBeLessThan(1024);
  expect(new Store(local).resolve('local')).toBe(next);
  expect(new Store(peer).fsck().unreferenced).toBe(0);
}, 60000);

test('SSH retry negotiates completed objects from quarantine after an interrupted body', async () => {
  const {root,store,first} = fixture();
  const target = new Store(join(root,'interrupted'));
  // Deliberately send the large object first so the resumed byte count is measurable.
  const ids = [...store.reachable(first)].sort((a,b) => lstatSync(store.objectPath(b)).size - lstatSync(store.objectPath(a)).size);
  async function start() {
    const input = new PassThrough(), output = new PassThrough();
    const done = serveSSHStdio(input,output).then(()=>null, error=>(error as Error));
    const read = new FrameReader(output);
    const write = (part:Buffer) => new Promise<void>((resolve,reject) => {
      input.write(Buffer.from(part), error=>error ? reject(error) : resolve());
    });
    await writeFrame(write, {op:'hello', protocol:'agent-go/ssh/1', direction:'push', store:target.root, options:{ref:'main'}});
    await writeFrame(write, {op:'image', image:first, count:ids.length});
    await writeFrame(write, {op:'offer', ids});
    const need = (await read.frame('need')).ids as string[];
    return {input, read, write, done, need};
  }
  const initial = await start();
  expect(initial.need).toEqual(ids);
  const completedBytes = await writeObject(initial.write,store,ids[0]);
  await writeFrame(initial.write,{op:'object',id:ids[1],size:lstatSync(store.objectPath(ids[1])).size});
  initial.input.end(Buffer.from('x'));
  expect((await initial.done)?.message).toMatch(/Truncated/);
  expect(target.readRef('main')).toBeNull();
  expect(target.fsck().objects).toBe(0);
  expect(incomingStore(target,first).verify(ids[0])).toBe(completedBytes);
  expect(existsSync(incomingStore(target,first).objectPath(ids[1]))).toBe(false);
  const retry = await start();
  expect(retry.need).toEqual(ids.slice(1));
  let bytes = 0;
  for (const id of retry.need) bytes += await writeObject(retry.write,store,id);
  expect(bytes).toBeLessThan(completedBytes);
  await retry.read.frame('received');
  await writeFrame(retry.write,{op:'commit'});
  const receipt = await retry.read.frame('published');
  retry.input.end();
  expect(await retry.done).toBeNull();
  expect(receipt.protocol).toBe('agent-go/ssh/1');
  expect(receipt.transferredBytes).toBe(bytes);
  expect(target.resolve('main')).toBe(first);
  expect(target.fsck().unreferenced).toBe(0);
});

test('the upgraded SSH sender can stream a complete inventory to a legacy v1 receiver', async () => {
  const {store,first} = fixture();
  const input = new PassThrough(), output = new PassThrough();
  const done = serveSSHStdio(input,output);
  const read = new FrameReader(output);
  const write = (bytes:Buffer) => {input.write(bytes);};
  await writeFrame(write,{op:'hello',protocol:'agent-go/ssh/1',direction:'pull',store:store.root,selector:'first'});
  const image = await read.frame('image');
  expect(image.protocol).toBe('capsule/ssh/1');
  const ids = new Set<string>();
  // An existing v1 receiver answers a plain need frame and has no base negotiation.
  for (;;) {
    const message = await read.frame();
    if (message.op === 'commit') break;
    expect(message.op).toBe('offer');
    for (const id of message.ids as string[]) ids.add(id);
    await writeFrame(write,{op:'need',ids:[]});
    await writeFrame(write,{op:'received'});
  }
  expect(ids).toEqual(store.reachable(first));
  await writeFrame(write,{op:'published',image:first,reachableObjects:ids.size,transferredObjects:0,transferredBytes:0});
  await done;
  input.end(); output.end();
});
