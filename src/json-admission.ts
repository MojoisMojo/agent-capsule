import {validateClaudeRow} from './claude-checkpoint.ts';
import {validateCodexRow} from './codex-rollout.ts';
import {jsonLines} from './session-io.ts';
import type {Harness} from './types.ts';

// Distribution admits historical v1 scalar payloads that predate the 64 MiB capture limit.
// Only a prefix of three native fields is needed. All other string/number bodies are discarded.
const STRING_TEXT = /[^"\\\u0000-\u001f]+/y;
const DIGITS = /[0-9]+/y;
const INLINE_SPACE = /[ \t\r]+/y;
const JSON_SPACE = /[ \t\r\n]+/y;
const MAX_DEPTH = 512;
const escapes: Record<string,string> = {'"':'"', '\\':'\\', '/':'/', b:'\b', f:'\f', n:'\n', r:'\r', t:'\t'};

type NativeFields = {type?:string|number|null; id?:string|number|null; version?:string|number|null};

function invalid(): never { throw new Error('Invalid distribution JSON syntax'); }

class JsonCursor {
  private readonly input: Iterator<Uint8Array>;
  private readonly decoder = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true});
  private chunk = '';
  private offset = 0;
  private finished = false;
  private readonly spaces: RegExp;

  constructor(bytes: Iterable<Uint8Array>, lines: boolean) {
    this.input = bytes[Symbol.iterator]();
    this.spaces = lines ? INLINE_SPACE : JSON_SPACE;
  }

  close() { this.input.return?.(); }

  peek(): string {
    while (this.offset === this.chunk.length && !this.finished) {
      const next = this.input.next();
      this.finished = !!next.done;
      this.chunk = this.finished ? this.decoder.decode() : this.decoder.decode(next.value, {stream:true});
      this.offset = 0;
    }
    return this.chunk[this.offset] ?? '';
  }

  private take(): string {
    const value = this.peek();
    if (value) this.offset++;
    return value;
  }

  expect(char: string) { if (this.take() !== char) invalid(); }

  /** Scan whole runs inside the current decoder block, including long strings split across blocks. */
  private run(pattern: RegExp, emit?: (text:string)=>void): number {
    let size = 0;
    while (this.peek()) {
      pattern.lastIndex = this.offset;
      const match = pattern.exec(this.chunk);
      if (!match) break;
      this.offset += match[0].length;
      size += match[0].length;
      emit?.(match[0]);
    }
    return size;
  }

  space(all = false) { this.run(all ? JSON_SPACE : this.spaces); }

  private string(limit: number): string {
    this.expect('"');
    let preview = '';
    const keep = (part:string) => { if (preview.length < limit) preview += part.slice(0,limit-preview.length); };
    for (;;) {
      this.run(STRING_TEXT, limit && preview.length < limit ? keep : undefined);
      const char = this.take();
      if (char === '"') return preview;
      if (char !== '\\') invalid();
      const escape = this.take();
      if (escape === 'u') {
        let code = '';
        for (let i = 0; i < 4; i++) {
          const digit = this.take();
          if (!/^[0-9a-f]$/i.test(digit)) invalid();
          code += digit;
        }
        keep(String.fromCharCode(parseInt(code,16)));
      } else {
        if (!Object.hasOwn(escapes,escape)) invalid();
        keep(escapes[escape]);
      }
    }
  }

  private number(inspect: boolean): number|null {
    // Captured native versions are small numbers. Every digit is still syntax-checked.
    let prefix = '', length = 0;
    const keep = inspect ? (part:string) => {
      length += part.length;
      if (prefix.length < 64) prefix += part.slice(0,64-prefix.length);
    } : undefined;
    const consume = () => { const char = this.take(); keep?.(char); };
    if (this.peek() === '-') consume();
    if (this.peek() === '0') consume();
    else {
      if (!/^[1-9]$/.test(this.peek())) invalid();
      this.run(DIGITS, keep);
    }
    if (this.peek() === '.') {
      consume();
      if (!this.run(DIGITS, keep)) invalid();
    }
    if (this.peek() === 'e' || this.peek() === 'E') {
      consume();
      if (this.peek() === '+' || this.peek() === '-') consume();
      if (!this.run(DIGITS, keep)) invalid();
    }
    return inspect ? (length > 64 ? NaN : Number(prefix)) : null;
  }

  private value(depth: number, inspect: boolean): string|number|null {
    if (depth > MAX_DEPTH) throw new Error('Distribution JSON exceeds nesting limit');
    const char = this.peek();
    if (char === '"') return this.string(inspect ? 8 : 0);
    if (char === '-' || /^[0-9]$/.test(char)) return this.number(inspect);
    if (char === '{') this.object(depth);
    else if (char === '[') {
      this.expect('[');
      this.space();
      if (this.peek() !== ']') {
        for (;;) {
          this.value(depth+1,false);
          this.space();
          if (this.peek() !== ',') break;
          this.expect(',');
          this.space();
        }
      }
      this.expect(']');
    } else {
      const word = char === 't' ? 'true' : char === 'f' ? 'false' : char === 'n' ? 'null' : '';
      if (!word) invalid();
      for (const letter of word) this.expect(letter);
    }
    return null;
  }

  object(depth: number, fields?: NativeFields) {
    this.expect('{');
    this.space();
    if (this.peek() !== '}') {
      for (;;) {
        const key = this.string(fields ? 8 : 0);
        this.space();
        this.expect(':');
        this.space();
        if (fields && (key === 'id' || key === 'type' || key === 'version')) fields[key] = this.value(depth+1,true);
        else this.value(depth+1,false);
        this.space();
        if (this.peek() !== ',') break;
        this.expect(',');
        this.space();
      }
    }
    this.expect('}');
  }
}

export function validateViewStream(bytes: Iterable<Uint8Array>) {
  const cursor = new JsonCursor(bytes,false);
  try {
    cursor.space();
    cursor.object(0);
    cursor.space();
    if (cursor.peek()) invalid();
  } finally {cursor.close();}
}

export function validateNativeStream(bytes: Iterable<Uint8Array>, harness: Harness, continuation = false) {
  if (harness === 'claude') {
    let count=0;
    for (const row of jsonLines(bytes)) {validateClaudeRow(row);count++;}
    if (!count) throw new Error('Empty Claude native segment');
    return;
  }
  if (harness === 'codex') {
    let first=true;
    for(const row of jsonLines(bytes)){validateCodexRow(row,first && !continuation);first=false;}
    if(first)throw new Error('Missing Codex rollout header');
    return;
  }
  const cursor = new JsonCursor(bytes,true);
  try {
    let first = true;
    cursor.space(true);
    while (cursor.peek()) {
      const fields: NativeFields = {};
      cursor.object(0,fields);
      if (typeof fields.type !== 'string') throw new Error('Invalid native session record');
      if (first && !continuation && (fields.type !== 'session' || fields.version !== (harness === 'pi' ? 3 : 4)
        || typeof fields.id !== 'string' || !fields.id)) throw new Error('Invalid native session header');
      first = false;
      cursor.space();
      cursor.expect('\n');
      cursor.space(true);
    }
    if (first) throw new Error('Missing native session header');
  } finally {cursor.close();}
}
