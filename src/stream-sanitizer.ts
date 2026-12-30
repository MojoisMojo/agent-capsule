import {win32} from 'node:path';
import {pathSyntax} from './migration/paths.ts';
import {quotedPemMarker} from './pem-markers.ts';

interface Unit { decoded: string; raw: string }
export interface RedactionCounter { count: number }
const OVERLAP = 512;
const BATCH_UNITS = 32 * 1024;
const credentialKey = /^(api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|secret)$/i;
const tokenCharacter = /^[A-Za-z0-9_-]$/;
const bearerCharacter = /^[A-Za-z0-9._~+/=-]$/;
const secretStart = /\bsk-[A-Za-z0-9_-]{20,}|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/gi;
const privateEnd = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/i;

/** JSON strings are decoded only for matching. Unchanged units retain original bytes. */
function* units(source: Iterable<string>, json: boolean, report: RedactionCounter, redactFields: boolean): Generator<Unit> {
  let inString = false;
  let escape = '';
  let key = '';
  let keyOverflow = false;
  let possibleKey: string | undefined;
  let sensitiveValue = false;
  let redactValue = false;
  let valueStarted = false;
  for (const block of source) for (const character of block) {
    if (!json) { yield {decoded: character, raw: character}; continue; }
    if (!inString) {
      if (character === '"') {
        inString = true; escape = ''; key = ''; keyOverflow = false;
        redactValue = sensitiveValue && redactFields; sensitiveValue = false; valueStarted = false;
        yield {decoded: character, raw: character};
      } else {
        if (character === ':' && possibleKey !== undefined) {
          sensitiveValue = credentialKey.test(possibleKey);
          possibleKey = undefined;
        } else if (!/\s/.test(character)) {
          sensitiveValue = false; possibleKey = undefined;
        }
        yield {decoded: character, raw: character};
      }
      continue;
    }
    if (!escape && character === '"') {
      inString = false;
      if (!keyOverflow) try { possibleKey = JSON.parse(`"${key}"`); } catch { possibleKey = undefined; }
      else possibleKey = undefined;
      yield {decoded: character, raw: character};
      continue;
    }
    if (!keyOverflow) {
      key += character;
      if (key.length > 256) { key = ''; keyOverflow = true; }
    }
    if (redactValue && !valueStarted) {
      report.count++;
      valueStarted = true;
      yield {decoded: '[REDACTED]', raw: '[REDACTED]'};
    }
    if (!escape && character === '\\') { escape = '\\'; continue; }
    if (escape) {
      escape += character;
      if (escape === '\\u' || (escape.startsWith('\\u') && escape.length < 6)) continue;
      if (!redactValue) {
        let decoded: string;
        try { decoded = JSON.parse(`"${escape}"`); } catch { decoded = escape; }
        yield {decoded, raw: escape};
      }
      escape = '';
    } else if (!redactValue) yield {decoded: character, raw: character};
  }
  if (escape && !redactValue) yield {decoded: escape, raw: escape};
}

/**
 * A bounded overlap protects incomplete prefixes. After a secret is confirmed,
 * its body is discarded incrementally, including arbitrarily long token runs.
 */
export function* sanitizeText(source: Iterable<string>, report: RedactionCounter, json = false, redactFields = true): Generator<string> {
  let pending: Unit[] = [];
  let mode: 'normal' | 'api' | 'bearer' | 'private' = 'normal';
  let previous = '';
  let previousBoundary=false;
  function remember(selected:Unit[]){
    if(!selected.length)return;
    previous=(previous+selected.map(unit=>unit.decoded).join('')).slice(-128);
    previousBoundary=json&&selected.at(-1)!.raw==='"';
  }
  function* drain(final: boolean): Generator<string> {
    // A confirmed key can end exactly at a batch boundary, leaving no units.
    if (final && mode === 'private' && !pending.length) throw new Error('Unterminated private key cannot be safely captured');
    while (pending.length) {
      const text = pending.map(unit => unit.decoded).join('');
      const boundary = (offset: number) => {
        let size = 0;
        let index = 0;
        while (index < pending.length && size < offset) size += pending[index++].decoded.length;
        return index;
      };
      if (mode === 'private') {
        const ending = privateEnd.exec(text);
        const closingQuote = json ? pending.findIndex(unit => unit.raw === '"') : -1;
        if (closingQuote >= 0 && (!ending || closingQuote < boundary(ending.index + ending[0].length))) {
          throw new Error('Unterminated private key cannot be safely captured within a JSON string');
        }
        if (ending) { pending.splice(0, boundary(ending.index + ending[0].length)); mode = 'normal'; previous = '-';previousBoundary=false; continue; }
        if (final) throw new Error('Unterminated private key cannot be safely captured');
        pending = pending.slice(-OVERLAP);
        return;
      }
      if (mode === 'api' || mode === 'bearer') {
        const allowed = mode === 'api' ? tokenCharacter : bearerCharacter;
        let consumed = 0;
        while (consumed < pending.length && allowed.test(pending[consumed].decoded)) consumed++;
        if (consumed === pending.length) { pending = []; return; }
        pending.splice(0, consumed); mode = 'normal'; previous = 'x';previousBoundary=false;
        continue;
      }
      // Prefixing the last emitted character preserves word-boundary semantics.
      const prefix = previous;
      const candidate=prefix+text;
      secretStart.lastIndex = prefix.length;
      let match = secretStart.exec(candidate);
      while(match&&match[0].startsWith('-----')){
        const start=boundary(match.index-prefix.length);
        // Wait for the entire reference and its following line before
        // classifying a marker near the end of this batch.
        if(!final && text.length-(match.index-prefix.length)<2*OVERLAP){
          const selected=pending.splice(0,start);remember(selected);
          if(selected.length)yield selected.map(unit=>unit.raw).join('');
          return;
        }
        const opensAtBoundary=json&&(start>0?pending[start-1].raw==='"':previousBoundary);
        const literal=opensAtBoundary?undefined:quotedPemMarker(candidate,match.index,match[0].length,final);
        const closing=literal&&literal!=='pending'?boundary(literal.closing-prefix.length+1)-1:-1;
        if(!literal||literal==='pending'||json&&pending[closing]?.raw==='"')break;
        match=secretStart.exec(candidate);
      }
      if (match && match.index >= prefix.length) {
        const start = boundary(match.index - prefix.length);
        const end = boundary(match.index - prefix.length + match[0].length);
        if (start) yield pending.slice(0, start).map(unit => unit.raw).join('');
        yield '[REDACTED]'; report.count++;
        const lower = match[0].toLowerCase();
        const kind = lower.startsWith('sk-') ? 'api' : lower.startsWith('bearer') ? 'bearer' : 'private';
        const reachesEnd = end === pending.length;
        pending.splice(0, end);
        previous = 'x';
        previousBoundary=false;
        if (kind === 'private' || reachesEnd) mode = kind;
        continue;
      }
      const whitespacePrefix = /\bBearer\s*$/i.exec(text);
      const pemPrefix = /-----BEGIN [A-Z0-9 ]*$/i.exec(text);
      if ((whitespacePrefix?.[0].length ?? 0) > OVERLAP || (pemPrefix?.[0].length ?? 0) > OVERLAP) {
        throw new Error('Credential prefix exceeds streaming lookahead budget');
      }
      let count = final ? pending.length : Math.max(0, pending.length - OVERLAP);
      if (count && count < pending.length && /[\uD800-\uDBFF]$/.test(pending[count - 1].raw)
        && /^[\uDC00-\uDFFF]/.test(pending[count].raw)) count--;
      if (!count) return;
      const selected = pending.splice(0, count);
      remember(selected);
      yield selected.map(unit => unit.raw).join('');
    }
  }
  for (const unit of units(source, json, report, redactFields)) {
    pending.push(unit);
    if (pending.length >= BATCH_UNITS) yield* drain(false);
  }
  yield* drain(true);
}

/** Rewrite root paths with bounded lookahead and the same non-cascading mapping. */
export function* relocateTextChunks(source: Iterable<string>, mappings: [string, string][], native=false): Generator<string> {
  const ordered = [...mappings].filter(([from]) => from.length).sort((a, b) => b[0].length - a[0].length);
  if (!ordered.length) { yield* source; return; }
  const alternatives=ordered.map(([from])=>{
    const escape=(value:string)=>value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return pathSyntax(from)===win32 ? from.split(/[/\\]/).map(escape).join('[/\\\\]') : escape(from);
  });
  const expression=new RegExp(alternatives.join('|'),ordered.some(([from])=>pathSyntax(from)===win32)?'gi':'g');
  // File text uses forward slashes when crossing into Windows (including
  // JSON and Git config). Decoded session fields use native separators.
  let separator:string|undefined;
  function copy(text:string){
    if(!separator)return text;
    const boundary=text.search(/[\s"'\x60)\]},:;<>]/);
    if(boundary<0)return text.replaceAll(/[/\\]/g,separator);
    const part=text.slice(0,boundary).replaceAll(/[/\\]/g,separator);
    separator=undefined;
    return part+text.slice(boundary);
  }
  const overlap = Math.max(...ordered.map(([from]) => from.length)) + 2;
  let pending = '';
  function consume(final: boolean): string {
    let cutoff = final ? pending.length : Math.max(0, pending.length - overlap);
    if (cutoff && /[\uD800-\uDBFF]/.test(pending[cutoff - 1])) cutoff--;
    let cursor = 0;
    let output = '';
    expression.lastIndex = 0;
    for (let match = expression.exec(pending); match && match.index < cutoff; match = expression.exec(pending)) {
      const next = pending[match.index + match[0].length];
      output+=copy(pending.slice(cursor,match.index));
      const mapping=ordered.find(([from])=>from===match![0] || pathSyntax(from)===win32 &&
        from.replaceAll('\\','/').toLowerCase()===match![0].replaceAll('\\','/').toLowerCase());
      if(!mapping || next && !/[/\\\s"'\x60)\]},:;<]/.test(next))output+=copy(match[0]);
      else{
        const [from,to]=mapping;
        const cross=pathSyntax(from)!==pathSyntax(to);
        const sep=native?pathSyntax(to).sep:'/';
        output+=cross?to.replaceAll('\\',sep):to;
        separator=cross && (next==='/'||next==='\\')?sep:undefined;
      }
      cursor = match.index + match[0].length;
    }
    const consumed = Math.max(cursor, cutoff);
    output += copy(pending.slice(cursor, consumed));
    pending = pending.slice(consumed);
    return output;
  }
  for (const block of source) { pending += block; const output = consume(false); if (output) yield output; }
  const output = consume(true); if (output) yield output;
}
