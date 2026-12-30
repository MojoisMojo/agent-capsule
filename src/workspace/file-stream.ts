import { createHash, randomUUID } from 'node:crypto';
import { constants, openSync, closeSync, readSync, writeSync, fstatSync, lstatSync, renameSync, unlinkSync, existsSync, chmodSync, type BigIntStats } from 'node:fs';
import { dirname, join } from 'node:path';
import { TextDecoder } from 'node:util';
import type { Store } from '../store.ts';
import { sameFileStat, type StatCacheStats } from './stat-cache.ts';
import type { FileNode, Json } from '../types.ts';
import { maskPersonalPaths, scrubJson, scrubText } from '../paths.ts';
import { contentDefinedChunks } from '../storage/objects/chunks.ts';
import { relocateTextChunks, sanitizeText } from '../stream-sanitizer.ts';

const READ_BYTES = 64 * 1024;
const SMALL_TEXT_BYTES = 64 * 1024;
interface Counter {count: number}
interface FileOptions { json?: boolean; gitConfig?: boolean; expected?: BigIntStats; io?: StatCacheStats; sourceWitness?:{sha256?:string} }

function* descriptorChunks(descriptor: number, io?: StatCacheStats): Generator<Buffer> {
  const buffer = Buffer.allocUnsafe(READ_BYTES);
  let position = 0;
  for (;;) {
    const count = readSync(descriptor, buffer, 0, buffer.length, position);
    if (!count) return;
    position += count;
    if (io) io.sourceBytesRead += count;
    yield buffer.subarray(0, count);
  }
}

function matchesPath(path:string,handle:BigIntStats,expected:BigIntStats){
  if(sameFileStat(handle,expected))return true;
  if(process.platform!=='win32' || !expected.isFile())return false;
  // Some Windows volumes report different metadata by name and by handle.
  // Verify both observations in their original domains before accepting.
  const check=openSync(path,'r');
  try{
    return sameFileStat(handle,fstatSync(check,{bigint:true})) &&
      sameFileStat(expected,lstatSync(path,{bigint:true}));
  }finally{closeSync(check);}
}

function unchanged(path: string, descriptor: number, before: BigIntStats) {
  const after = fstatSync(descriptor, {bigint: true});
  const current = lstatSync(path, {bigint: true});
  if (!sameFileStat(before, after) || !current.isFile() || !matchesPath(path,after,current)) throw new Error(`File changed during capture ${path}`);
}

function utf8(source: Iterable<Uint8Array>): boolean {
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  try {
    for (const bytes of source) {
      if (bytes.includes(0)) return false;
      decoder.decode(bytes, {stream: true});
    }
    decoder.decode();
    return true;
  } catch { return false; }
}

function* decode(source: Iterable<Uint8Array>): Generator<string> {
  const decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});
  for (const bytes of source) { const text = decoder.decode(bytes, {stream: true}); if (text) yield text; }
  const tail = decoder.decode(); if (tail) yield tail;
}

function* encode(source: Iterable<string>): Generator<Buffer> {
  for (const text of source) if (text) yield Buffer.from(text);
}

function scrubGitConfigText(text: string): {text: string; count: number} {
  let count = 0;
  let credentialSection = false;
  const lines = text.split('\n').filter(line => {
    const section = line.match(/^\s*\[([^\]]+)\]/);
    if (section) credentialSection = /^credential(?:\s|$)/i.test(section[1]);
    if (credentialSection || /^\s*(extraheader|sshcommand|password|token|apikey)\s*=/i.test(line)) { count++; return false; }
    return true;
  });
  const urls = lines.join('\n').replace(/(https?:\/\/)[^\s/@]+@/g, (_match, protocol) => { count++; return protocol; });
  const result = scrubText(urls);
  return {text: result.text, count: count + result.count};
}

function* gitConfigLines(source: Iterable<string>, report: Counter): Generator<string> {
  let pending = '';
  let credentialSection = false;
  function process(line: string): string | undefined {
    const section = line.match(/^\s*\[([^\]]+)\]/);
    if (section) credentialSection = /^credential(?:\s|$)/i.test(section[1]);
    if (credentialSection || /^\s*(extraheader|sshcommand|password|token|apikey)\s*=/i.test(line)) { report.count++; return undefined; }
    return line.replace(/(https?:\/\/)[^\s/@]+@/g, (_match, protocol) => { report.count++; return protocol; });
  }
  for (const block of source) {
    pending += block;
    for (let newline = pending.indexOf('\n'); newline >= 0; newline = pending.indexOf('\n')) {
      if (newline > READ_BYTES) throw new Error('Git config line exceeds streaming parser budget');
      const line = process(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      if (line !== undefined) yield `${line}\n`;
    }
    if (pending.length > READ_BYTES) throw new Error('Git config line exceeds streaming parser budget');
  }
  if (pending) { const line = process(pending); if (line !== undefined) yield line; }
}

/** Hash arbitrary file payloads with a bounded buffer and source revision checks. */
export function hashFile(path: string, expected?:BigIntStats, io?:StatCacheStats): string {
  const descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync(descriptor, {bigint: true});
    if (!before.isFile()) throw new Error(`Expected regular file ${path}`);
    if (expected && !matchesPath(path,before,expected)) throw new Error(`File changed during capture ${path}`);
    const digest = createHash('sha256');
    let observed=0;
    for (const bytes of descriptorChunks(descriptor,io)) {
      observed+=bytes.length;
      if (expected && observed>Number(expected.size)) throw new Error(`File grew during capture ${path}`);
      digest.update(bytes);
    }
    if (expected && observed!==Number(expected.size)) throw new Error(`File changed during capture ${path}`);
    unchanged(path, descriptor, before);
    return digest.digest('hex');
  } finally { closeSync(descriptor); }
}

/** Yield a borrowed read buffer, valid until the iterator advances. */
export function* readFileChunks(path: string): Generator<Buffer> {
  const descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync(descriptor, {bigint: true});
    if (!before.isFile()) throw new Error(`Expected regular file ${path}`);
    yield* descriptorChunks(descriptor);
    unchanged(path, descriptor, before);
  } finally { closeSync(descriptor); }
}

export function snapshotFile(store: Pick<Store, 'put'>, path: string, report: Counter, options: FileOptions = {}): FileNode {
  const descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync(descriptor, {bigint: true});
    if (!before.isFile()) throw new Error(`Expected regular file ${path}`);
    if (options.expected && !matchesPath(path,before,options.expected)) throw new Error(`File changed during capture ${path}`);
    // For the bounded same-tick proof, classification, sanitization and the raw
    // digest must refer to exactly the same bytes even on a coarse-clock disk.
    const readExactly = () => {
      const bytes = Buffer.alloc(Number(before.size));
      let offset = 0;
      for (const chunk of descriptorChunks(descriptor,options.io)) {
        if (offset+chunk.length>bytes.length) throw new Error(`File grew during capture ${path}`);
        bytes.set(chunk,offset); offset+=chunk.length;
      }
      if (offset!==bytes.length) throw new Error(`File changed during capture ${path}`);
      return bytes;
    };
    const captured = options.sourceWitness && before.size<=1024n*1024n ? readExactly() : undefined;
    const input = () => captured ? [captured] : descriptorChunks(descriptor,options.io);
    const text = utf8(input());
    unchanged(path, descriptor, before);
    let source: Iterable<Uint8Array> = input();
    if (text && before.size <= BigInt(SMALL_TEXT_BYTES)) {
      const bytes = captured ?? readExactly();
      const original = bytes.toString('utf8');
      let clean = options.gitConfig ? scrubGitConfigText(original) : scrubText(original);
      if (options.json) try {
        const result = scrubJson(JSON.parse(original) as Json);
        clean = result.count ? {text: `${JSON.stringify(result.value, null, 2)}\n`, count: result.count} : {text: original, count: 0};
      } catch {
        const counter = {count: 0};
        clean = {text: [...sanitizeText([original], counter, true)].join(''), count: counter.count};
      }
      const additional = {count: 0};
      clean = {text: [...sanitizeText([clean.text], additional, options.json, false)].join(''), count: clean.count + additional.count};
      report.count += clean.count;
      source = [Buffer.from(clean.text)];
    } else if (text) {
      let strings: Iterable<string> = decode(source);
      if (options.gitConfig) strings = gitConfigLines(strings, report);
      source = encode(sanitizeText(strings, report, options.json));
    }
    const chunks: string[] = [];
    for (const chunk of contentDefinedChunks(source)) chunks.push(store.put(chunk));
    unchanged(path, descriptor, before);
    if (captured && options.sourceWitness) options.sourceWitness.sha256=createHash('sha256').update(captured).digest('hex');
    return {kind: 'file', mode: Number(before.mode & 0o777n), chunks};
  } finally { closeSync(descriptor); }
}

function* verifiedObject(store: Store, id: string): Generator<Buffer> {
  const path = store.objectPath(id);
  const descriptor = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync(descriptor, {bigint: true});
    const digest = createHash('sha256');
    for (const bytes of descriptorChunks(descriptor)) { digest.update(bytes); yield bytes; }
    unchanged(path, descriptor, before);
    if (digest.digest('hex') !== id) throw new Error(`Corrupt object ${id}`);
  } finally { closeSync(descriptor); }
}

function* fileChunks(store: Store, file: FileNode): Generator<Buffer> {
  for (const id of file.chunks) yield* verifiedObject(store, id);
}

function* maskedChunks(input:Iterable<string>){
  // Keep the final token across chunk boundaries, including split drive names.
  let token='';
  for(const chunk of input){
    const text=token+chunk;
    let end=text.length;
    while(end&&!/[\s"'<>]/.test(text[end-1]))end--;
    if(end)yield maskPersonalPaths(text.slice(0,end));
    token=text.slice(end);
    if(token.length>65536){
      yield maskPersonalPaths(token.slice(0,-4096));
      token=token.slice(-4096);
    }
  }
  if(token)yield maskPersonalPaths(token);
}

export function relocateFileNode(store:Store,id:string,mappings:[string,string][],mask=false) {
  const file=store.json<FileNode>(id);
  if(!mappings.length||!utf8(fileChunks(store,file)))return id;
  const text=relocateTextChunks(decode(fileChunks(store,file)),mappings);
  const source=encode(mask?maskedChunks(text):text);
  const chunks:string[]=[];
  for(const chunk of contentDefinedChunks(source))chunks.push(store.put(chunk));
  return store.putJson({...file,chunks});
}

export function restoreFile(store: Store, file: FileNode, path: string, mappings: [string, string][] = []): void {
  const temporary = join(dirname(path), `.agent-go-file-${randomUUID()}`);
  const descriptor = openSync(temporary, 'wx', 0o600);
  let closed = false;
  try {
    let chunks: Iterable<Uint8Array> = fileChunks(store, file);
    if (mappings.length && utf8(chunks)) chunks = encode(relocateTextChunks(decode(fileChunks(store, file)), mappings));
    else chunks = fileChunks(store, file);
    for (const bytes of chunks) {
      let offset = 0;
      while (offset < bytes.length) {
        const count = writeSync(descriptor, bytes, offset, bytes.length - offset);
        if (!count) throw new Error('Unable to write restored file');
        offset += count;
      }
    }
    closeSync(descriptor);
    closed = true;
    if (existsSync(path)) throw new Error('Restored file destination appeared concurrently');
    chmodSync(temporary, file.mode);
    renameSync(temporary, path);
  } catch (error) {
    if (!closed) closeSync(descriptor);
    if (existsSync(temporary)) unlinkSync(temporary);
    throw error;
  }
}
