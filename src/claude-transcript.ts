// Persistence and archive identities observed in Claude Code 2.1.332.
import {createHash} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {relocate} from './paths.ts';
import {MAX_SESSION_RECORD_BYTES} from './session-io.ts';
import {canonical} from './object-format.ts';
import {DatabaseSync} from './sqlite.ts';
import type {Json, RecordValue} from './types.ts';

export function claudeProjectDirectory(cwd: string): string {
  const key = cwd.replace(/[^a-zA-Z0-9]/g, '-');
  if (key.length <= 200) return key;
  let hash = 0;
  for (let i = 0; i < cwd.length; i++) hash = (Math.imul(hash, 31) + cwd.charCodeAt(i)) | 0;
  return key.slice(0, 200) + '-' + Math.abs(hash).toString(36);
}

function object(value: Json | undefined): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Claude transcript object');
  return value;
}

function hash(value: Json): string {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

function invalid(kind: string): never {
  throw new Error('Invalid or unsupported Claude request archive: ' + kind);
}

function offset(value: Json): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

// The archive stores cache controls separately. Only the three observed typed
// paths may designate a block. No user-supplied string is used as a property key.
function controls(row: RecordValue): Map<string, RecordValue> {
  const result = new Map<string, RecordValue>();
  if (!Array.isArray(row.cacheControl)) invalid('cache controls');
  for (const entry of row.cacheControl) {
    const {path, value} = object(entry);
    if (!Array.isArray(path) || !offset(path[1])) invalid('cache control index');
    if (!((path.length === 2 && (path[0] === 'system' || path[0] === 'tools')) ||
          (path.length === 4 && path[0] === 'messages' && path[2] === 'content' && offset(path[3]))))
      invalid('cache control path');
    const key = path.join('/');
    if (result.has(key)) invalid('duplicate cache control');
    result.set(key, object(value));
  }
  return result;
}

function decorate(blocks: Json, key: string, patches: Map<string, RecordValue>): Json {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map((block, i) => {
    const path = key + '/' + i;
    const value = patches.get(path);
    if (!value) return block;
    patches.delete(path);
    return {...object(block), cache_control:value};
  });
}

// Hash one message at a time. Stored requests refer to a prefix of an older
// request plus new message hashes. SQLite holds each distinct body and suffix.
function requestDigest(params: RecordValue, shape: RecordValue, row: RecordValue, messages: Iterable<string>): string {
  const digest = createHash('sha256').update('{');
  const patches = controls(row);
  const body: RecordValue = {...params, ...shape, messages:[]};
  const keys = Object.keys(body).filter(k => !['metadata','stream','thread','diagnostics','safeguards','data_flow'].includes(k)).sort();
  for (const [i,key] of keys.entries()) {
    digest.update((i ? ',' : '') + JSON.stringify(key) + ':');
    if (key === 'messages') {
      digest.update('[');
      let index = 0;
      for (const raw of messages) {
        const message = object(JSON.parse(raw));
        message.content = decorate(message.content, 'messages/' + index + '/content', patches);
        digest.update((index++ ? ',' : '') + canonical(message));
      }
      digest.update(']');
    } else {
      const value = body[key];
      digest.update(canonical(key === 'system' || key === 'tools' ? decorate(value,key,patches) : value));
    }
  }
  if (patches.size) invalid('cache control points outside request');
  return digest.update('}').digest('hex');
}

export interface ClaudeRequestProjection {
  requestId: string;
  accept(shape: RecordValue, params: RecordValue, messages: Iterable<RecordValue>): void;
}

function signedThinking(value:RecordValue):boolean {
  return value.type==='thinking' && typeof value.signature==='string' || value.type==='redacted_thinking';
}

// Signatures attest the whole block, including paths and unknown fields. Native
// replay must retain that block verbatim while relocating surrounding history.
// Other transformations (notably redaction) still pass through the strict guard.
export function relocateClaudeRow(row:RecordValue,mappings:[string,string][]):RecordValue {
  function preserve(source:Json,target:Json):Json {
    if(!source || typeof source!=='object')return target;
    if(Array.isArray(source)){
      if(!Array.isArray(target))invalid('relocation changed array shape');
      source.forEach((item,index)=>{target[index]=preserve(item,target[index]);});
    }else{
      if(signedThinking(source))return structuredClone(source);
      const after=object(target);
      for(const [key,value]of Object.entries(source))after[key]=preserve(value,after[key]);
    }
    return target;
  }
  return object(preserve(row,relocate(row,mappings)));
}

function checkSignedContent(source: Json, target: Json | undefined): void {
  if (!source || typeof source !== 'object') return;
  if (Array.isArray(source)) {
    source.forEach((item,i) => checkSignedContent(item, Array.isArray(target) ? target[i] : undefined));
    return;
  }
  if (signedThinking(source)) {
    if (JSON.stringify(target) !== JSON.stringify(source)) invalid('signed thinking changed during transformation');
    return;
  }
  const after = target && typeof target === 'object' && !Array.isArray(target) ? target : {};
  for (const [key,value] of Object.entries(source)) checkSignedContent(value,after[key]);
}

export function* rewriteClaudeArchive(rows: Iterable<RecordValue>, transform: (row:RecordValue) => RecordValue,
  projection?: ClaudeRequestProjection): Generator<RecordValue> {
  const directory = mkdtempSync(join(tmpdir(),'agent-go-claude-'));
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(join(directory,'archive.sqlite'));
    db.exec(`CREATE TABLE bodies (id TEXT PRIMARY KEY, mapped TEXT, source TEXT, target TEXT);
      CREATE TABLE requests (id TEXT PRIMARY KEY, base TEXT, kept INTEGER, length INTEGER);
      CREATE TABLE suffix (request TEXT, pos INTEGER, body TEXT, PRIMARY KEY(request,pos));
      BEGIN;`);
    const put = db.prepare('INSERT OR IGNORE INTO bodies VALUES (?,?,?,?)');
    const body = db.prepare('SELECT * FROM bodies WHERE id=?');
    const request = db.prepare('SELECT length FROM requests WHERE id=?');
    const putRequest = db.prepare('INSERT INTO requests VALUES (?,?,?,?)');
    const putSuffix = db.prepare('INSERT INTO suffix VALUES (?,?,?)');
    const chain = db.prepare(`WITH RECURSIVE chain(id,base,kept,lim) AS (
      SELECT id,base,kept,length FROM requests WHERE id=?
      UNION ALL SELECT r.id,r.base,r.kept,min(chain.lim,chain.kept)
        FROM requests r JOIN chain ON r.id=chain.base WHERE chain.kept>0 AND chain.lim>0)
      SELECT bodies.source,bodies.target FROM chain JOIN suffix ON suffix.request=chain.id AND suffix.pos<chain.lim
      JOIN bodies ON bodies.id=suffix.body ORDER BY suffix.pos`);
    function remember(source:Json,target:Json,expected?:Json) {
      const id=hash(source),mapped=hash(target);
      if (expected !== undefined && expected !== id) invalid('content hash mismatch');
      put.run(id,mapped,JSON.stringify(source),JSON.stringify(target));
      return mapped;
    }
    let group: {id:string; source:Json[]; target:Json[]; bytes:number; next:number} | undefined;
    function flushAssistant() {
      if (group) remember({role:'assistant',content:group.source},{role:'assistant',content:group.target});
      group=undefined;
    }
    // Parallel tool results are separate transcript rows, but one user body on
    // the wire. A retried request can append queued text before any response.
    let users:{source:Json[];target:Json[];bytes:number;rows:number;dirty:boolean}|undefined;
    function rememberUsers() {
      if(!users?.dirty || users.rows<2)return;
      remember({role:'user',content:users.source},{role:'user',content:users.target});
      users.dirty=false;
    }
    for (const row of rows) {
      // Source fields still participate in the original checksums below.
      const out=transform(structuredClone(row));
      checkSignedContent(row,out);
      if (row.type==='api-request') flushAssistant();
      if (row.type === 'api-request-shape') {
        if (typeof row.shapeHash !== 'string') invalid('missing shape hash');
        out.shapeHash=remember(object(row.shape),object(out.shape),row.shapeHash);
      } else if (row.type === 'api-request-blob') {
        if (typeof row.hash !== 'string') invalid('missing blob hash');
        const source=object(row.message),target=object(out.message);
        // Claude can store user and system text as a string
        // while its hash and request digest identify the ordinary text-block
        // wire form. Keep the stored shorthand; verify the exact same content
        // using the normalization already applied to ordinary transcript rows.
        const shorthand=(source.role==='user'||source.role==='system') && typeof source.content==='string'
          && Object.keys(source).every(key=>key==='role'||key==='content');
        if(shorthand && row.hash!==hash(source)){
          if(target.role!==source.role || typeof target.content!=='string'
            || Object.keys(target).some(key=>key!=='role'&&key!=='content'))invalid('string body changed shape during transformation');
          const wire=(message:RecordValue):RecordValue=>({role:message.role,content:[{type:'text',text:message.content}]});
          out.hash=remember(wire(source),wire(target),row.hash);
        }else out.hash=remember(source,target,row.hash);
      } else if (row.type === 'assistant' || row.type === 'user') {
        const source=object(row.message),target=object(out.message);
        // Claude may derive a body from the ordinary transcript and omit the
        // duplicate api-request-blob. String contents are normalized to blocks.
        const wire = (m:RecordValue):RecordValue => ({role:m.role,content:typeof m.content === 'string' ? [{type:'text',text:m.content}] : m.content});
        const before=wire(source),after=wire(target);
        remember(before,after);
        if(row.type==='assistant'){rememberUsers();users=undefined;}
        else if (!row.isSidechain && Array.isArray(before.content) && Array.isArray(after.content)) {
          users??={source:[],target:[],bytes:0,rows:0,dirty:false};
          users.bytes+=Buffer.byteLength(JSON.stringify(before.content))+Buffer.byteLength(JSON.stringify(after.content));
          if(users.bytes>2*MAX_SESSION_RECORD_BYTES)invalid('assembled user exceeds record bound');
          for(const part of before.content)users.source.push(part);
          for(const part of after.content)users.target.push(part);
          users.rows++;
          users.dirty=true;
        }
        // The CLI persists a multi-block API response as several assistant
        // records sharing a response id. The archive refers to their wire body.
        if (row.type==='assistant' && typeof source.id==='string' && typeof row.apiBlockIndex==='number') {
          const id=JSON.stringify([row.requestRef,source.id]);
          if (group?.id!==id) flushAssistant();
          group ??= {id,source:[],target:[],next:0,bytes:0};
          if (row.apiBlockIndex!==group.next || !Array.isArray(source.content) || !Array.isArray(target.content))
            invalid('assistant block order');
          group.next+=source.content.length;
          group.bytes+=Buffer.byteLength(JSON.stringify(source.content))+Buffer.byteLength(JSON.stringify(target.content));
          if(group.bytes>2*MAX_SESSION_RECORD_BYTES) invalid('assembled assistant exceeds record bound');
          for(const block of source.content) group.source.push(block);
          for(const block of target.content) group.target.push(block);
        }
      } else if (row.type === 'api-request') {
        if (row.cut || row.withheld || !Array.isArray(row.tail) || !offset(row.keep) ||
            typeof row.id !== 'string' || typeof row.shapeHash !== 'string' || typeof row.requestDigest !== 'string')
          invalid('request header');
        const shape=body.get(row.shapeHash);
        if (!shape) invalid('missing shape');
        rememberUsers();
        const base=typeof row.base === 'string' ? row.base : null;
        if (row.keep && (!base || Number(request.get(base)?.length ?? -1) < row.keep)) invalid('missing base request');
        putRequest.run(row.id,row.keep ? base : null,row.keep,row.keep+row.tail.length);
        out.shapeHash=String(shape.mapped);
        out.tail=row.tail.map((id,i) => {
          if (typeof id !== 'string') invalid('message reference');
          const found=body.get(id);
          if (!found) invalid('missing message ' + id);
          putSuffix.run(row.id as string,(row.keep as number)+i,id);
          return String(found.mapped);
        });
        const id=row.id;
        function* messages(field:'source'|'target') {
          for (const item of chain.iterate(id)) yield String(item[field]);
        }
        if (requestDigest(object(row.params),JSON.parse(String(shape.source)),row,messages('source')) !== row.requestDigest)
          invalid('request digest mismatch');
        const targetShape=object(JSON.parse(String(shape.target)));
        out.requestDigest=requestDigest(object(out.params),targetShape,out,messages('target'));
        if (projection?.requestId === id) {
          function* wireMessages() {for (const raw of messages('target')) yield object(JSON.parse(raw));}
          projection.accept(targetShape,object(out.params),wireMessages());
        }
      }
      yield out;
    }
  } finally {
    try {db?.close();} finally {rmSync(directory,{recursive:true,force:true});}
  }
}
