import { closeSync, openSync, writeFileSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { boundedJson, fileBuffers, MAX_SESSION_RECORD_BYTES, writeAll } from '../session-io.ts';
import type { Json, RecordValue } from '../types.ts';
/** Parse one JSON value at a time, retaining at most the current message. */
class JsonReader {
  private readonly decoder = new StringDecoder('utf8');
  private readonly input: Iterator<Buffer>;
  private text = '';
  private index = 0;
  private ended = false;
  constructor(path: string) {
    this.input = fileBuffers(path);
  }
  peek(): string {
    while (this.index === this.text.length && !this.ended) {
      const next = this.input.next();
      this.text = next.done ? this.decoder.end() : this.decoder.write(next.value);
      this.index = 0;
      this.ended = Boolean(next.done);
    }
    return this.text[this.index] ?? '';
  }
  take(): string {
    const value = this.peek();
    if (value) this.index++;
    return value;
  }
  whitespace(): void {
    while (this.peek() && /\s/.test(this.peek())) this.take();
  }
  expect(value: string): void {
    this.whitespace();
    if (this.take() !== value) throw new Error(`Invalid context JSON, expected ${value}`);
  }
  value(): Json {
    this.whitespace();
    const parts: string[] = [];
    let part = '';
    let bytes = 0;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    let started = false;
    const flush = (): void => {
      bytes += Buffer.byteLength(part);
      if (bytes > MAX_SESSION_RECORD_BYTES) throw new Error('Context value exceeds 64 MiB streaming record bound');
      parts.push(part);
      part = '';
    };
    while (this.peek()) {
      const character = this.peek();
      if (started && !quoted && depth === 0 && /[\s,\]}:]/.test(character)) break;
      this.take();
      part += character;
      started = true;
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === '[' || character === '{') depth++;
      else if (character === ']' || character === '}') depth--;
      if (part.length >= 64 * 1024) flush();
    }
    flush();
    return JSON.parse(parts.join('')) as Json;
  }
  close(): void {
    this.input.return?.();
  }
}
/** Split an explicit JSON context envelope into small header and NDJSON history. */
export function spoolContextFile(source: string, headerPath: string, messagesPath: string): void {
  const reader = new JsonReader(source);
  const output = openSync(messagesPath, 'wx', 0o600);
  const head: RecordValue = Object.create(null);
  let messages = false;
  try {
    reader.expect('{');
    reader.whitespace();
    while (reader.peek() !== '}') {
      const key = reader.value();
      if (typeof key !== 'string') throw new Error('Context key must be a string');
      reader.expect(':');
      if (key === 'messages') {
        if (messages) throw new Error('Context has duplicate messages arrays');
        messages = true;
        reader.expect('[');
        reader.whitespace();
        while (reader.peek() !== ']') {
          writeAll(output, JSON.stringify(reader.value()) + '\n');
          reader.whitespace();
          if (reader.peek() === ']') break;
          reader.expect(',');
          reader.whitespace();
          if (reader.peek() === ']') throw new Error('Invalid context JSON trailing comma');
        }
        reader.expect(']');
      } else {
        head[key] = reader.value();
        boundedJson(head, 'View header');
      }
      reader.whitespace();
      if (reader.peek() === '}') break;
      reader.expect(',');
      reader.whitespace();
      if (reader.peek() === '}') throw new Error('Invalid context JSON trailing comma');
    }
    reader.expect('}');
    reader.whitespace();
    if (reader.peek()) throw new Error('Context JSON has trailing content');
    if (!messages) throw new Error('Capture view must contain a messages array');
    writeFileSync(headerPath, boundedJson(head, 'View header'), { flag: 'wx', mode: 0o600 });
  } finally {
    closeSync(output);
    reader.close();
  }
}
