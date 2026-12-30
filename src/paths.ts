import {win32} from 'node:path';
import {pathToFileURL} from 'node:url';
import {archiveFilePath,pathSyntax,rebasePath} from './migration-paths.ts';
import {relocateTextChunks} from './stream-sanitizer.ts';
import {linkSpelling} from './platform/fs.ts';
import { isAbsolute, relative, resolve, sep, dirname, join } from 'node:path';
import { lstatSync, readlinkSync, realpathSync } from 'node:fs';
import type { Json, RecordValue } from './types.ts';
import {quotedPemMarker} from './pem-markers.ts';

export function inside(root: string, path: string): boolean {
  const tail = relative(resolve(root), resolve(path));
  return tail === '' || (!tail.startsWith(`..${sep}`) && tail !== '..' && !isAbsolute(tail));
}

// Preserve the component order: a symlink before ".." can change its meaning.
function absoluteLinkTail(boundary:string,root:string,target:string):string|undefined {
  target=linkSpelling(target);
  for(const spelling of [boundary,resolve(root)].map(path=>linkSpelling(path))){
    if(target===spelling)return '';
    const prefix=spelling.endsWith('/')?spelling:spelling+'/';
    if(target.startsWith(prefix))return target.slice(prefix.length);
  }
}

export function portableLinkTarget(root:string,path:string,target:string):string|undefined {
  if(!isAbsolute(target))return linkSpelling(target);
  const tail=absoluteLinkTail(realpathSync(root),root,target);
  if(tail===undefined)return;
  return [linkSpelling(relative(dirname(path),root)),tail].filter(Boolean).join('/') || '.';
}

export function containedLink(root: string, path: string, target: string): boolean {
  const boundary = realpathSync(root);
  let current = join(boundary, relative(resolve(root), dirname(path)));
  let pending = linkSpelling(target).split('/');
  if (isAbsolute(target)) {
    const tail=absoluteLinkTail(boundary,root,target);
    if(tail===undefined)return false;
    current = boundary;
    pending = tail.split('/');
  }
  let expansions = 0;
  while (pending.length) {
    const component = pending.shift()!;
    if (!component || component === '.') continue;
    if (component === '..') {
      current = dirname(current);
    } else {
      const next = join(current, component);
      let symbolic = false;
      try { symbolic = lstatSync(next).isSymbolicLink(); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      if (symbolic) {
        if (++expansions > 40) throw new Error('Cyclic symbolic link');
        const nested = readlinkSync(next);
        if (isAbsolute(nested)) {
          const tail=absoluteLinkTail(boundary,root,nested);
          if(tail===undefined)return false;
          current = boundary;
          pending = [...tail.split('/'), ...pending];
        } else pending = [...linkSpelling(nested).split('/'), ...pending];
      } else current = next;
    }
    if (!inside(boundary, current)) return false;
  }
  return true;
}

// Control files are read before the tree walk. Never open an external link
// here merely to discover the policy that will be applied to the snapshot.
export function isExternalConfigLink(root:string,path:string):boolean {
  return lstatSync(path,{throwIfNoEntry:false})?.isSymbolicLink()===true &&
    !containedLink(root,path,readlinkSync(path));
}

export function assertContainedLink(root: string, path: string, target: string): void {
  if (!containedLink(root,path,target)) throw new Error('Symbolic link escapes destination');
}

export function relocateText(text: string, mappings: [string, string][]): string {
  if(!text || !mappings.length)return text;
  if(text.startsWith('file://')){
    try{
      const file=archiveFilePath(text);
      const mapped=rebasePath(file,mappings);
      if(mapped)return pathToFileURL(mapped,{windows:pathSyntax(mapped)===win32}).href;
    }catch{/* Keep non-file text and malformed URLs readable. */}
    return text;
  }
  // Structured path fields may contain spaces. Don't treat a list of paths
  // or a command line as a single filename.
  if(pathSyntax(text).isAbsolute(text) && !/[\r\n]|\s+(?:-|[a-z]:[/\\]|[/\\])/i.test(text)
    && mappings.some(([from,to])=>pathSyntax(from)!==pathSyntax(to)||pathSyntax(from)===win32)){
    const mapped=rebasePath(text,mappings);
    if(mapped)return mapped;
  }
  return [...relocateTextChunks([text],mappings,true)].join('');
}

export function relocate(value: Json, mappings: [string, string][]): Json {
  if (typeof value === 'string') return relocateText(value, mappings);
  if (Array.isArray(value)) return value.map(item => relocate(item, mappings));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (key === 'arguments' && typeof item === 'string') {
        try {
          const parsed = JSON.parse(item) as Json;
          const mapped = relocate(parsed, mappings);
          if (JSON.stringify(parsed) !== JSON.stringify(mapped)) return [key, JSON.stringify(mapped)];
        } catch { /* Preserve malformed historical arguments and map visible paths. */ }
      }
      return [key, relocate(item, mappings)];
    }));
  }
  return value;
}

export function scrubText(text: string): { text: string; count: number } {
  const start=/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi;
  const ending=/-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/gi;
  let count=0,cursor=0,clean='';
  for(let match=start.exec(text);match;match=start.exec(text)){
    let end=match.index+match[0].length;
    if(match[0].startsWith('-----')){
      if(quotedPemMarker(text,match.index,match[0].length))continue;
      ending.lastIndex=end;
      const last=ending.exec(text);
      if(!last)throw new Error('Unterminated private key cannot be safely captured');
      end=last.index+last[0].length;
    }
    clean+=text.slice(cursor,match.index)+'[REDACTED]';count++;
    cursor=end;start.lastIndex=end;
  }
  return {text:clean+text.slice(cursor),count};
}

// Codex opaque reasoning items carry a Fernet token. A literal key-like
// substring can occur inside that opaque ciphertext encoding.
// Restrict this exception to the validated Codex session plane.
function codexReasoningCiphertext(value:Json):boolean {
  if(typeof value!=='string' || !/^gAAAA[A-Za-z0-9_-]+={0,2}$/.test(value))return false;
  const bytes=Buffer.from(value,'base64url');
  return bytes.length>=73 && bytes[0]===128 && (bytes.length-57)%16===0 &&
    bytes.toString('base64url')===value.replace(/=+$/,'');
}

function jsonRecord(value:Json|undefined):value is RecordValue {
  return !!value && typeof value==='object' && !Array.isArray(value);
}

export function scrubCodexRecord(value:Json):{value:Json;count:number} {
  const reasoning=new Set<RecordValue>();
  function admit(item:Json|undefined){
    if(jsonRecord(item) && item.type==='reasoning' && codexReasoningCiphertext(item.encrypted_content))
      reasoning.add(item);
  }
  if(jsonRecord(value)){
    if(value.type==='response_item')admit(value.payload);
    if(value.type==='compacted' && jsonRecord(value.payload) && Array.isArray(value.payload.replacement_history))
      for(const item of value.payload.replacement_history)admit(item);
    if(value.role==='assistant' && Array.isArray(value.content))
      for(const part of value.content)if(jsonRecord(part) && part.type==='thinking')admit(part.codexReasoning);
  }
  return scrubJson(value,reasoning);
}

export function scrubJson(value: Json, reasoning?:ReadonlySet<RecordValue>): { value: Json; count: number } {
  if (typeof value === 'string') {
    const result = scrubText(value);
    return { value: result.text, count: result.count };
  }
  if (value === null || typeof value !== 'object') return { value, count: 0 };
  let count = 0;
  const entries = Object.entries(value).map(([key, item]) => {
    if(key==='encrypted_content' && !Array.isArray(value) && reasoning?.has(value))
      return [key,item];
    if (/^(api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|secret)$/i.test(key)
      && typeof item === 'string' && item.length > 0) {
      count++;
      return [key, '[REDACTED]'];
    }
    const result = scrubJson(item,reasoning);
    count += result.count;
    return [key, result.value];
  });
  return { value: Array.isArray(value) ? entries.map(([, item]) => item) as Json[] : Object.fromEntries(entries), count };
}

// Match personal paths in prose, file URIs and serialized shell arguments.
// Keep ordinary URLs and the portable project binding usable on restore.
export function maskPersonalPaths(text:string){
  // Treat unrecognized absolute roots as personal too (custom mount points,
  // network homes, secondary drives). Do not consume URL paths or relative files.
  return text.replace(/(^|file:\/\/|[\s"'(=:\[<,~\x60])(?:[a-z]:[\\/]+|\\{2,}|\/(?!\/|(?:agent-go\/(?:workspace|resources)|usr|bin|sbin|etc|dev|proc|sys|lib(?:64)?)(?:\/|$|\s|["']))|(?:\$HOME|\$\{HOME\})\/)[^\s"'<>),;\]}\x60]+/gim,
    (_,prefix:string)=>(prefix==='~'?'':prefix)+'[masked]');
}
