/* dsh 39163dd30f703a79079e2d2446545cff3c453738
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
// dsh@39163dd/packages/session/session-format/src/error.ts
class SessionFormatError extends Error {
  name = "SessionFormatError";
}

class SessionFormatUnsupportedMigrationError extends SessionFormatError {
  name = "SessionFormatUnsupportedMigrationError";
}

// dsh@39163dd/packages/util/values/src/partial-json.ts
var SIMPLE_ESCAPES = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: `
`,
  r: "\r",
  t: "\t"
};
var CONTENT_ESCAPE = /[\\\u0000-\u001f]/u;
function isWhitespace(c) {
  return c === " " || c === `
` || c === "\r" || c === "\t";
}
function isHex(c) {
  return c >= "0" && c <= "9" || c >= "a" && c <= "f" || c >= "A" && c <= "F";
}

class PartialArguments {
  static EMPTY = PartialArguments.fromObject({});
  static fromText(text) {
    const view = new PartialArguments;
    view.append(text);
    view.sealed = true;
    return view;
  }
  static fromObject(value) {
    const view = new PartialArguments;
    view.object = typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
    view.sealed = true;
    return view;
  }
  chunks = [];
  object;
  sealed = false;
  #ends = [];
  #size = 0;
  #consumed = 0;
  #mode = "root";
  #escape = false;
  #keyStart = 0;
  #keyEscaped = false;
  #key = "";
  #current = null;
  #nestedEnds = [];
  #nestedInString = false;
  #invalidAt;
  #invalidValue = false;
  #entries = new Map;
  #order = [];
  #reads = new Map;
  get isSealed() {
    return this.sealed;
  }
  get invalid() {
    this.scan();
    return this.#mode === "invalid" || this.#invalidValue;
  }
  append(fragment) {
    if (this.sealed)
      throw new Error("PartialArguments: cannot append to a sealed view");
    if (fragment.length === 0)
      return;
    this.chunks.push(fragment);
    this.#size += fragment.length;
    this.#ends.push(this.#size);
  }
  settle(text) {
    if (this.object !== undefined || text.length !== this.#size)
      return PartialArguments.fromText(text);
    let offset = 0;
    for (const chunk of this.chunks) {
      if (!text.startsWith(chunk, offset))
        return PartialArguments.fromText(text);
      offset += chunk.length;
    }
    this.chunks = text.length === 0 ? [] : [text];
    this.#ends = text.length === 0 ? [] : [text.length];
    this.sealed = true;
    return this;
  }
  refresh() {
    if (this.#reads.size === 0)
      return false;
    this.scan();
    let changed = false;
    let completions = false;
    for (const read of this.#reads.values()) {
      if (read.completion) {
        completions = true;
        continue;
      }
      changed = this.refreshRead(read) || changed;
    }
    if (completions) {
      for (const read of this.#reads.values())
        if (read.completion)
          changed = this.refreshRead(read) || changed;
    }
    if (this.sealed)
      this.#reads.clear();
    return changed;
  }
  refreshRead(read) {
    const now = read.answer();
    if (Object.is(now, read.last))
      return false;
    read.last = now;
    return true;
  }
  closed() {
    return this.remember("closed", "", () => this.closedNow());
  }
  keys() {
    return this.remember("keys", "", () => this.keysNow(), (keys) => keys.length);
  }
  has(key) {
    return this.remember("has", key, () => this.hasNow(key));
  }
  complete(key) {
    return this.remember("complete", key, () => this.completeNow(key));
  }
  stringLength(key, options) {
    const step = Math.max(1, Math.floor(options?.step ?? 1));
    const offset = options?.offset ?? 0;
    return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key), (length) => length === undefined ? undefined : Math.ceil((length + offset) / step));
  }
  stringExceeds(key, maxLength) {
    const limit = Math.max(0, Math.floor(maxLength));
    return this.remember(`exceeds:${limit}`, key, () => (this.lengthNow(key, limit + 1) ?? 0) > limit);
  }
  text(key) {
    return this.remember("text", key, () => this.textNow(key));
  }
  textPrefix(key, maxLength) {
    const limit = Math.max(1, Math.floor(maxLength));
    return this.remember(`prefix:${limit}`, key, () => this.textPrefixNow(key, limit));
  }
  value(key) {
    return this.remember("value", key, () => this.valueNow(key));
  }
  remember(kind, key, read, comparison) {
    this.scan();
    const result = read();
    if (!this.sealed) {
      const id = `${kind}/${key}`;
      if (!this.#reads.has(id)) {
        this.#reads.set(id, {
          completion: kind === "complete",
          answer: comparison === undefined ? read : () => comparison(read()),
          last: comparison === undefined ? result : comparison(result)
        });
      }
    }
    return result;
  }
  closedNow() {
    return this.sealed || this.#mode === "closed" || this.#mode === "invalid";
  }
  keysNow() {
    return this.object === undefined ? this.#order : Object.keys(this.object);
  }
  hasNow(key) {
    return this.object === undefined ? this.#entries.has(key) : Object.hasOwn(this.object, key);
  }
  completeNow(key) {
    if (this.object !== undefined)
      return Object.hasOwn(this.object, key);
    const entry = this.#entries.get(key);
    return entry !== undefined && entry.end >= 0 && (entry.kind === "string" ? entry.invalidAt === undefined : !entry.invalid);
  }
  lengthNow(key, limit = Number.POSITIVE_INFINITY) {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined;
      return typeof field === "string" ? field.length : undefined;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string")
      return;
    if (entry.text !== undefined && entry.text.at === entry.end)
      return entry.text.length;
    const read = entry.length ??= { at: entry.start, length: 0, text: "" };
    this.readString(entry, read, limit, false);
    return read.length;
  }
  textNow(key) {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined;
      return typeof field === "string" ? field : undefined;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string")
      return;
    if (entry.text === undefined && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === undefined) {
      let text;
      try {
        text = JSON.parse(`"${this.slice(entry.start, entry.end)}"`);
      } catch (_error) {}
      if (text !== undefined)
        entry.text = { at: entry.end, length: text.length, text };
    }
    const read = entry.text ??= { at: entry.start, length: 0, text: "" };
    this.readString(entry, read, Number.POSITIVE_INFINITY, true);
    return read.text;
  }
  textPrefixNow(key, maxLength) {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined;
      return typeof field === "string" ? field.slice(0, maxLength) : undefined;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "string")
      return;
    const prefixes = entry.prefixes ??= new Map;
    let read = prefixes.get(maxLength);
    if (read === undefined) {
      read = { at: entry.start, length: 0, text: "" };
      prefixes.set(maxLength, read);
    }
    this.readString(entry, read, maxLength, true);
    return read.text;
  }
  valueNow(key) {
    if (this.object !== undefined) {
      if (!Object.hasOwn(this.object, key))
        return;
      const field = this.object[key];
      return typeof field === "string" ? undefined : field;
    }
    const entry = this.#entries.get(key);
    if (entry?.kind !== "value" || entry.end < 0 || entry.invalid)
      return;
    if (entry.parsed === undefined) {
      try {
        entry.parsed = JSON.parse(this.slice(entry.start, entry.end));
      } catch (_error) {
        entry.invalid = true;
        this.#invalidValue = true;
      }
    }
    return entry.parsed;
  }
  chunkAt(at) {
    let low = 0;
    let high = this.#ends.length;
    while (low < high) {
      const mid = low + high >>> 1;
      if (this.#ends[mid] <= at)
        low = mid + 1;
      else
        high = mid;
    }
    return low;
  }
  slice(start, end) {
    if (start >= end)
      return "";
    const first = this.chunkAt(start);
    const last = this.chunkAt(end - 1);
    const base = first === 0 ? 0 : this.#ends[first - 1];
    if (first === last)
      return this.chunks[first].slice(start - base, end - base);
    const parts = [this.chunks[first].slice(start - base)];
    for (let i = first + 1;i < last; i++)
      parts.push(this.chunks[i]);
    parts.push(this.chunks[last].slice(0, end - this.#ends[last - 1]));
    return parts.join("");
  }
  readString(entry, read, limit, materialize) {
    const end = Math.min(entry.end < 0 ? this.#consumed : entry.end, entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY);
    if (!entry.needsDecoding) {
      const length = Math.min(end - read.at, limit - read.length);
      if (length <= 0)
        return;
      if (materialize)
        read.text += this.slice(read.at, read.at + length);
      read.at += length;
      read.length += length;
      return;
    }
    let chunkIndex = this.chunkAt(read.at);
    while (read.at < end && read.length < limit) {
      const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1];
      const chunk = this.chunks[chunkIndex];
      const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base));
      const boundary = remaining.search(CONTENT_ESCAPE);
      const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length);
      if (length > 0) {
        if (materialize)
          read.text += remaining.slice(0, length);
        read.at += length;
        read.length += length;
        if (read.at === base + chunk.length)
          chunkIndex++;
        continue;
      }
      const type = remaining.length > 1 ? remaining[1] : read.at + 1 < end ? this.chunks[chunkIndex + 1][0] : undefined;
      let decoded;
      let width = 2;
      if (remaining[0] === "\\" && type === undefined && entry.end < 0)
        return;
      if (remaining[0] === "\\" && type === "u") {
        const hex = this.slice(read.at + 2, Math.min(end, read.at + 6));
        let valid = true;
        for (let i = 0;i < hex.length; i++)
          if (!isHex(hex[i]))
            valid = false;
        if (valid) {
          if (hex.length < 4 && entry.end < 0)
            return;
          if (hex.length === 4)
            decoded = String.fromCharCode(Number.parseInt(hex, 16));
        }
        width = 6;
      } else if (remaining[0] === "\\" && type !== undefined) {
        decoded = SIMPLE_ESCAPES[type];
      }
      if (decoded === undefined) {
        entry.invalidAt = read.at;
        this.#invalidValue = true;
        return;
      }
      if (materialize)
        read.text += decoded;
      read.length++;
      read.at += width;
      while (chunkIndex < this.chunks.length && read.at >= this.#ends[chunkIndex])
        chunkIndex++;
    }
  }
  scan() {
    if (this.object !== undefined || this.#consumed === this.#size)
      return;
    for (let i = this.chunkAt(this.#consumed);i < this.chunks.length && this.#invalidAt === undefined; i++) {
      const pending = this.chunks[i];
      const base = i === 0 ? 0 : this.#ends[i - 1];
      for (let index = this.#consumed - base;index < pending.length && this.#mode !== "invalid"; index++) {
        if (this.#mode === "string" || this.#mode === "nested" && this.#nestedInString) {
          const end = this.stringBoundary(pending, index);
          this.#consumed += end - index;
          index = end;
          if (index === pending.length)
            break;
        }
        this.step(pending[index], this.#consumed);
        this.#consumed++;
      }
    }
  }
  stringBoundary(fragment, start) {
    let at = start;
    while (true) {
      const quote = fragment.indexOf('"', at);
      const end = quote < 0 ? fragment.length : quote;
      if (this.#mode === "string") {
        const entry = this.#current;
        if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end)))
          entry.needsDecoding = true;
      }
      let slashStart = end;
      while (slashStart > at && fragment[slashStart - 1] === "\\")
        slashStart--;
      const escaped = (end - slashStart) % 2 === 1 !== (slashStart === at && this.#escape);
      this.#escape = quote < 0 && escaped;
      if (quote < 0 || !escaped)
        return end;
      at = quote + 1;
    }
  }
  step(c, at) {
    switch (this.#mode) {
      case "root":
        if (isWhitespace(c))
          return;
        if (c === "{") {
          this.#mode = "key-or-end";
          return;
        }
        this.fail();
        return;
      case "key-or-end":
        if (isWhitespace(c))
          return;
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key-only":
        if (isWhitespace(c))
          return;
        if (c === '"') {
          this.beginKey(at);
          return;
        }
        this.fail();
        return;
      case "key":
        this.stepKey(c, at);
        return;
      case "colon":
        if (isWhitespace(c))
          return;
        if (c === ":") {
          this.#mode = "value";
          return;
        }
        this.fail();
        return;
      case "value":
        this.beginValue(c, at);
        return;
      case "string": {
        const entry = this.#current;
        entry.end = at;
        this.#current = null;
        this.#mode = "comma-or-end";
        return;
      }
      case "scalar":
        this.stepScalar(c, at);
        return;
      case "nested":
        this.stepNested(c, at);
        return;
      case "comma-or-end":
        if (isWhitespace(c))
          return;
        if (c === ",") {
          this.#mode = "key-only";
          return;
        }
        if (c === "}") {
          this.#mode = "closed";
          return;
        }
        this.fail();
        return;
      case "closed":
        if (isWhitespace(c))
          return;
        this.fail();
        return;
      case "invalid":
        return;
      default:
        assertNever(this.#mode);
    }
  }
  fail() {
    this.#invalidAt = this.#consumed;
    this.#mode = "invalid";
    this.#current = null;
  }
  beginKey(at) {
    this.#mode = "key";
    this.#keyStart = at + 1;
    this.#keyEscaped = false;
    this.#escape = false;
  }
  stepKey(c, at) {
    if (c < " ") {
      this.fail();
      return;
    }
    if (this.#escape) {
      this.#escape = false;
      return;
    }
    if (c === "\\") {
      this.#escape = true;
      this.#keyEscaped = true;
      return;
    }
    if (c !== '"')
      return;
    const raw = this.slice(this.#keyStart, at);
    if (this.#keyEscaped) {
      try {
        this.#key = JSON.parse(`"${raw}"`);
      } catch (_error) {
        this.fail();
        return;
      }
    } else {
      this.#key = raw;
    }
    this.#mode = "colon";
  }
  open(entry) {
    if (!this.#entries.has(this.#key))
      this.#order.push(this.#key);
    this.#entries.set(this.#key, entry);
    this.#current = entry;
  }
  beginValue(c, at) {
    if (isWhitespace(c))
      return;
    if (c === '"') {
      this.open({
        kind: "string",
        start: at + 1,
        end: -1,
        needsDecoding: false,
        invalidAt: undefined,
        length: undefined,
        text: undefined,
        prefixes: undefined
      });
      this.#escape = false;
      this.#mode = "string";
      return;
    }
    if (c === "}" || c === "," || c === ":" || c === "]") {
      this.fail();
      return;
    }
    this.open({ kind: "value", start: at, end: -1, parsed: undefined, invalid: false });
    if (c === "{" || c === "[") {
      this.#mode = "nested";
      this.#nestedEnds = [c === "{" ? "}" : "]"];
      this.#nestedInString = false;
      this.#escape = false;
      return;
    }
    this.#mode = "scalar";
  }
  stepScalar(c, at) {
    if (c !== "," && c !== "}" && !isWhitespace(c))
      return;
    this.closeValue(at);
    this.#mode = c === "," ? "key-only" : c === "}" ? "closed" : "comma-or-end";
  }
  stepNested(c, at) {
    if (this.#nestedInString) {
      this.#nestedInString = false;
      return;
    }
    if (c === '"') {
      this.#nestedInString = true;
      return;
    }
    if (c === "{" || c === "[") {
      this.#nestedEnds.push(c === "{" ? "}" : "]");
      return;
    }
    if (c === "}" || c === "]") {
      if (this.#nestedEnds.pop() !== c) {
        this.fail();
        return;
      }
      if (this.#nestedEnds.length === 0) {
        this.closeValue(at + 1);
        this.#mode = "comma-or-end";
      }
    }
  }
  closeValue(end) {
    const entry = this.#current;
    entry.end = end;
    this.#current = null;
  }
}

// dsh@39163dd/packages/util/values/src/index.ts
function assertNever(value, context) {
  const rendered = JSON.stringify(value) ?? String(value);
  throw new Error(`unreachable variant${context ? ` in ${context}` : ""}: ${rendered}`);
}
function hasIntrinsicConstructor(prototype, name) {
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "constructor");
  const constructor = descriptor?.value;
  if (typeof constructor !== "function")
    return false;
  try {
    return constructor.name === name && constructor.prototype === prototype && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(name === "Array" ? Array : Object);
  } catch {
    return false;
  }
}
function isIntrinsicObjectPrototype(value) {
  return Object.getPrototypeOf(value) === null && hasIntrinsicConstructor(value, "Object");
}
function hasPlainArrayPrototype(value) {
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(prototype) || !hasIntrinsicConstructor(prototype, "Array"))
    return false;
  const objectPrototype = Object.getPrototypeOf(prototype);
  return typeof objectPrototype === "object" && objectPrototype !== null && isIntrinsicObjectPrototype(objectPrototype);
}
function hasPlainObjectPrototype(value) {
  const prototype = Object.getPrototypeOf(value);
  return prototype === null || typeof prototype === "object" && isIntrinsicObjectPrototype(prototype);
}
function enumerableStringKeys(value) {
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string" || !Object.prototype.propertyIsEnumerable.call(value, key)))
    return;
  return keys;
}
function walkJsonValue(value, detach) {
  const ancestors = new Set;
  let root;
  let parent;
  const assign = (item) => {
    if (parent === undefined) {
      if (detach)
        root = item;
    } else if (parent.kind === "array") {
      if (parent.target !== undefined)
        parent.target[parent.key] = item;
    } else if (parent.target !== undefined) {
      Object.defineProperty(parent.target, parent.key, {
        value: item,
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
  };
  const frames = [];
  let current = value;
  for (;; ) {
    if (current === null) {
      assign(null);
    } else if (typeof current === "boolean" || typeof current === "string") {
      assign(current);
    } else if (typeof current === "number") {
      if (!Number.isFinite(current) || Object.is(current, -0))
        return;
      assign(current);
    } else {
      if (typeof current !== "object")
        return;
      if (ancestors.has(current))
        return;
      if (Array.isArray(current)) {
        if (!hasPlainArrayPrototype(current))
          return;
        const length = current.length;
        if (Reflect.ownKeys(current).length !== length + 1)
          return;
        const target = detach ? [] : undefined;
        if (target !== undefined)
          assign(target);
        let indices;
        if (!Number.isInteger(length)) {
          indices = [];
          for (let index = length - 1;index >= 0; index--)
            indices.push(index);
        }
        frames.push({ kind: "array", source: current, length: indices?.length ?? length, index: 0, key: 0, indices, target });
      } else {
        if (!hasPlainObjectPrototype(current))
          return;
        const keys = enumerableStringKeys(current);
        if (keys === undefined)
          return;
        const target = detach ? {} : undefined;
        if (target !== undefined)
          assign(target);
        frames.push({ kind: "object", source: current, keys, index: 0, key: "", target });
      }
      ancestors.add(current);
    }
    for (;; ) {
      const frame = frames.at(-1);
      if (frame === undefined)
        return detach ? root : true;
      const length = frame.kind === "array" ? frame.length : frame.keys.length;
      if (frame.index >= length) {
        ancestors.delete(frame.source);
        frames.pop();
        continue;
      }
      const index = frame.index++;
      parent = frame;
      if (frame.kind === "array") {
        const key = frame.indices === undefined ? index : frame.indices[frame.indices.length - index - 1];
        if (key === undefined)
          return;
        if (!Object.prototype.hasOwnProperty.call(frame.source, key))
          return;
        frame.key = key;
        current = frame.source[key];
      } else {
        const key = frame.keys[index];
        if (key === undefined)
          return;
        frame.key = key;
        current = frame.source[key];
      }
      break;
    }
  }
}
function snapshotJsonValue(value) {
  return walkJsonValue(value, true);
}
function isJsonValue(value) {
  return walkJsonValue(value, false) === true;
}
function deepFreeze(value) {
  const seen = new WeakSet;
  const pending = [{ kind: "visit", node: value }];
  while (pending.length > 0) {
    const task = pending.pop();
    if (task === undefined)
      continue;
    if (task.kind === "property") {
      pending.push({ kind: "visit", node: task.source[task.key] });
      continue;
    }
    const node = task.node;
    if (node === null || typeof node !== "object")
      continue;
    if (node instanceof AbortSignal)
      continue;
    if (seen.has(node))
      continue;
    seen.add(node);
    Object.freeze(node);
    const keys = Object.keys(node);
    for (let index = keys.length - 1;index >= 0; index--) {
      const key = keys[index];
      if (key === undefined)
        continue;
      pending.push({ kind: "property", source: node, key });
    }
  }
  return value;
}

// dsh@39163dd/packages/session/session-format/src/json.ts
function isSessionFormatJsonObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function sessionFormatCount(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new SessionFormatError(`${label} must be a non-negative safe integer`);
  }
  return value;
}
function sessionFormatSafeInteger(value, label) {
  if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
    throw new SessionFormatError(`${label} must be a safe integer`);
  }
  return value;
}
function snapshotSessionFormatJson(value, label = "Session value") {
  const snapshot = snapshotJsonValue(value);
  if (snapshot === undefined) {
    throw new SessionFormatError(`${label} is not lossless JSON`);
  }
  return deepFreeze(snapshot);
}
// dsh@39163dd/packages/session/session-format-v1-to-v2/src/validation.ts
import { isAbsolute } from "node:path";

// dsh@39163dd/packages/session/session-format-v0-to-v1/src/dispositions.ts
function defineReleasedPayloadDisposition(required, optional = [], opaque = []) {
  return Object.freeze({
    required: Object.freeze([...required]),
    optional: Object.freeze([...optional]),
    opaque: Object.freeze([...opaque])
  });
}
var disposition = defineReleasedPayloadDisposition;
var RELEASED_V0_EVENT_DISPOSITIONS = Object.freeze({
  "agent-preset/selected": disposition(["agentPreset"]),
  "agent/inbox/spliced": disposition(["target", "start", "inserted"], ["removedCount", "outcome"]),
  "approval/asked": disposition(["id", "toolName"], ["callId", "reason"]),
  "approval/decided": disposition(["id", "outcome"]),
  "approval/policy": disposition(["policy"], ["source"]),
  "assistant/chunk": disposition(["turn", "step", "chunk"]),
  "assistant/message": disposition(["turn", "step", "message"], ["usage", "interrupted"]),
  "command/done": disposition(["commandId", "kind"], ["text", "sourceEventSeq"]),
  "command/run": disposition(["commandId", "name", "source"], ["args"]),
  "compaction/end": disposition(["compactionId", "turn"], ["sourceCommandId", "error"]),
  "compaction/prune": disposition(["shadowedRange", "shadowedSeqs", "shadowedTokenCount"]),
  "compaction/start": disposition(["compactionId", "turn"], ["sourceCommandId"]),
  "compaction/summary": disposition(["compactionId", "summary", "shadowedRange", "shadowedSeqs", "shadowedTokenCount", "provider", "model"], ["sourceCommandId", "maxTokens", "usage", "rawOutput", "llmStreamCall"]),
  "feedback/record": disposition(["text"]),
  "goal/change": disposition(["kind", "version", "operation"], ["goal", "roundsStarted", "createdAt", "updatedAt", "cleared", "clearedAt"]),
  "hook/invoked": disposition(["turn", "point", "dialect", "handlerId"], ["matcher"]),
  "hook/result": disposition(["turn", "point", "handlerId", "decision", "durationMs"], ["exitCode", "stderrSummary"]),
  "llm/retry": disposition(["retryId", "turn", "step", "provider", "mode", "policyKey", "retry", "delayMs", "failure"], ["maxRetries"]),
  "llm/retry-started": disposition(["retryId", "turn", "step", "retry"]),
  "model/selection": disposition(["provider", "model"], ["reasoningEffort"]),
  "permission/preset": disposition(["preset"]),
  "plan/mode": disposition(["active"]),
  "request/context": disposition(["provider", "model"], ["contextWindow"]),
  "request/header": disposition(["header", "reason"], ["startsSeries"]),
  "sandbox/mode": disposition(["mode"], ["source"]),
  "schedule/change": disposition(["version", "operation"], ["schedule", "id", "acceptedAt"]),
  "session-log-deepseek/delivery-accepted": disposition(["sessionId", "throughSeq"]),
  "session/end-seed": disposition([]),
  "session/title": disposition(["title", "messageSeqs", "source"]),
  "session/title-llm-request": disposition(["titleProvider", "messageSeqs", "route", "system", "messages", "maxTokens"]),
  "step/end": disposition(["turn", "step"]),
  "step/start": disposition(["turn", "step"]),
  "subagent/descriptor": disposition(["version", "provider"], ["mode", "label", "agentProvider", "agentModel", "agentReasoningEffort", "persona", "toolFilter"]),
  "subagent/model-selection-policy": disposition(["allowedModels"]),
  "team/member": disposition(["version", "teamId", "member"]),
  "team/message/delivered": disposition(["version", "teamId", "messageId", "targetId"]),
  "team/message/queued": disposition(["version", "teamId", "message"]),
  "team/task": disposition(["version", "teamId", "task"]),
  "todo/write": disposition(["todos"]),
  "tool-workflow/agent-end": disposition(["runId", "seq", "outcome"]),
  "tool-workflow/agent-start": disposition(["runId", "seq", "label", "childId"], ["phase"]),
  "tool-workflow/run-end": disposition(["runId", "stopReason"]),
  "tool-workflow/run-start": disposition(["runId", "name"]),
  "tool/call": disposition(["turn", "step", "callId", "name", "arguments"]),
  "tool/code-dispatch": disposition(["rootCallId", "parentCallId", "subCallId", "name", "arguments", "isError", "content"], [], ["arguments"]),
  "tool/code-dispatch-start": disposition(["rootCallId", "parentCallId", "subCallId", "name", "arguments"], [], ["arguments"]),
  "tool/result": disposition(["turn", "step", "message"], ["error", "meta"], ["meta"]),
  "turn/end": disposition(["turn", "reason"]),
  "turn/start": disposition(["turn"]),
  "user/message": disposition(["role", "id", "content", "source"]),
  "web/deepseek-search-llm-request": disposition(["endpoint", "apiVersion", "body"])
});
var RELEASED_V0_EVENT_TYPES = Object.freeze(Object.keys(RELEASED_V0_EVENT_DISPOSITIONS).sort((left, right) => left.localeCompare(right, "en")));

// dsh@39163dd/packages/session/session-format-v0-to-v1/src/relationships.ts
var SURFACE_TYPES = new Set(["user/message", "assistant/message", "tool/result"]);
// dsh@39163dd/packages/session/session-format-v1-to-v2/src/dispositions.ts
var retained = Object.fromEntries(Object.entries(RELEASED_V0_EVENT_DISPOSITIONS).filter(([type]) => type !== "assistant/chunk" && type !== "assistant/message" && type !== "session-log-deepseek/delivery-accepted" && type !== "session/end-seed"));
var RELEASED_V2_EVENT_DISPOSITIONS = Object.freeze({
  ...retained,
  "assistant/attempt": defineReleasedPayloadDisposition(["turn", "step", "stream"]),
  "assistant/message": defineReleasedPayloadDisposition(["turn", "step", "message", "stream"], ["usage", "interrupted"]),
  "session-log-deepseek/delivery-accepted": defineReleasedPayloadDisposition(["sessionId", "throughSeq"], ["sessionFormatVersion"]),
  "session/end-seed": defineReleasedPayloadDisposition([], ["inherited"])
});
var RELEASED_V2_EVENT_TYPES = Object.freeze(Object.keys(RELEASED_V2_EVENT_DISPOSITIONS).sort((left, right) => left.localeCompare(right, "en")));

// dsh@39163dd/packages/session/session-format-v1-to-v2/src/validation.ts
var HEADER_REQUIRED = ["version", "id", "createdAt", "isSeeded", "delegationDepth"];
var HEADER_OPTIONAL = ["cwd", "parentSession", "origin", "agentPreset"];
var SURFACE_TYPES2 = new Set(["user/message", "assistant/message", "tool/result"]);
var RELEASED_V2_RELATIONSHIP_EXTENSIONS = {
  stepEvents: new Set(["assistant/attempt"]),
  preservedSourceTitleRequestText: true
};
function assertReleasedV2Header(header) {
  const record = releasedV2Record(header, "format v2 header");
  assertReleasedV2Keys(record, HEADER_REQUIRED, HEADER_OPTIONAL, "format v2 header");
  if (record["version"] !== 2)
    throw new SessionFormatError("expected format v2 header");
  if (typeof record["id"] !== "string")
    throw new SessionFormatError("format v2 header id must be a string");
  sessionFormatCount(record["createdAt"], "format v2 header createdAt");
  sessionFormatCount(record["delegationDepth"], "format v2 header delegationDepth");
  if (typeof record["isSeeded"] !== "boolean")
    throw new SessionFormatError("format v2 header isSeeded must be boolean");
  if (record["cwd"] !== undefined && (typeof record["cwd"] !== "string" || !isAbsolute(record["cwd"]))) {
    throw new SessionFormatError("format v2 header cwd must be absolute");
  }
  for (const key of ["parentSession", "agentPreset"]) {
    if (record[key] !== undefined && typeof record[key] !== "string") {
      throw new SessionFormatError(`format v2 header ${key} must be a string`);
    }
  }
  if (record["origin"] !== undefined && record["origin"] !== "subagent") {
    throw new SessionFormatError('format v2 header origin must be "subagent"');
  }
}
function releasedV2Record(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SessionFormatError(`${label} must be an object`);
  }
  return value;
}
function assertReleasedV2Keys(value, required, optional, label) {
  const allowed = new Set([...required, ...optional]);
  const missing = required.find((key) => !Object.hasOwn(value, key));
  if (missing !== undefined)
    throw new SessionFormatError(`${label} lacks required field ${missing}`);
  const unexpected = Object.keys(value).find((key) => !allowed.has(key));
  if (unexpected !== undefined)
    throw new SessionFormatError(`${label} has unexpected field ${unexpected}`);
}

// dsh@39163dd/packages/session/session-format-v1-to-v2/src/codec.ts
var HEADER_REQUIRED2 = ["type", "version", "id", "createdAt", "isSeeded", "delegationDepth"];
var HEADER_OPTIONAL2 = ["cwd", "parentSession", "origin", "agentPreset"];
var EVENT_REQUIRED = ["type", "seq", "time", "data"];
var EVENT_OPTIONAL = ["ignorable", "sourceEventSeqs", "surfaceOp"];
var EVENT_KEYS = new Set([...EVENT_REQUIRED, ...EVENT_OPTIONAL]);
var releasedV2SessionFormatCodec = Object.freeze({
  version: 2,
  decodeHeader(value) {
    return decodePhysicalHeader(value);
  },
  createDecoder(headerValue, recovery) {
    return createDecoder(headerValue, recovery);
  },
  encodeHeader(header, inheritedEventCount) {
    return encodeHeader(header, inheritedEventCount);
  },
  encodeEvent(event) {
    return encodeSourceEventRanges(event);
  }
});
function decodePhysicalHeader(value) {
  const snapshot = snapshotSessionFormatJson(value, "released v2 physical header");
  const record = jsonRecord(snapshot, "released v2 physical header");
  exactKeys(record, HEADER_REQUIRED2, HEADER_OPTIONAL2, "released v2 physical header");
  if (record["type"] !== "session" || record["version"] !== 2) {
    throw new SessionFormatError("expected released v2 physical Session header");
  }
  if (typeof record["id"] !== "string")
    throw new SessionFormatError("released v2 header id must be a string");
  const createdAt = sessionFormatCount(record["createdAt"], "released v2 header createdAt");
  const delegationDepth = sessionFormatCount(record["delegationDepth"], "released v2 header delegationDepth");
  if (typeof record["isSeeded"] !== "boolean")
    throw new SessionFormatError("released v2 header isSeeded must be boolean");
  for (const key of ["cwd", "parentSession", "agentPreset"]) {
    if (record[key] !== undefined && typeof record[key] !== "string") {
      throw new SessionFormatError(`released v2 header ${key} must be a string`);
    }
  }
  if (record["origin"] !== undefined && record["origin"] !== "subagent") {
    throw new SessionFormatError('released v2 header origin must be "subagent"');
  }
  const header = snapshotSessionFormatJson({
    version: 2,
    id: record["id"],
    createdAt,
    ...record["cwd"] === undefined ? {} : { cwd: record["cwd"] },
    ...record["parentSession"] === undefined ? {} : { parentSession: record["parentSession"] },
    isSeeded: record["isSeeded"],
    ...record["origin"] === undefined ? {} : { origin: record["origin"] },
    delegationDepth,
    ...record["agentPreset"] === undefined ? {} : { agentPreset: record["agentPreset"] }
  }, "released v2 logical header");
  assertReleasedV2Header(header);
  return header;
}
function createDecoder(headerValue, recovery) {
  const header = decodePhysicalHeader(headerValue);
  let rowIndex = 0;
  let eventCount = 0;
  let inheritedEventCount;
  let issue;
  return {
    header,
    decodeRow(value, context) {
      const currentRow = rowIndex;
      rowIndex += 1;
      let event;
      try {
        event = decodeEvent(value, currentRow);
      } catch (error) {
        const current = error instanceof SessionFormatError ? error : new SessionFormatError(`released v2 row ${currentRow} is malformed`, { cause: error });
        if (recovery === "strict")
          throw current;
        issue ??= current;
        return;
      }
      if (issue !== undefined) {
        if (event.type === "turn/end")
          throw issue;
        return;
      }
      if (event.seq !== eventCount) {
        const gap = new SessionFormatError(`released v2 row ${currentRow} has seq gap (expected ${eventCount}, got ${event.seq})`);
        if (recovery === "strict")
          throw gap;
        issue = gap;
        if (event.type === "turn/end")
          throw issue;
        return;
      }
      eventCount += 1;
      if (event.type === "session/end-seed") {
        const data = jsonRecord(event.data, `session/end-seed ${event.seq} data`);
        if (data["inherited"] === true)
          inheritedEventCount = event.seq;
      }
      context.emitEvent(event);
    },
    finish(_context) {
      if (header.isSeeded && inheritedEventCount === undefined) {
        throw new SessionFormatError("released v2 seeded Session lacks an inherited end-seed marker");
      }
      if (!header.isSeeded && inheritedEventCount !== undefined) {
        throw new SessionFormatError("released v2 unseeded Session contains an inherited end-seed marker");
      }
      return inheritedEventCount ?? 0;
    }
  };
}
function decodeEvent(value, rowIndex) {
  const record = jsonRecord(value, `released v2 row ${rowIndex}`);
  const missing = EVENT_REQUIRED.find((key) => !Object.hasOwn(record, key));
  if (missing !== undefined)
    throw new SessionFormatError(`released v2 row ${rowIndex} lacks required field ${missing}`);
  const unexpected = Object.keys(record).find((key) => !EVENT_KEYS.has(key));
  if (unexpected !== undefined) {
    throw new SessionFormatError(`released v2 row ${rowIndex} has unexpected field ${unexpected}`);
  }
  if (typeof record["type"] !== "string") {
    throw new SessionFormatError(`released v2 row ${rowIndex} type must be a string`);
  }
  sessionFormatSafeInteger(record["time"], `released v2 row ${rowIndex} time`);
  if (record["ignorable"] !== undefined && record["ignorable"] !== true) {
    throw new SessionFormatError(`released v2 row ${rowIndex} ignorable must be true when present`);
  }
  if (record["sourceEventSeqs"] === undefined)
    return record;
  const seq = sessionFormatCount(record["seq"], `released v2 row ${rowIndex} seq`);
  return {
    ...record,
    sourceEventSeqs: decodeSeqRanges(record["sourceEventSeqs"], seq)
  };
}
function encodeHeader(header, inheritedEventCount) {
  assertReleasedV2Header(header);
  const cut = sessionFormatCount(inheritedEventCount, "format v2 inherited event count");
  if (!header.isSeeded && cut !== 0) {
    throw new SessionFormatError("unseeded format v2 Session has inherited events");
  }
  return {
    type: "session",
    version: 2,
    id: header.id,
    createdAt: header.createdAt,
    ...header.cwd === undefined ? {} : { cwd: header.cwd },
    ...header.parentSession === undefined ? {} : { parentSession: header.parentSession },
    isSeeded: header.isSeeded,
    ...header.origin === undefined ? {} : { origin: header.origin },
    delegationDepth: header.delegationDepth,
    ...header.agentPreset === undefined ? {} : { agentPreset: header.agentPreset }
  };
}
function encodeSourceEventRanges(event) {
  if (event.sourceEventSeqs === undefined)
    return event;
  return {
    ...event,
    sourceEventSeqs: encodeSeqRanges(event.sourceEventSeqs)
  };
}
function decodeSeqRanges(value, maxEntries) {
  if (!Array.isArray(value))
    throw new SessionFormatError("sourceEventSeqs must be an array");
  const output = [];
  let hasRange = false;
  for (const entry of value) {
    if (!Array.isArray(entry)) {
      output.push(sessionFormatCount(entry, "sourceEventSeqs member"));
      continue;
    }
    if (entry.length !== 2)
      throw new SessionFormatError("sourceEventSeqs range must be a [start, end] pair");
    const start = sessionFormatCount(entry[0], "sourceEventSeqs range start");
    const end = sessionFormatCount(entry[1], "sourceEventSeqs range end");
    if (start > end || end >= maxEntries || end - start + 1 > maxEntries - output.length) {
      throw new SessionFormatError("sourceEventSeqs range exceeds its event seq");
    }
    for (let current = start;current <= end; current += 1)
      output.push(current);
    hasRange = true;
  }
  const seen = new Set;
  for (const source of output) {
    if (source >= maxEntries || seen.has(source)) {
      throw new SessionFormatError("sourceEventSeqs ranges must contain unique earlier seqs");
    }
    seen.add(source);
  }
  if (hasRange && output.some((source, index) => index > 0 && source <= output[index - 1])) {
    throw new SessionFormatError("sourceEventSeqs ranges must be strictly increasing");
  }
  return output;
}
function encodeSeqRanges(values) {
  if (values.some((value, index) => index > 0 && value <= values[index - 1]))
    return [...values];
  const output = [];
  for (let index = 0;index < values.length; ) {
    const start = values[index];
    let end = start;
    while (index + 1 < values.length && values[index + 1] === end + 1) {
      index += 1;
      end += 1;
    }
    output.push(end - start >= 2 ? [start, end] : start);
    if (end - start === 1)
      output.push(end);
    index += 1;
  }
  return output;
}
function jsonRecord(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SessionFormatError(`${label} must be an object`);
  }
  return value;
}
function exactKeys(record, required, optional, label) {
  const allowed = new Set([...required, ...optional]);
  const missing = required.find((key) => !Object.hasOwn(record, key));
  if (missing !== undefined)
    throw new SessionFormatError(`${label} lacks ${missing}`);
  const unexpected = Object.keys(record).find((key) => !allowed.has(key));
  if (unexpected !== undefined)
    throw new SessionFormatError(`${label} has unexpected field ${unexpected}`);
}
// dsh@39163dd/packages/session/session-format-v3-to-v4/src/sources.ts
function mapEventMessages(event, transform) {
  const data = event.data;
  if (!isSessionFormatJsonObject(data))
    return event;
  if (event.type === "user/message") {
    const message = transform(data);
    return message === data ? event : { ...event, data: message };
  }
  if (event.type === "developer/message" || event.type === "system/message" || event.type === "assistant/message" || event.type === "tool/result") {
    if (!isSessionFormatJsonObject(data["message"]))
      throw new SessionFormatError(event.type + " requires a message");
    const message = transform(data["message"]);
    return message === data["message"] ? event : { ...event, data: { ...data, message } };
  }
  const key = event.type === "agent/inbox/spliced" ? "inserted" : event.type === "session/title-llm-request" ? "messages" : undefined;
  if (key === undefined)
    return event;
  const messages = data[key];
  if (!Array.isArray(messages))
    throw new SessionFormatError(event.type + " requires message array");
  const mapped = messages.map((message) => {
    if (!isSessionFormatJsonObject(message))
      throw new SessionFormatError(event.type + " requires message objects");
    return transform(message);
  });
  return mapped.every((message, index) => message === messages[index]) ? event : { ...event, data: { ...data, [key]: mapped } };
}
var RENAMED_PRODUCERS = Object.freeze({
  compact: "compact-checkpoint",
  "tools-code-mode": "ptc-mode",
  "tools-ptc": "ptc-mode",
  "dsh-compaction-basic": "compact-basic",
  "@deepseek-ai/dsh-system-prompt": "runtime-context"
});
var RELEASED_SAME_NAME_PRODUCERS = new Set([
  "agent-instructions",
  "session-reference",
  "team-message",
  "goal",
  "skill-invocation",
  "skill-catalog",
  "coordinator",
  "subagent-report",
  "subagent-settled",
  "webhook",
  "agent-message",
  "model-selection",
  "plan-mode",
  "time-context",
  "tmux-context",
  "user-approval",
  "repeat-tool-reminder",
  "tool-cordis",
  "cordis-host-runner",
  "tool-goal",
  "tool-jobs",
  "hooks-codex",
  "hooks-claude-code",
  "schedule",
  "dsh-session-title-llm"
]);

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/message-sources.ts
function source(message) {
  const value = message["source"];
  if (!isSessionFormatJsonObject(value) || typeof value["kind"] !== "string" || value["kind"].length === 0 || value["kind"] === "plugin") {
    throw new SessionFormatError("format v4 message requires a producer-owned source kind");
  }
}
function assertV4MessageSources(event) {
  mapEventMessages(event, (message) => {
    source(message);
    return message;
  });
}
function assertV4SourceRowAdmission(row) {
  if (!isSessionFormatJsonObject(row) || !isSessionFormatJsonObject(row["data"]))
    return;
  const data = row["data"];
  const messages = row["type"] === "user/message" ? [data] : row["type"] === "system/message" || row["type"] === "assistant/message" || row["type"] === "tool/result" ? [data["message"]] : row["type"] === "agent/inbox/spliced" ? data["inserted"] : row["type"] === "session/title-llm-request" ? data["messages"] : [];
  if (!Array.isArray(messages))
    return;
  for (const message of messages) {
    if (!isSessionFormatJsonObject(message))
      continue;
    const value = message["source"];
    if (isSessionFormatJsonObject(value) && value["kind"] === "plugin")
      source(message);
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/retired-syntax.ts
function assertBlock(block, subject) {
  if (isSessionFormatJsonObject(block) && block["type"] === "tool-result") {
    throw new SessionFormatError(`${subject} must not contain a released tool-result wrapper`);
  }
}
function assertContent(content, subject) {
  if (Array.isArray(content))
    content.forEach((block) => {
      assertBlock(block, subject);
    });
}
function assertMessageContent(message, subject) {
  if (isSessionFormatJsonObject(message))
    assertContent(message["content"], subject);
}
function assertV4RetiredSyntax(row) {
  if (!isSessionFormatJsonObject(row))
    return;
  if ((row["type"] === "tool/code-dispatch-start" || row["type"] === "tool/code-dispatch") && row["ignorable"] !== true) {
    throw new SessionFormatUnsupportedMigrationError(`format v4 rejects retired event type ${row["type"]}`);
  }
  const data = row["data"];
  if (row["type"] === "request/header") {
    if (!isSessionFormatJsonObject(data) || !isSessionFormatJsonObject(data["header"])) {
      throw new SessionFormatError("format v4 request/header requires data and header objects");
    }
    if (Object.hasOwn(data["header"], "system")) {
      throw new SessionFormatError("format v4 request/header rejects retired header.system");
    }
    return;
  }
  if (!isSessionFormatJsonObject(data))
    return;
  const subject = `format v4 ${String(row["type"])} at seq ${String(row["seq"])} content`;
  switch (row["type"]) {
    case "user/message":
      assertContent(data["content"], subject);
      break;
    case "developer/message":
    case "assistant/message":
    case "team/message/queued":
      assertMessageContent(data["message"], subject);
      break;
    case "agent/inbox/spliced":
    case "session/title-llm-request": {
      const messages = data[row["type"] === "agent/inbox/spliced" ? "inserted" : "messages"];
      if (Array.isArray(messages))
        messages.forEach((message) => {
          assertMessageContent(message, subject);
        });
      break;
    }
    case "compaction/summary":
      assertContent(data["summary"], subject);
      assertContent(data["rawOutput"], subject);
      break;
    case "tool/ptc-dispatch":
      assertContent(data["content"], subject);
      break;
  }
  if ((row["type"] === "assistant/message" || row["type"] === "assistant/attempt") && Array.isArray(data["stream"])) {
    for (const entry of data["stream"]) {
      if (!isSessionFormatJsonObject(entry) || entry["type"] !== "chunk")
        continue;
      const chunk = entry["chunk"];
      if (!isSessionFormatJsonObject(chunk))
        continue;
      if (chunk["type"] === "block-end")
        assertBlock(chunk["block"], subject);
      if (chunk["type"] === "block-start" && chunk["blockType"] === "tool-result") {
        throw new SessionFormatError(`${subject} must not contain a released tool-result wrapper`);
      }
    }
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/system-message.ts
function record(value, subject) {
  if (!isSessionFormatJsonObject(value))
    throw new SessionFormatError(`format v4 ${subject} requires an object`);
  return value;
}
function string(value, subject, nonempty = false) {
  if (typeof value !== "string" || nonempty && value.length === 0)
    throw new SessionFormatError(`format v4 ${subject} requires a string${nonempty ? " with content" : ""}`);
}
function positive(value, subject) {
  if (sessionFormatCount(value, subject) === 0)
    throw new SessionFormatError(`format v4 ${subject} must be positive`);
}
function image(value) {
  const attachment = record(value, "system image attachment");
  string(attachment["attachmentId"], "system image attachmentId", true);
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(attachment["mediaType"]))
    throw new SessionFormatError("format v4 system image requires a supported mediaType");
  sessionFormatCount(attachment["bytes"], "system image bytes");
  positive(attachment["width"], "system image width");
  positive(attachment["height"], "system image height");
  if (attachment["name"] !== undefined)
    string(attachment["name"], "system image name");
  if (attachment["originalDimensions"] !== undefined) {
    const original = record(attachment["originalDimensions"], "system image originalDimensions");
    positive(original["width"], "system image original width");
    positive(original["height"], "system image original height");
  }
}
function assertV4SystemMessageFields(row) {
  if (!isSessionFormatJsonObject(row) || row["type"] !== "system/message")
    return;
  const data = record(row["data"], "system/message data");
  positive(data["turn"], "system/message turn");
  positive(data["step"], "system/message step");
  const message = record(data["message"], "system message");
  string(message["id"], "system message id", true);
  if (message["role"] !== "system")
    throw new SessionFormatError("format v4 system message requires system role");
  const content = message["content"];
  if (!Array.isArray(content))
    throw new SessionFormatError("format v4 system message requires content array");
  for (const value of content) {
    const block = record(value, "system content block");
    string(block["type"], "system content type", true);
    switch (block["type"]) {
      case "text":
      case "reasoning":
        string(block["text"], "system content text");
        break;
      case "tool-call":
        string(block["id"], "system tool-call id", true);
        string(block["name"], "system tool-call name", true);
        string(block["arguments"], "system tool-call arguments");
        break;
      case "image":
        image(block["attachment"]);
        break;
      case "tool-result":
        throw new SessionFormatError("format v4 system content rejects retired tool-result wrappers");
      default:
        break;
    }
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/developer.ts
function assertToolChange(block, developer) {
  if (!isSessionFormatJsonObject(block) || block["type"] !== "tool-addition" && block["type"] !== "tool-removal")
    return;
  if (!developer)
    throw new SessionFormatError(`format v4 ${block["type"]} requires developer role`);
  if (typeof block["toolName"] !== "string" || block["toolName"].length === 0) {
    throw new SessionFormatError(`format v4 ${block["type"]} requires a nonempty toolName`);
  }
  if (block["type"] === "tool-addition" && Object.hasOwn(block, "tool")) {
    throw new SessionFormatError("format v4 tool-addition must omit inline tool definitions");
  }
}
function assertContent2(value, developer = false) {
  if (Array.isArray(value))
    value.forEach((block) => {
      assertToolChange(block, developer);
    });
}
function assertDeveloperMessage(message) {
  assertContent2(message["content"], true);
  const source = message["source"];
  if (typeof message["id"] !== "string" || message["id"].length === 0 || !Array.isArray(message["content"]) || !isSessionFormatJsonObject(source) || typeof source["kind"] !== "string" || source["kind"].length === 0 || source["kind"] === "plugin") {
    throw new SessionFormatError("format v4 developer message requires id, role, content, and a producer-owned source");
  }
}
function assertOrdinaryMessage(value) {
  if (!isSessionFormatJsonObject(value))
    return;
  if (value["role"] === "developer") {
    throw new SessionFormatError("format v4 developer/message and developer role must occur together");
  }
  assertContent2(value["content"]);
}
function assertV4DeveloperData(event) {
  const data = event.data;
  if (!isSessionFormatJsonObject(data)) {
    if (event.type === "developer/message")
      throw new SessionFormatError("format v4 developer/message data must be an object");
    return;
  }
  if (event.type === "developer/message") {
    const message = data["message"];
    if (!isSessionFormatJsonObject(message) || message["role"] !== "developer") {
      throw new SessionFormatError("format v4 developer/message requires turn, step, and a developer message");
    }
    for (const field of ["turn", "step"]) {
      if (sessionFormatCount(data[field], `developer/message ${field}`) === 0) {
        throw new SessionFormatError(`developer/message ${field} must be positive`);
      }
    }
    assertDeveloperMessage(message);
    const content = message["content"];
    const hasAdditions = content.some((block) => isSessionFormatJsonObject(block) && block["type"] === "tool-addition");
    if (hasAdditions) {
      sessionFormatCount(data["headerSeq"], "developer/message headerSeq");
    } else if (Object.hasOwn(data, "headerSeq")) {
      throw new SessionFormatError("format v4 developer/message must omit headerSeq without tool additions");
    }
  } else {
    switch (event.type) {
      case "user/message":
        assertOrdinaryMessage(data);
        break;
      case "system/message":
      case "assistant/message":
      case "tool/result":
        assertOrdinaryMessage(data["message"]);
        break;
      case "agent/inbox/spliced":
      case "session/title-llm-request": {
        const messages = data[event.type === "agent/inbox/spliced" ? "inserted" : "messages"];
        if (Array.isArray(messages))
          messages.forEach(assertOrdinaryMessage);
        break;
      }
    }
  }
  if (event.type === "compaction/summary") {
    assertContent2(data["summary"]);
    assertContent2(data["rawOutput"]);
  }
  if ((event.type === "assistant/message" || event.type === "assistant/attempt") && Array.isArray(data["stream"])) {
    for (const entry of data["stream"]) {
      if (!isSessionFormatJsonObject(entry) || entry["type"] !== "chunk")
        continue;
      const chunk = entry["chunk"];
      if (!isSessionFormatJsonObject(chunk))
        continue;
      if (chunk["type"] === "block-end")
        assertToolChange(chunk["block"], false);
      if (chunk["type"] === "block-start" && (chunk["blockType"] === "tool-addition" || chunk["blockType"] === "tool-removal")) {
        throw new SessionFormatError("format v4 tool-change blocks require developer role");
      }
    }
  }
  if (event.type === "request/header" && isSessionFormatJsonObject(data["header"])) {
    const header = data["header"];
    const tools = header["tools"];
    if (Array.isArray(tools)) {
      for (const tool of tools) {
        if (!isSessionFormatJsonObject(tool) || !Object.hasOwn(tool, "deferLoading"))
          continue;
        if (tool["deferLoading"] !== true)
          throw new SessionFormatError("format v4 tool deferLoading must be true when present");
      }
    }
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/fork-result.ts
function assertV4ForkResult(row) {
  if (!isSessionFormatJsonObject(row) || row["type"] !== "tool/result")
    return;
  const data = row["data"];
  if (!isSessionFormatJsonObject(data))
    return;
  const error = data["error"];
  const message = data["message"];
  if (!isSessionFormatJsonObject(error) || error["code"] !== "TOOL_NOT_STARTED" || !isSessionFormatJsonObject(message) || typeof message["id"] !== "string" || !message["id"].startsWith("forked-tool-result-"))
    return;
  const source = message["source"];
  const callId = isSessionFormatJsonObject(source) ? source["callId"] : undefined;
  const prefix = `forked-tool-result-${String(callId)}-`;
  const suffix = message["id"].slice(prefix.length);
  const operation = row["surfaceOp"];
  const replacement = isSessionFormatJsonObject(operation) && operation["op"] === "replace";
  const sequence = Number(suffix);
  const content = message["content"];
  const text = Array.isArray(content) && content.length === 1 ? content[0] : undefined;
  const sourceEventSeqs = row["sourceEventSeqs"];
  if (typeof callId !== "string" || !message["id"].startsWith(prefix) || !/^(0|[1-9]\d*)$/.test(suffix) || !Number.isSafeInteger(sequence) || (replacement ? typeof row["seq"] !== "number" || sequence >= row["seq"] : sequence !== row["seq"]) || error["name"] !== "ToolNotStartedError" || !replacement && (sourceEventSeqs !== undefined || operation !== "append") || replacement && (!Array.isArray(sourceEventSeqs) || sourceEventSeqs.length !== 1 || sourceEventSeqs[0] !== sequence) || message["role"] !== "tool" || message["isError"] !== true || message["toolCallId"] !== callId || !isSessionFormatJsonObject(source) || source["kind"] !== "tool" || !isSessionFormatJsonObject(text) || text["type"] !== "text" || typeof text["text"] !== "string") {
    throw new SessionFormatError("invalid V4 not-started fork result");
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/tool-role.ts
var WRAPPER_FIELDS = new Set(["type", "toolCallId", "content", "isError"]);
var MESSAGE_FIELDS = new Set(["id", "role", "source", "content"]);
function assertV4ToolResultMessage(event) {
  if (event.type !== "tool/result")
    return;
  const subject = `format v4 ${event.type} at seq ${event.seq}`;
  const data = event.data;
  if (!isSessionFormatJsonObject(data))
    throw new SessionFormatError(`${subject} data must be an object`);
  const message = data["message"];
  if (!isSessionFormatJsonObject(message))
    throw new SessionFormatError(`${subject} message must be an object`);
  const id = message["id"];
  const role = message["role"];
  const toolCallId = message["toolCallId"];
  const source = message["source"];
  const isError = message["isError"];
  const content = message["content"];
  const sourceCallId = isSessionFormatJsonObject(source) ? source["callId"] : undefined;
  if (typeof id !== "string" || id.length === 0) {
    throw new SessionFormatError(`${subject} requires a first-class message with a string id`);
  }
  if (role !== "tool")
    throw new SessionFormatError(`${subject} requires a tool-role message`);
  if (typeof toolCallId !== "string" || toolCallId.length === 0 || sourceCallId !== toolCallId) {
    throw new SessionFormatError(`${subject} requires toolCallId matching its tool source`);
  }
  if (!isSessionFormatJsonObject(source) || source["kind"] !== "tool") {
    throw new SessionFormatError(`${subject} requires a tool source`);
  }
  if (!Array.isArray(content))
    throw new SessionFormatError(`${subject} requires array content`);
  if (content.some((block) => isSessionFormatJsonObject(block) && block["type"] === "tool-result")) {
    throw new SessionFormatError(`${subject} content must not contain a released tool-result wrapper`);
  }
  if (isError !== undefined && typeof isError !== "boolean") {
    throw new SessionFormatError(`${subject} isError must be boolean when present`);
  }
  if (data["error"] !== undefined && isError !== true) {
    throw new SessionFormatError(`${subject} carries error metadata for a non-error tool result`);
  }
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/validation.ts
import { isAbsolute as isAbsolute2 } from "node:path";

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/relationships.ts
import { isDeepStrictEqual } from "node:util";
var SURFACE_TYPES3 = new Set(["system/message", "user/message", "developer/message", "assistant/message", "tool/result"]);
var STEP_EVENT_TYPES = new Set(["system/message", "developer/message", "assistant/attempt"]);
var RELATIONSHIP_TYPES = new Set([
  ...SURFACE_TYPES3,
  ...STEP_EVENT_TYPES,
  "turn/start",
  "turn/end",
  "step/start",
  "step/end",
  "tool/call",
  "request/header",
  "request/context",
  "tool/ptc-dispatch-start",
  "tool/ptc-dispatch",
  "llm/retry",
  "llm/retry-started",
  "session/title",
  "session/title-llm-request",
  "command/run",
  "command/done",
  "compaction/start",
  "compaction/summary",
  "compaction/end",
  "compaction/prune",
  "session/end-seed"
]);
function record2(value, subject) {
  if (!isSessionFormatJsonObject(value))
    throw new SessionFormatError(`${subject} requires an object`);
  return value;
}
function text(value, subject) {
  if (typeof value !== "string" || value.length === 0)
    throw new SessionFormatError(`${subject} requires a nonempty string`);
  return value;
}
function array(value, subject) {
  if (!Array.isArray(value))
    throw new SessionFormatError(`${subject} requires an array`);
  return value;
}
function earlier(value, seq, subject) {
  const coordinate = sessionFormatCount(value, subject);
  if (coordinate >= seq)
    throw new SessionFormatError(`${subject} must name an earlier event`);
  return coordinate;
}

class Relationships {
  artifact;
  knownEventTypes;
  turn = null;
  step = null;
  nextTurn = 1;
  nextStep = 1;
  provider;
  surface = [];
  protectedHead;
  compaction;
  tools = new Map;
  dispatches = new Map;
  retries = [];
  startedRetries = new Set;
  commands = new Set;
  orphanCompactions = new Set;
  constructor(artifact, knownEventTypes) {
    this.artifact = artifact;
    this.knownEventTypes = knownEventTypes;
    let start;
    for (const event of artifact.events) {
      if (!knownEventTypes.has(event.type))
        continue;
      if (event.type === "compaction/start")
        start = event.seq;
      if (event.type === "compaction/end")
        start = undefined;
      if (event.type === "session/end-seed") {
        if (start !== undefined)
          this.orphanCompactions.add(start);
        start = undefined;
      }
    }
  }
  requireTurn(type) {
    if (this.turn === null)
      throw new SessionFormatError(`${type} is outside an open turn`);
  }
  requireStep(event, data) {
    if (this.turn === null || this.step === null || data["turn"] !== this.turn || data["step"] !== this.step) {
      throw new SessionFormatError(`${event.type} does not match an open turn and step`);
    }
  }
  closeTools(type) {
    if (this.tools.size !== 0)
      throw new SessionFormatError(`${type} leaves unresolved tool call ${String(this.tools.keys().next().value)}`);
    this.tools.clear();
  }
  developer(event, data) {
    if (data["headerSeq"] === undefined)
      return;
    const headerSeq = earlier(data["headerSeq"], event.seq, "developer/message headerSeq");
    const headerEvent = this.artifact.events[headerSeq];
    if (headerEvent?.type !== "request/header") {
      throw new SessionFormatError("developer/message headerSeq must reference an earlier request/header");
    }
    if (!this.knownEventTypes.has(headerEvent.type)) {
      throw new SessionFormatError("developer/message headerSeq must reference a known request/header");
    }
    const tools = record2(record2(headerEvent.data, "request/header data")["header"], "request header")["tools"];
    const content = array(record2(data["message"], "developer message")["content"], "developer content");
    for (const value of content) {
      if (!isSessionFormatJsonObject(value) || value["type"] !== "tool-addition")
        continue;
      const toolName = value["toolName"];
      const definitions = Array.isArray(tools) ? tools.filter((tool) => isSessionFormatJsonObject(tool) && tool["name"] === toolName) : [];
      if (definitions.length !== 1) {
        throw new SessionFormatError(`developer/message tool-addition "${toolName}" must name exactly one tool in headerSeq ${headerSeq}`);
      }
      const definition = definitions[0];
      if (typeof definition["description"] !== "string" || !isSessionFormatJsonObject(definition["parameters"])) {
        throw new SessionFormatError(`developer/message tool-addition "${toolName}" requires a complete tool definition in headerSeq ${headerSeq}`);
      }
    }
  }
  foldSurface(event) {
    if (!SURFACE_TYPES3.has(event.type))
      return;
    if (event.type === "system/message" && this.surface.length > 0 && this.protectedHead === undefined) {
      throw new SessionFormatError("system/message requires a protected first surface head");
    }
    if (event["surfaceOp"] === "append") {
      if (event.type === "system/message" && this.surface.length === 0)
        this.protectedHead = event.seq;
      this.surface.push(event.seq);
      return;
    }
    const operation = record2(event["surfaceOp"], `${event.type} surfaceOp`);
    const first = this.surface.indexOf(earlier(operation["startSeq"], event.seq, "replacement start"));
    const last = this.surface.indexOf(earlier(operation["endSeq"], event.seq, "replacement end"));
    if (first < 0 || last < first)
      throw new SessionFormatError(`${event.type} replacement range is not on the current surface`);
    const removed = this.surface.slice(first, last + 1);
    const sources = array(event["sourceEventSeqs"], "replacement sourceEventSeqs");
    if (removed.some((seq) => !sources.includes(seq)))
      throw new SessionFormatError("replacement sourceEventSeqs omit a shadowed surface node");
    if (this.protectedHead !== undefined && removed.includes(this.protectedHead)) {
      if (event.type !== "system/message" || removed.length !== 1)
        throw new SessionFormatError("surface replacement cannot shadow the protected system head");
      this.protectedHead = event.seq;
    }
    this.surface.splice(first, removed.length, event.seq);
  }
  tool(event, data) {
    if (event.type === "tool/result" && event["surfaceOp"] !== "append") {
      this.requireTurn(event.type);
      return;
    }
    this.requireStep(event, data);
    if (event.type === "assistant/message") {
      const message = record2(data["message"], "assistant message");
      for (const value of array(message["content"], "assistant content")) {
        const block = record2(value, "assistant content block");
        if (block["type"] !== "tool-call")
          continue;
        const id = text(block["id"], "tool call id");
        if (this.tools.has(id))
          throw new SessionFormatError(`assistant/message repeats advertised tool call ${id}`);
        this.tools.set(id, { name: block["name"], arguments: block["arguments"], started: false });
      }
      return;
    }
    const message = event.type === "tool/result" ? record2(data["message"], "tool result message") : undefined;
    const id = text(message === undefined ? data["callId"] : message["toolCallId"], "tool call id");
    const pending = this.tools.get(id);
    if (pending === undefined)
      throw new SessionFormatError(`${event.type} ${id} has no advertised tool lifecycle`);
    if (message === undefined) {
      if (pending.started || pending.name !== data["name"] || pending.arguments !== data["arguments"]) {
        throw new SessionFormatError(`tool/call ${id} does not match one advertised tool call`);
      }
      pending.started = true;
    } else {
      if (!pending.started && !notStartedRepair(event, data, message, id)) {
        throw new SessionFormatError(`tool/result ${id} is not the exact TOOL_NOT_STARTED repair`);
      }
      this.tools.delete(id);
    }
  }
  dispatch(event, data) {
    this.requireTurn(event.type);
    const id = text(data["subCallId"], "PTC subCallId");
    const root = text(data["rootCallId"], "PTC rootCallId");
    const parent = text(data["parentCallId"], "PTC parentCallId");
    const existing = this.dispatches.get(id);
    if (existing !== undefined && existing.data["rootCallId"] !== root)
      throw new SessionFormatError("PTC dispatch changes its rootCallId");
    if (parent !== root && this.dispatches.get(parent)?.data["rootCallId"] !== root)
      throw new SessionFormatError("PTC parentCallId does not belong to rootCallId");
    if (event.type === "tool/ptc-dispatch-start") {
      if (existing !== undefined)
        throw new SessionFormatError("PTC dispatch repeats subCallId");
      this.dispatches.set(id, { data, settled: false });
      return;
    }
    if (existing === undefined || existing.settled)
      throw new SessionFormatError("PTC dispatch has no unique start");
    if (["rootCallId", "parentCallId", "name", "arguments"].some((key) => !isDeepStrictEqual(existing.data[key], data[key]))) {
      throw new SessionFormatError("PTC dispatch does not match its start");
    }
    existing.settled = true;
  }
  retry(event, data) {
    const id = text(data["retryId"], "retryId");
    const attempt = sessionFormatCount(data["retry"], "retry");
    if (event.type === "llm/retry-started") {
      const scheduled = this.retries.find((item) => item["retryId"] === id && item["retry"] === attempt);
      if (scheduled === undefined)
        throw new SessionFormatError("llm/retry-started pairs no prior scheduled attempt");
      if (scheduled["turn"] !== data["turn"] || scheduled["step"] !== data["step"])
        throw new SessionFormatError("llm/retry-started changes scheduled coordinates");
      const key = JSON.stringify([id, attempt]);
      if (this.startedRetries.has(key))
        throw new SessionFormatError("llm/retry-started repeats one scheduled attempt");
      this.startedRetries.add(key);
      return;
    }
    if (this.turn === null || data["turn"] !== this.turn || data["step"] !== (this.step ?? this.nextStep - 1)) {
      throw new SessionFormatError("llm/retry does not match the current turn and step");
    }
    if (data["provider"] !== this.provider)
      throw new SessionFormatError("llm/retry provider does not match the open request/header");
    const prior = this.retries.findLast((item) => ["turn", "step", "provider", "policyKey"].every((key) => item[key] === data[key]));
    if (attempt !== (prior === undefined ? 1 : sessionFormatCount(prior["retry"], "prior retry") + 1))
      throw new SessionFormatError("llm/retry skips its policy attempt sequence");
    if (prior === undefined ? this.retries.some((item) => item["retryId"] === id) : prior["retryId"] !== id) {
      throw new SessionFormatError("llm/retry must keep one retryId per policy chain");
    }
    this.retries.push(data);
  }
  compact(event, data) {
    if (event.type === "compaction/prune" || event.type === "compaction/summary")
      this.span(event, data);
    if (event.type === "compaction/prune")
      return;
    if (event.type === "compaction/start") {
      if (this.compaction !== undefined)
        throw new SessionFormatError("compaction/start overlaps an open compaction");
      const owner = data["turn"] === null ? null : sessionFormatCount(data["turn"], "compaction turn");
      if (owner !== this.turn)
        throw new SessionFormatError("compaction/start does not match the open turn");
      this.compaction = { id: text(data["compactionId"], "compactionId"), command: data["sourceCommandId"], turn: owner, seq: event.seq, summarized: false };
      return;
    }
    const current = this.compactionOwner(data, event.type);
    if (current.turn !== this.turn)
      throw new SessionFormatError(`${event.type} does not match the open turn`);
    if (event.type === "compaction/summary") {
      if (current.summarized)
        throw new SessionFormatError("compaction/summary repeats");
      current.summarized = true;
    } else {
      if (data["turn"] !== current.turn)
        throw new SessionFormatError("compaction/end changes its owner turn");
      if (data["error"] === undefined && !current.summarized)
        throw new SessionFormatError("successful compaction/end requires one summary");
      this.compaction = undefined;
    }
  }
  compactionOwner(data, subject) {
    if (this.compaction === undefined || this.compaction.id !== data["compactionId"] || this.compaction.command !== data["sourceCommandId"]) {
      throw new SessionFormatError(`${subject} has no matching compaction/start`);
    }
    return this.compaction;
  }
  span(event, data) {
    const range = record2(data["shadowedRange"], "compaction shadowedRange");
    const start = this.surface.indexOf(earlier(range["start"], event.seq, "compaction range start"));
    const end = this.surface.indexOf(earlier(range["end"], event.seq, "compaction range end"));
    const seqs = array(data["shadowedSeqs"], "compaction shadowedSeqs");
    if (start < 0 || end < start || !isDeepStrictEqual(this.surface.slice(start, end + 1), seqs)) {
      throw new SessionFormatError(`${event.type} shadowedSeqs do not name an exact current surface span`);
    }
    if (this.protectedHead !== undefined && seqs.includes(this.protectedHead))
      throw new SessionFormatError("compaction cannot shadow the protected system head");
  }
  accept(event) {
    if (!this.knownEventTypes.has(event.type) || !RELATIONSHIP_TYPES.has(event.type))
      return;
    const data = record2(event.data, event.type);
    if (STEP_EVENT_TYPES.has(event.type))
      this.requireStep(event, data);
    if (event.type.startsWith("turn/") && this.compaction !== undefined && !this.orphanCompactions.has(this.compaction.seq)) {
      throw new SessionFormatError(`${event.type} crosses an open compaction`);
    }
    this.foldSurface(event);
    switch (event.type) {
      case "turn/start":
        if (this.turn !== null || data["turn"] !== this.nextTurn)
          throw new SessionFormatError("turn/start does not open the expected turn");
        this.turn = this.nextTurn;
        this.nextStep = 1;
        this.tools.clear();
        break;
      case "turn/end":
        if (this.turn === null || data["turn"] !== this.turn || this.step !== null)
          throw new SessionFormatError("turn/end does not match the open turn with no open step");
        this.closeTools(event.type);
        this.turn = null;
        this.nextTurn += 1;
        break;
      case "step/start":
        if (this.turn === null || data["turn"] !== this.turn || this.step !== null || data["step"] !== this.nextStep)
          throw new SessionFormatError("step/start does not match the open turn and next step");
        this.step = this.nextStep;
        break;
      case "step/end":
        this.requireStep(event, data);
        this.closeTools(event.type);
        this.step = null;
        this.nextStep += 1;
        break;
      case "assistant/message":
      case "tool/call":
      case "tool/result":
        this.tool(event, data);
        break;
      case "developer/message":
        this.developer(event, data);
        break;
      case "request/header":
        this.requireTurn(event.type);
        this.provider = record2(record2(data["header"], "request header")["config"], "request config")["provider"];
        break;
      case "request/context":
        this.requireTurn(event.type);
        break;
      case "tool/ptc-dispatch-start":
      case "tool/ptc-dispatch":
        this.dispatch(event, data);
        break;
      case "llm/retry":
      case "llm/retry-started":
        this.retry(event, data);
        break;
      case "session/title":
      case "session/title-llm-request":
        titleSources(this.artifact.events, event, data, this.knownEventTypes);
        break;
      case "command/run": {
        const id = text(data["commandId"], "commandId");
        if (this.commands.has(id))
          throw new SessionFormatError(`command/run repeats commandId ${id}`);
        this.commands.add(id);
        break;
      }
      case "command/done": {
        if (!this.commands.has(text(data["commandId"], "commandId")))
          throw new SessionFormatError("command/done has no prior command/run");
        if (data["sourceEventSeq"] !== undefined) {
          const source = this.artifact.events[earlier(data["sourceEventSeq"], event.seq, "command sourceEventSeq")];
          if (data["kind"] !== "success" || source?.type === "command/run" || source?.type === "command/done")
            throw new SessionFormatError("command/done has invalid sourceEventSeq");
        }
        break;
      }
      case "compaction/start":
      case "compaction/summary":
      case "compaction/end":
      case "compaction/prune":
        this.compact(event, data);
        break;
      case "user/message": {
        const source = record2(data["source"], "user message source");
        if (event["surfaceOp"] !== "append" && source["kind"] === "compact-checkpoint")
          this.compactionOwner(source, "compaction checkpoint");
        break;
      }
      case "session/end-seed":
        this.compaction = undefined;
        break;
    }
  }
}
function notStartedRepair(event, data, message, callId) {
  const error = record2(data["error"], "not-started error");
  if (error["name"] !== "ToolNotStartedError" || error["code"] !== "TOOL_NOT_STARTED" || message["isError"] !== true || event["sourceEventSeqs"] !== undefined)
    return false;
  const id = text(message["id"], "not-started message id");
  if (id.startsWith(`forked-tool-result-${callId}-`))
    return true;
  const prefix = `interrupted-tool-result-${callId}-`;
  const suffix = id.slice(prefix.length);
  const content = array(message["content"], "not-started content");
  const block = content[0];
  return id.startsWith(prefix) && /^(0|[1-9]\d*)$/.test(suffix) && Number.isSafeInteger(Number(suffix)) && content.length === 1 && isSessionFormatJsonObject(block) && block["type"] === "text" && block["text"] === "The tool call was interrupted before the Harness recorded it as started. Retry it if it is still needed.";
}
function titleSources(events, event, data, knownEventTypes) {
  const references = array(data["messageSeqs"], "title messageSeqs");
  if (event.type === "session/title" && references.length === 0 !== (record2(data["source"], "title source")["kind"] === "user")) {
    throw new SessionFormatError("session/title messageSeqs must be empty exactly for a user title");
  }
  const seen = new Set;
  for (const value of references) {
    const seq = earlier(value, event.seq, "title messageSeqs");
    const source = events[seq];
    if (seen.has(seq) || source?.type !== "user/message" || !knownEventTypes.has(source.type) || record2(record2(source.data, "title input")["source"], "title input source")["kind"] !== "user") {
      throw new SessionFormatError(`${event.type} messageSeqs must cite distinct earlier human user/message events`);
    }
    seen.add(seq);
  }
  if (event.type !== "session/title-llm-request")
    return;
  const messages = array(data["messages"], "title messages");
  const message = record2(messages[0], "title message");
  const content = array(message["content"], "title content");
  const block = content[0];
  if (references.length === 0 || messages.length !== 1 || message["role"] !== "user" || record2(message["source"], "title source")["kind"] !== "dsh-session-title-llm" || content.length !== 1 || !isSessionFormatJsonObject(block) || block["type"] !== "text") {
    throw new SessionFormatError("session/title-llm-request messages do not represent messageSeqs");
  }
}
function assertV4LifecycleRelationships(artifact, knownEventTypes) {
  const state = new Relationships(artifact, knownEventTypes);
  for (const event of artifact.events)
    state.accept(event);
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/facts.ts
function catalogFact(value, subject = "subagent/catalog") {
  if (!isSessionFormatJsonObject(value) || value["version"] !== 0 && value["version"] !== 1 && value["version"] !== 2 || typeof value["childId"] !== "string" || value["mode"] !== "continuable" && value["mode"] !== "one-shot" && value["mode"] !== "external" && value["mode"] !== "unknown" || value["version"] === 2 !== (value["mode"] === "external") || value["version"] === 0 && value["mode"] === "unknown" || value["mode"] === "continuable" && typeof value["label"] !== "string" || value["label"] !== undefined && typeof value["label"] !== "string") {
    throw new SessionFormatError(`${subject} requires a supported versioned catalog fact`);
  }
  sessionFormatCount(value["childCreatedAt"], "catalog child creation time");
  return value;
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/validation.ts
function assertReleasedV4Header(header) {
  if (!isSessionFormatJsonObject(header) || header["version"] !== 4)
    throw new SessionFormatError("expected format v4 header");
  const required = ["version", "id", "createdAt", "isSeeded", "delegationDepth"];
  const allowed = new Set([...required, "cwd", "parentSession", "origin", "agentPreset"]);
  const missing = required.find((key) => !Object.hasOwn(header, key));
  const unexpected = Object.keys(header).find((key) => !allowed.has(key));
  if (missing !== undefined)
    throw new SessionFormatError(`format v4 header lacks required field ${missing}`);
  if (unexpected !== undefined)
    throw new SessionFormatError(`format v4 header has unexpected field ${unexpected}`);
  if (typeof header.id !== "string")
    throw new SessionFormatError("format v4 header id must be a string");
  sessionFormatCount(header.createdAt, "format v4 header createdAt");
  sessionFormatCount(header.delegationDepth, "format v4 header delegationDepth");
  if (typeof header.isSeeded !== "boolean")
    throw new SessionFormatError("format v4 header isSeeded must be boolean");
  if (header.cwd !== undefined && (typeof header.cwd !== "string" || !isAbsolute2(header.cwd))) {
    throw new SessionFormatError("format v4 header cwd must be absolute");
  }
  for (const key of ["parentSession", "agentPreset"]) {
    if (header[key] !== undefined && typeof header[key] !== "string") {
      throw new SessionFormatError(`format v4 header ${key} must be a string`);
    }
  }
  if (header.origin !== undefined && header.origin !== "subagent") {
    throw new SessionFormatError('format v4 header origin must be "subagent"');
  }
}
function restoreReleasedV4Artifact(artifact, knownEventTypes) {
  assertReleasedV4Header(artifact.header);
  const cut = sessionFormatCount(artifact.inheritedEventCount, "format v4 inherited event count");
  if (cut > artifact.events.length)
    throw new SessionFormatError("format v4 inherited event count exceeds its events");
  if (!artifact.header.isSeeded && cut !== 0)
    throw new SessionFormatError("unseeded format v4 Session has inherited events");
  let lastInheritedMarker;
  for (const [index, event] of artifact.events.entries()) {
    if (!knownEventTypes.has(event.type) && event["ignorable"] !== true) {
      throw new SessionFormatUnsupportedMigrationError(`format v4 contains unknown event type ${JSON.stringify(event.type)} at seq ${index}`);
    }
    if (event.seq !== index)
      throw new SessionFormatError(`format v4 event ${index} is not dense`);
    if (!knownEventTypes.has(event.type))
      continue;
    assertV4RetiredSyntax(event);
    assertV4SystemMessageFields(event);
    assertV4ToolResultMessage(event);
    assertV4ForkResult(event);
    if (event.type === "session/end-seed" && isSessionFormatJsonObject(event.data) && event.data["inherited"] === true)
      lastInheritedMarker = index;
  }
  if (artifact.header.isSeeded && lastInheritedMarker !== cut) {
    throw new SessionFormatError("format v4 seeded header disagrees with its last inherited end-seed marker");
  }
  if (!artifact.header.isSeeded && lastInheritedMarker !== undefined) {
    throw new SessionFormatError("format v4 unseeded Session contains an inherited end-seed marker");
  }
  assertReleasedV4Relationships(artifact, knownEventTypes);
  return artifact;
}
function validateDeliveryAccepted(event, currentVersion) {
  if (event.type !== "session-log-deepseek/delivery-accepted")
    return;
  const data = event.data;
  if (!isSessionFormatJsonObject(data))
    throw new SessionFormatError("delivery-accepted data must be an object");
  const version = sessionFormatCount(data["sessionFormatVersion"] === undefined ? 0 : data["sessionFormatVersion"], "delivery sessionFormatVersion");
  if (version !== currentVersion)
    return;
  const throughSeq = sessionFormatCount(data["throughSeq"], "delivery throughSeq");
  if (throughSeq >= event.seq)
    throw new SessionFormatError("delivery throughSeq must precede its marker");
  const id = data["sessionId"];
  if (typeof id !== "string" || id.length === 0)
    throw new SessionFormatError("delivery requires a nonempty Session id");
  return id;
}
function assertReleasedV4Relationships(artifact, knownEventTypes) {
  const ids = new Set;
  const names = new Set;
  for (const event of artifact.events) {
    if (!knownEventTypes.has(event.type))
      continue;
    assertV4DeveloperData(event);
    assertV4MessageSources(event);
    const deliveryId = validateDeliveryAccepted(event, 4);
    if (deliveryId !== undefined && event.seq >= artifact.inheritedEventCount && deliveryId !== artifact.header.id) {
      throw new SessionFormatError("current-generation delivery marker names the wrong Session");
    }
    if (event.type === "subagent/catalog" && event.seq >= artifact.inheritedEventCount) {
      const fact = nativeCatalogFact(event.data);
      const id = fact["childId"];
      if (ids.has(id))
        throw new SessionFormatError(`duplicate catalog child ${id}`);
      ids.add(id);
      if (fact["name"] === undefined)
        continue;
      const name = fact["name"];
      if (names.has(name))
        throw new SessionFormatError(`duplicate catalog child name ${name}`);
      names.add(name);
    }
  }
  assertV4LifecycleRelationships(artifact, knownEventTypes);
}
function nativeCatalogFact(value) {
  if (!isSessionFormatJsonObject(value) || value["version"] !== 3)
    return catalogFact(value);
  if (typeof value["childId"] !== "string" || value["mode"] !== "continuable" && value["mode"] !== "external" || typeof value["name"] !== "string" || !/^[a-z][a-z0-9-]{0,31}$/u.test(value["name"]) || value["name"] === "lead" || value["mode"] === "continuable" && typeof value["label"] !== "string" || value["label"] !== undefined && typeof value["label"] !== "string") {
    throw new SessionFormatError("subagent/catalog requires a supported versioned catalog fact");
  }
  sessionFormatCount(value["childCreatedAt"], "catalog child creation time");
  return value;
}

// dsh@39163dd/packages/session/session-format-v3-to-v4/src/codec.ts
function physicalV2(value) {
  if (!isSessionFormatJsonObject(value) || value["version"] !== 4)
    throw new SessionFormatError("expected format v4 physical header");
  return { ...value, version: 2 };
}
var releasedV4SessionFormatCodec = Object.freeze({
  version: 4,
  decodeHeader(value) {
    return { ...releasedV2SessionFormatCodec.decodeHeader(physicalV2(value)), version: 4 };
  },
  createDecoder(value, recovery) {
    const decoder = releasedV2SessionFormatCodec.createDecoder(physicalV2(value), recovery);
    return {
      ...decoder,
      header: { ...decoder.header, version: 4 },
      decodeRow(row, context) {
        assertV4RowAdmission(row);
        decoder.decodeRow(row, {
          emitRun: context.emitRun.bind(context),
          emitEvent: context.emitEvent.bind(context)
        });
      }
    };
  },
  encodeHeader(header, inheritedEventCount) {
    assertReleasedV4Header(header);
    return { ...releasedV2SessionFormatCodec.encodeHeader({ ...header, version: 2 }, inheritedEventCount), version: 4 };
  },
  encodeEvent(event) {
    if (event.type === "developer/message" && event["ignorable"] === true) {
      assertV4DeveloperData(event);
      assertV4RetiredSyntax(event);
    }
    assertV4RowAdmission(event);
    return releasedV2SessionFormatCodec.encodeEvent(event);
  }
});
function assertV4RowAdmission(row, knownEventTypes) {
  if (isSessionFormatJsonObject(row)) {
    if (row["type"] === "developer/message" && row["ignorable"] === true && knownEventTypes?.has("developer/message") !== true)
      return;
    assertV4DeveloperData(row);
  }
  assertV4SourceRowAdmission(row);
  assertV4RetiredSyntax(row);
  assertV4SystemMessageFields(row);
  if (!isSessionFormatJsonObject(row) || row["type"] !== "tool/result")
    return;
  const event = row;
  assertV4ToolResultMessage(event);
  assertV4ForkResult(event);
}
// dsh@39163dd/packages/util/brand/src/index.ts
function brandString(value) {
  return value;
}
function brandNumber(value) {
  return value;
}

// dsh@39163dd/packages/core/session/src/types.ts
function SessionSeq(value) {
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new TypeError(`SessionSeq must be a non-negative safe integer, got ${String(value)}`);
  }
  return brandNumber(value);
}
function SessionLogOffset(value) {
  if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) {
    throw new TypeError(`SessionLogOffset must be a non-negative safe integer, got ${String(value)}`);
  }
  return brandNumber(value);
}

// dsh@39163dd/packages/core/session/src/known-event-types.ts
var KNOWN_SESSION_EVENT_TYPES = new Set([
  "agent-preset/selected",
  "agent/inbox/spliced",
  "approval/asked",
  "approval/decided",
  "approval/policy",
  "assistant/attempt",
  "assistant/message",
  "command/done",
  "command/run",
  "compaction/end",
  "compaction/prune",
  "compaction/start",
  "compaction/summary",
  "deliverables/presented",
  "developer/message",
  "feedback/message-delete",
  "feedback/message-put",
  "feedback/record",
  "goal/change",
  "hook/invoked",
  "hook/result",
  "image/offload",
  "job/registered",
  "job/settled",
  "llm/retry",
  "llm/retry-started",
  "model/selection",
  "permission/preset",
  "plan/mode",
  "request/context",
  "request/header",
  "sandbox/mode",
  "schedule/change",
  "session-log-deepseek/delivery-accepted",
  "session/end-seed",
  "session/title",
  "session/title-llm-request",
  "step/end",
  "step/start",
  "subagent/catalog",
  "subagent/descriptor",
  "subagent/model-selection-policy",
  "system/message",
  "team/member",
  "team/message/delivered",
  "team/message/queued",
  "team/mode",
  "team/task",
  "todo/write",
  "tool-workflow/agent-end",
  "tool-workflow/agent-start",
  "tool-workflow/run-end",
  "tool-workflow/run-start",
  "tool/call",
  "tool/ptc-dispatch",
  "tool/ptc-dispatch-start",
  "tool/result",
  "turn/end",
  "turn/start",
  "user/message",
  "web/deepseek-search-llm-request",
  "working-directory/change",
  "workspace/changes"
]);
var MESSAGE_PROJECTION_EVENT_TYPES = new Set([
  "image/offload"
]);

// dsh@39163dd/packages/core/session/src/surface.ts
var SURFACE_EVENT_TYPES = new Set([
  "system/message",
  "developer/message",
  "user/message",
  "assistant/message",
  "tool/result"
]);
function isSurfaceEligibleType(type) {
  return SURFACE_EVENT_TYPES.has(type);
}
function deriveEventMessage(event, projectedMessages) {
  const projected = projectedMessages?.get(event.seq);
  if (projected !== undefined)
    return projected;
  switch (event.type) {
    case "user/message": {
      return event.data;
    }
    case "system/message":
    case "developer/message":
    case "assistant/message": {
      if (event.data.message.content.length === 0)
        return null;
      return event.data.message;
    }
    case "tool/result": {
      return event.data.message;
    }
    default:
      return null;
  }
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function validateSessionEventData(event, subject) {
  const data = event.data;
  if (SURFACE_EVENT_TYPES.has(event.type) && isRecord(data)) {
    const message = event.type === "user/message" ? data : data["message"];
    if (isRecord(message)) {
      if (event.type === "developer/message" !== (message["role"] === "developer")) {
        throw new Error(`${subject} developer/message and developer role must occur together`);
      }
      if (message["role"] !== "developer" && Array.isArray(message["content"]) && message["content"].some((block) => isRecord(block) && (block["type"] === "tool-addition" || block["type"] === "tool-removal"))) {
        throw new Error(`${subject} tool-change blocks require developer role`);
      }
      if (event.type === "developer/message" && Array.isArray(message["content"])) {
        let hasAdditions = false;
        for (const block of message["content"]) {
          if (!isRecord(block) || block["type"] !== "tool-addition" && block["type"] !== "tool-removal")
            continue;
          if (typeof block["toolName"] !== "string" || block["toolName"].length === 0) {
            throw new Error(`${subject} ${block["type"]} requires a nonempty toolName`);
          }
          if (block["type"] === "tool-addition") {
            hasAdditions = true;
            if (Object.hasOwn(block, "tool"))
              throw new Error(`${subject} tool-addition must omit inline tool definitions`);
          }
        }
        if (hasAdditions ? !isEventSeq(data["headerSeq"]) : Object.hasOwn(data, "headerSeq")) {
          throw new Error(`${subject} requires headerSeq exactly when tool additions are present`);
        }
      }
    }
  }
  if (event.type === "request/header") {
    if (!isRecord(data))
      throw new Error(`${subject} data must be an object`);
    const header = data["header"];
    if (!isRecord(header))
      throw new Error(`${subject} header must be an object`);
    if (Object.hasOwn(header, "system"))
      throw new Error(`${subject} must omit header.system; use system/message`);
    if (Array.isArray(header["tools"]) && header["tools"].length === 0) {
      throw new Error(`${subject} must omit empty tools`);
    }
    const defaults = header["adapterDefaults"];
    if (isRecord(defaults) && Object.keys(defaults).length === 0) {
      throw new Error(`${subject} must omit empty adapterDefaults`);
    }
  } else if (event.type === "tool/result") {
    if (!isRecord(data))
      throw new Error(`${subject} data must be an object`);
    if (data["error"] === undefined)
      return;
    const message = data["message"];
    if (!isRecord(message) || message["isError"] !== true) {
      throw new Error(`${subject} error requires message.isError === true`);
    }
  }
}
function createFoldState() {
  return { nodes: [], replaceGeneration: 0, contentGeneration: 0, projectedMessages: new Map, projections: new Set };
}
function isEventSeq(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
}
function isReplaceOp(value) {
  const op = value;
  return Object.keys(op).length === 3 && Object.hasOwn(op, "op") && Object.hasOwn(op, "startSeq") && Object.hasOwn(op, "endSeq") && op["op"] === "replace" && isEventSeq(op["startSeq"]) && isEventSeq(op["endSeq"]);
}
function surfaceOpOf(event) {
  const raw = event;
  if (!isSurfaceEligibleType(event.type)) {
    if (!KNOWN_SESSION_EVENT_TYPES.has(event.type) && event.ignorable === true)
      return;
    if (raw.surfaceOp !== undefined) {
      throw new Error(`session event "${event.type}" is not surface-eligible and cannot carry surfaceOp`);
    }
    if (raw.sourceEventSeqs !== undefined) {
      throw new Error(`session event "${event.type}" is not surface-eligible and cannot carry sourceEventSeqs`);
    }
    return;
  }
  const op = raw.surfaceOp;
  if (op === undefined) {
    throw new Error(`session event "${event.type}" is surface-eligible and requires a surfaceOp marker`);
  }
  if (op === "append")
    return op;
  if (op === null || typeof op !== "object" || Array.isArray(op)) {
    throw new Error(`session event "${event.type}" carries an invalid surfaceOp`);
  }
  if (!isReplaceOp(op)) {
    throw new Error(`session event "${event.type}" carries an invalid replace surfaceOp`);
  }
  return op;
}
function assertSourceEventReferences(event, shadowedSeqs) {
  const raw = event.sourceEventSeqs;
  if (event.type === "assistant/message" && raw !== undefined) {
    throw new Error("assistant/message embeds its source stream and cannot carry sourceEventSeqs");
  }
  const sources = new Set;
  if (raw !== undefined) {
    if (!Array.isArray(raw)) {
      throw new Error(`sourceEventSeqs on event at seq ${event.seq} must be an array when present`);
    }
    if (raw.length === 0) {
      throw new Error("sourceEventSeqs must not be empty");
    }
    let nonEarlierSource;
    for (const source of raw) {
      if (!isEventSeq(source)) {
        throw new Error(`session event "${event.type}" sourceEventSeqs must densely contain non-negative safe integers`);
      }
      sources.add(source);
      if (nonEarlierSource === undefined && source >= event.seq)
        nonEarlierSource = source;
    }
    if (sources.size !== raw.length) {
      throw new Error("sourceEventSeqs must not contain duplicates");
    }
    if (nonEarlierSource !== undefined) {
      throw new Error(`sourceEventSeqs must reference earlier events: ${nonEarlierSource} >= current seq ${event.seq}`);
    }
  }
  const missing = shadowedSeqs.filter((seq) => !sources.has(seq));
  if (missing.length > 0) {
    throw new Error(`surface replace: sourceEventSeqs must include every shadowed surface node; missing ${missing.join(", ")}`);
  }
}
function assertDeveloperHeader(event, read) {
  if (event.type !== "developer/message")
    return;
  validateSessionEventData(event, `developer/message at seq ${event.seq}`);
  if (event.data.headerSeq === undefined)
    return;
  const headerSeq = event.data.headerSeq;
  const headerEvent = read(headerSeq);
  if (headerSeq >= event.seq || headerEvent?.type !== "request/header") {
    throw new Error("developer/message headerSeq must reference an earlier request/header");
  }
  for (const block of event.data.message.content) {
    if (block.type !== "tool-addition")
      continue;
    const definitions = headerEvent.data.header.tools?.filter((tool) => tool.name === block.toolName) ?? [];
    if (definitions.length !== 1) {
      throw new Error(`developer/message tool-addition "${block.toolName}" must name exactly one tool in headerSeq ${headerSeq}`);
    }
    const definition = definitions[0];
    if (typeof definition.description !== "string" || !isRecord(definition.parameters)) {
      throw new Error(`developer/message tool-addition "${block.toolName}" requires a complete tool definition in headerSeq ${headerSeq}`);
    }
    if (Object.hasOwn(definition, "deferLoading") && definition.deferLoading !== true) {
      throw new Error("developer/message referenced tool deferLoading must be true when present");
    }
  }
}
function validateSurfaceMetadata(event) {
  const op = surfaceOpOf(event);
  if (op !== undefined && op !== "append" && (op.startSeq >= event.seq || op.endSeq >= event.seq)) {
    throw new Error(`surface replace at seq ${event.seq}: startSeq and endSeq must reference earlier events`);
  }
  if (op !== undefined)
    assertSourceEventReferences(event, []);
  return op;
}
function replacementRange(state, op) {
  const startIdx = state.nodes.indexOf(op.startSeq);
  if (startIdx === -1) {
    throw new Error(`surface replace: start seq ${op.startSeq} not found in surface`);
  }
  const endIdx = state.nodes.indexOf(op.endSeq);
  if (endIdx === -1) {
    throw new Error(`surface replace: end seq ${op.endSeq} not found in surface`);
  }
  if (startIdx > endIdx) {
    throw new Error(`surface replace: start seq ${op.startSeq} (index ${startIdx}) is after end seq ${op.endSeq} (index ${endIdx})`);
  }
  return {
    startIdx,
    endIdx,
    shadowedSeqs: state.nodes.slice(startIdx, endIdx + 1)
  };
}
function isDeepEqualJson(a, b) {
  if (a === b)
    return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    return a.every((item, i) => isDeepEqualJson(item, b[i]));
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null)
    return false;
  const aKeys = Object.keys(a);
  const bRecord = b;
  if (aKeys.length !== Object.keys(b).length)
    return false;
  return aKeys.every((key) => Object.hasOwn(b, key) && isDeepEqualJson(a[key], bRecord[key]));
}
function assertToolResultRewrite(event, shadowedSeqs, read) {
  if (event.type !== "tool/result")
    return;
  if (shadowedSeqs.length !== 1) {
    throw new Error("tool/result surface replacement must rewrite exactly one current node");
  }
  for (const originalSeq of shadowedSeqs) {
    const original = read(originalSeq);
    if (original?.type !== "tool/result") {
      throw new Error("tool/result surface replacement must target a current tool/result");
    }
    const originalRest = { ...original.data };
    const replacementRest = { ...event.data };
    originalRest["message"] = {
      ...original.data.message,
      content: null
    };
    replacementRest["message"] = {
      ...event.data.message,
      content: null
    };
    if (!isDeepEqualJson(originalRest, replacementRest)) {
      throw new Error("tool/result surface replacement may change only content");
    }
  }
}
function assertSystemHeadRewrite(event, state, startIdx, shadowedSeqs, read) {
  if (startIdx !== 0)
    return;
  const head = read(state.nodes[0]);
  if (head?.type !== "system/message")
    return;
  if (event.type !== "system/message" || shadowedSeqs.length !== 1) {
    throw new Error("surface replace: node 0 holds the system prompt and may be rewritten only by a system/message over exactly that node");
  }
}
function planSurfaceEvent(state, event, expectedSeq, events, baseSeq, projections, candidates) {
  if (event.seq !== expectedSeq) {
    throw new Error(`session event seq ${event.seq} is not contiguous; expected ${expectedSeq}`);
  }
  const surfaceOp = validateSurfaceMetadata(event);
  const read = (seq) => {
    const index = seq - baseSeq;
    return index < events.length ? events[index] : candidates?.[index - events.length];
  };
  assertDeveloperHeader(event, read);
  const projection = projections.find((item) => item.type === event.type);
  if (projection !== undefined) {
    let projectionEvents;
    return { kind: "project", projection, messages: projection.project(event, {
      nodes: state.nodes,
      get events() {
        return candidates === undefined ? events : projectionEvents ??= [...events, ...candidates];
      },
      baseSeq,
      messages: state.projectedMessages
    }) };
  }
  if (MESSAGE_PROJECTION_EVENT_TYPES.has(event.type)) {
    throw new Error(`session event "${event.type}" requires a message projection; load its owning plugin or supply its projection definition`);
  }
  if (surfaceOp === undefined)
    return;
  if (surfaceOp === "append") {
    return { kind: "append", seq: event.seq };
  }
  const range = replacementRange(state, surfaceOp);
  assertSourceEventReferences(event, range.shadowedSeqs);
  assertToolResultRewrite(event, range.shadowedSeqs, read);
  assertSystemHeadRewrite(event, state, range.startIdx, range.shadowedSeqs, read);
  return {
    kind: "replace",
    seq: event.seq,
    start: surfaceOp.startSeq,
    end: surfaceOp.endSeq,
    ...range
  };
}
function applySurfaceEvent(state, event, expectedSeq, events, baseSeq, projections) {
  const plan = planSurfaceEvent(state, event, expectedSeq, events, baseSeq, projections);
  return applySurfacePlan(state, plan);
}
function applySurfacePlan(state, plan) {
  if (plan?.kind === "append") {
    state.nodes.push(plan.seq);
  } else if (plan?.kind === "replace") {
    state.nodes.splice(plan.startIdx, plan.endIdx - plan.startIdx + 1, plan.seq);
    state.replaceGeneration += 1;
    state.contentGeneration += 1;
  } else if (plan?.kind === "project") {
    for (const [seq, message] of plan.messages)
      state.projectedMessages.set(seq, message);
    state.projections.add(plan.projection);
    state.contentGeneration += 1;
  }
  if (plan?.kind !== "replace")
    return;
  return {
    seq: plan.seq,
    start: plan.start,
    end: plan.end,
    shadowedSeqs: plan.shadowedSeqs
  };
}
class SurfaceManager {
  log;
  baseSeq;
  projections;
  _state = createFoldState();
  _lastProcessedSeq;
  _pendingPlan;
  constructor(log, baseSeq = SessionLogOffset(0), projections = []) {
    this.log = log;
    this.baseSeq = baseSeq;
    this.projections = projections;
    this._lastProcessedSeq = baseSeq === 0 ? -1 : SessionSeq(baseSeq - 1);
  }
  validateNext(event) {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    const expectedSeq = SessionSeq(this.baseSeq + this.log.length);
    this._pendingPlan = {
      event,
      expectedSeq,
      plan: planSurfaceEvent(this._state, event, expectedSeq, this.log, this.baseSeq, this.projections)
    };
  }
  prepareBatch(events) {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    const lastProcessedSeq = SessionSeq(this.baseSeq + this.log.length + events.length - 1);
    if (events.every((event) => (event.surfaceOp === undefined || event.surfaceOp === "append") && !this.projections.some((projection) => projection.type === event.type))) {
      const plans = events.map((event, index) => planSurfaceEvent(this._state, event, SessionSeq(this.baseSeq + this.log.length + index), this.log, this.baseSeq, this.projections, events));
      return () => {
        for (const plan of plans)
          applySurfacePlan(this._state, plan);
        this._lastProcessedSeq = lastProcessedSeq;
        this._pendingPlan = undefined;
      };
    }
    const state = {
      ...this._state,
      nodes: [...this._state.nodes],
      projectedMessages: new Map(this._state.projectedMessages),
      projections: new Set(this._state.projections)
    };
    const plans = events.map((event, index) => {
      const plan = planSurfaceEvent(state, event, SessionSeq(this.baseSeq + this.log.length + index), this.log, this.baseSeq, this.projections, events);
      applySurfacePlan(state, plan);
      return plan;
    });
    return () => {
      for (const plan of plans)
        applySurfacePlan(this._state, plan);
      this._lastProcessedSeq = lastProcessedSeq;
      this._pendingPlan = undefined;
    };
  }
  get replaceGeneration() {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    return this._state.replaceGeneration;
  }
  get contentGeneration() {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    return this._state.contentGeneration;
  }
  deriveEventMessage(event) {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    return deriveEventMessage(event, this._state.projectedMessages);
  }
  get nodes() {
    this._assertProjections();
    if (this._lastProcessedSeq < this.baseSeq + this.log.length - 1)
      this._processDelta();
    return this._state.nodes;
  }
  _processDelta() {
    const tailSeq = this.baseSeq + this.log.length - 1;
    for (let seq = this._lastProcessedSeq + 1;seq <= tailSeq; seq++) {
      const index = seq - this.baseSeq;
      const event = this.log[index];
      const pending = this._pendingPlan;
      if (pending?.event === event && pending.expectedSeq === seq) {
        applySurfacePlan(this._state, pending.plan);
      } else {
        applySurfaceEvent(this._state, event, SessionSeq(seq), this.log, this.baseSeq, this.projections);
      }
      if (pending !== undefined && pending.expectedSeq <= seq)
        this._pendingPlan = undefined;
      this._lastProcessedSeq = SessionSeq(seq);
    }
  }
  _assertProjections() {
    const candidate = this._pendingPlan;
    const pending = candidate !== undefined && this.log[candidate.expectedSeq - this.baseSeq] === candidate.event ? candidate.plan : undefined;
    const required = pending?.kind === "project" ? [...this._state.projections, pending.projection] : this._state.projections;
    for (const projection of required) {
      if (!this.projections.includes(projection)) {
        throw new Error(`session message projection "${projection.type}" was removed or replaced; restore the session with its owning plugin`);
      }
    }
  }
}

// dsh@39163dd/packages/util/error/src/index.ts
class HarnessError extends Error {
  code;
  constructor(message, code, options) {
    super(message, options);
    this.code = code;
    this.name = new.target.name;
  }
}

// dsh@39163dd/packages/llm/llm/src/error.ts
var LLM_FAILURE_CODES = {
  ABORTED: {},
  ACCOUNT_QUOTA: {},
  ACCOUNT_SIGN_IN_REQUIRED: {},
  ACCOUNT_TOKEN_INVALID: {},
  AUTH: {},
  CLIENT_UPGRADE_REQUIRED: {},
  CONTEXT_WINDOW_EXCEEDED: {},
  DISCOVERY_FAILED: {},
  DISCOVERY_UNSUPPORTED: {},
  DUPLICATE_ADAPTER: {},
  DUPLICATE_DIRECTORY: {},
  DUPLICATE_DISCOVERY: {},
  EMPTY_RESPONSE: { retryChoice: true },
  FILES_API: {},
  IMAGE_OFFLOAD_REQUIRED: {},
  INVALID_ADAPTER: {},
  INVALID_CATALOG: {},
  INVALID_CONFIG: {},
  INVALID_CREDENTIAL: {},
  INVALID_DIRECTORY: {},
  INVALID_DISCOVERY: {},
  INVALID_MODEL_CONTEXT: {},
  INVALID_MODEL_INFO: {},
  INVALID_MODEL_MAX_TOKENS: {},
  INVALID_MODEL_REASONING: {},
  INVALID_PREPARED_CALL: {},
  INVALID_REPLAY_STATE: {},
  INVALID_REQUEST: {},
  INVALID_RESPONSE: {},
  MALFORMED_RESPONSE: { retryChoice: true },
  MISSING_CREDENTIAL: {},
  MODEL_SWITCH_COMPACTION_FAILED: {},
  MODEL_UNSUPPORTED: {},
  NO_ADAPTER: {},
  NO_CREDENTIAL_STORE: {},
  NO_DISCOVERY: {},
  PI_AI_ERROR: {},
  QUOTA: { retryChoice: true },
  RATE_LIMIT: { retryChoice: true },
  REGISTRATION_DISPOSED: {},
  REQUEST_EXTENSION: {},
  REQUEST_HEADERS: {},
  SERVER: { retryChoice: true },
  STREAM_CLOSED: { retryChoice: true },
  TIMEOUT: { retryChoice: true },
  TRANSPORT: { retryChoice: true },
  UNKNOWN: {},
  UNKNOWN_MODEL: {},
  UNSTORABLE_PROVIDER_ID: {},
  UNSUPPORTED_CONTENT: {},
  UNSUPPORTED_OPTION: {},
  UNSUPPORTED_REASONING_EFFORT: {}
};
var RETRY_CODE_CHOICES = Object.freeze(Object.keys(LLM_FAILURE_CODES).filter((code) => ("retryChoice" in LLM_FAILURE_CODES[code])));
var STRUCTURED_CONTEXT_OVERFLOW = new RegExp(String.raw`(?:^|[^a-z0-9])context[\s_-](?:length|window)[\s_-]` + String.raw`(?:exceed(?:ed|s)?|overflow(?:ed)?|limit[\s_-]exceeded)(?:$|[^a-z0-9])`, "i");
var TOO_LARGE_FOR_CONTEXT = new RegExp(String.raw`\b(?:request|prompt|input|messages?)\s+(?:is\s+|are\s+)?` + String.raw`too\s+(?:large|long)\s+for\s+(?:(?:this|the)\s+)?` + String.raw`(?:model(?:'s)?\s+)?context(?:\s+window)?\b`, "i");
var EXCEEDS_MODEL_CONTEXT = new RegExp(String.raw`\b(?:input|prompt|request|messages?)\b.{0,40}` + String.raw`\b(?:exceed(?:s|ed)?|overflows?|is\s+larger\s+than)\b.{0,40}` + String.raw`\b(?:the\s+)?(?:model(?:'s)?\s+)?context(?:\s+(?:length|window))?\b`, "i");
var IMAGE_OFFLOAD_REQUIRED_CODE = "IMAGE_OFFLOAD_REQUIRED";

// dsh@39163dd/packages/llm/llm/src/content.ts
function quoted(value) {
  return JSON.stringify(value);
}
function imageIdentity(ref) {
  return ref.name === undefined ? String(ref.attachmentId) : `${quoted(ref.name)} (${ref.attachmentId})`;
}
function extension(mediaType) {
  switch (mediaType) {
    case "image/png":
      return ".png";
    case "image/jpeg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    default:
      return assertNever(mediaType, "image extension");
  }
}
function normalizedAccessText(ref, access) {
  return ` Normalized copy (read-only; may be resized or re-encoded): ${quoted(access.readonlyPath)} (${ref.width}x${ref.height}px, ${ref.mediaType}).` + " Source dimensions, format, and byte size may differ." + ` Copy to a writable path ending in ${extension(ref.mediaType)} before editing.`;
}
function requestImageHandleText(ref, version, access) {
  const preview = `Image ${imageIdentity(ref)}; request preview ${version.width}x${version.height}px.`;
  return access === undefined ? `${preview} It may be resized or re-encoded; source dimensions, format, and byte size may differ.` : preview + normalizedAccessText(ref, access);
}
function offloadedImageText(ref, access) {
  const identity = `image omitted to fit request image limits; ${imageIdentity(ref)}.`;
  if (access === undefined) {
    return `[${identity} No local normalized image path is available; ask the user to attach it again if needed.]`;
  }
  return `[${identity}${normalizedAccessText(ref, access)}]`;
}
function contentHasImage(content) {
  return content.some((block) => block.type === "image");
}
function base64Length(bytes) {
  return Math.ceil(bytes / 3) * 4;
}
function visitImageBlocks(content, visit) {
  for (const block of content) {
    if (block.type === "image")
      visit(block);
  }
}
function replaceOffloadedImages(blocks, placeholder) {
  let next;
  for (const [index, block] of blocks.entries()) {
    if (block.type === "image" && block.offloaded === true) {
      next ??= blocks.slice(0, index);
      next.push({ type: "text", text: placeholder(block.attachment) });
      continue;
    }
    next?.push(block);
  }
  return next ?? blocks;
}
function projectOffloadedImages(messages, placeholder) {
  return messages.map((message) => {
    const content = replaceOffloadedImages(message.content, placeholder);
    return content === message.content ? message : { ...message, content };
  });
}
function offloadedImagePrefixCount(lengths, budget) {
  const total = lengths.reduce((sum, bytes) => sum + bytes, 0);
  const excessCount = budget.maxImages === undefined ? 0 : Math.max(0, lengths.length - budget.maxImages);
  const excessBytes = budget.maxBytes === undefined ? 0 : Math.max(0, total - budget.maxBytes);
  if (excessCount === 0 && excessBytes === 0)
    return 0;
  const countQuantum = budget.countQuantum ?? 1;
  const byteQuantum = budget.byteQuantum ?? 1;
  const removeCount = excessCount === 0 ? 0 : Math.ceil(excessCount / countQuantum) * countQuantum;
  const removeBytes = excessBytes === 0 ? 0 : Math.ceil(excessBytes / byteQuantum) * byteQuantum;
  let count = 0;
  let removedBytes = 0;
  for (const imageBytes of lengths) {
    const byteTargetMet = removeBytes === 0 || (byteQuantum === 1 ? removedBytes >= removeBytes : removedBytes > removeBytes);
    if (count >= removeCount && byteTargetMet)
      break;
    removedBytes += imageBytes;
    count += 1;
  }
  return count;
}
function requiredImageOffload(messages, budget, versionBytes) {
  const lengths = [];
  for (const message of messages) {
    visitImageBlocks(message.content, (block) => {
      if (block.offloaded === true)
        return;
      const bytes = versionBytes(block);
      lengths.push(budget.representation === "base64" ? base64Length(bytes) : bytes);
    });
  }
  return offloadedImagePrefixCount(lengths, budget);
}
// dsh@39163dd/packages/llm/llm/src/call-config.ts
var AGENT_LOOP_REQUESTS = new WeakSet;

// dsh@39163dd/packages/llm/llm/src/index.ts
class LlmError extends HarnessError {
  failure;
  constructor(message, code, options) {
    if (typeof message !== "string" || message.length === 0)
      throw new Error("LlmError message must be a non-empty string");
    if (typeof code !== "string" || code.length === 0)
      throw new Error("LlmError code must be a non-empty string");
    if (options?.status !== undefined && (!Number.isInteger(options.status) || options.status < 100 || options.status > 599)) {
      throw new Error("LlmError status must be an integer from 100 through 599");
    }
    if (options?.providerRetryAfterMs !== undefined && (!Number.isFinite(options.providerRetryAfterMs) || options.providerRetryAfterMs <= 0)) {
      throw new Error("LlmError providerRetryAfterMs must be a positive finite number");
    }
    if (options?.requestId !== undefined && (typeof options.requestId !== "string" || options.requestId.length === 0)) {
      throw new Error("LlmError requestId must be a non-empty string");
    }
    super(message, code, options);
    this.name = "LlmError";
    this.failure = Object.freeze({
      message,
      code,
      ...options?.status === undefined ? {} : { status: options.status },
      ...options?.providerRetryAfterMs === undefined ? {} : { providerRetryAfterMs: options.providerRetryAfterMs },
      ...options?.requestId === undefined ? {} : { requestId: options.requestId },
      ...options?.offloadImages === undefined ? {} : { offloadImages: options.offloadImages }
    });
  }
  static fromFailure(failure, options) {
    return new LlmError(failure.message, failure.code, { ...failure, ...options });
  }
}

// dsh@39163dd/packages/core/session/src/request-header.ts
function canonicalHeader(header) {
  const adapterDefaults = header.adapterDefaults;
  return {
    config: header.config,
    ...adapterDefaults?.reasoningEffort === true || adapterDefaults?.maxTokens === true ? { adapterDefaults } : {},
    ...header.tools !== undefined && header.tools.length > 0 ? { tools: header.tools } : {}
  };
}
function foldRequestHeader(events, from) {
  let state = from;
  for (const event of events) {
    if (event.type === "request/header")
      state = canonicalHeader(event.data.header);
  }
  return state;
}

// dsh@39163dd/packages/core/session/src/index.ts
function adoptSessionEvent(event) {
  validateSessionEventData(event, `session event at seq ${event.seq}`);
  validateSurfaceMetadata(event);
  assertMessageEventShape(event, `session event at seq ${event.seq}`);
  switch (event.type) {
    case "user/message":
      deepFreeze(event.data);
      break;
    case "developer/message":
    case "system/message":
    case "assistant/message":
    case "tool/result":
      deepFreeze(event.data.message);
      break;
    default:
      break;
  }
  return event;
}
function isMessageEventType(type) {
  return type === "developer/message" || type === "system/message" || type === "user/message" || type === "assistant/message" || type === "tool/result";
}
var MESSAGE_ROLE_BY_TYPE = {
  "system/message": "system",
  "developer/message": "developer",
  "user/message": "user",
  "assistant/message": "assistant",
  "tool/result": "tool"
};
function assertMessageEventShape(event, subject) {
  const type = event["type"];
  if (!isMessageEventType(type))
    return;
  const data = event["data"];
  const record = typeof data === "object" && data !== null ? data : undefined;
  const message = type === "user/message" ? record : record?.["message"];
  if (typeof message !== "object" || message === null || typeof message["id"] !== "string" || message["id"] === "") {
    throw new Error(`${subject} lacks an identified message`);
  }
  const messageRecord = message;
  const expectedRole = MESSAGE_ROLE_BY_TYPE[type];
  if (messageRecord["role"] !== expectedRole) {
    throw new Error(`${subject} message must have role "${expectedRole}"`);
  }
  const source = messageRecord["source"];
  if (typeof source !== "object" || source === null || typeof source["kind"] !== "string" || source["kind"] === "") {
    throw new Error(`${subject} message has invalid source`);
  }
  if (!Array.isArray(messageRecord["content"])) {
    throw new Error(`${subject} message has invalid content`);
  }
  const sourceRecord = source;
  if (type === "system/message") {
    if (sourceRecord["kind"] !== "system-prompt") {
      throw new Error(`${subject} message must have system-prompt source`);
    }
    return;
  }
  if (type === "assistant/message") {
    if (sourceRecord["kind"] !== "model" || !hasProviderModel(sourceRecord)) {
      throw new Error(`${subject} message must have model source`);
    }
    return;
  }
  if (type !== "tool/result")
    return;
  if (sourceRecord["kind"] !== "tool" || typeof sourceRecord["callId"] !== "string" || sourceRecord["callId"] === "") {
    throw new Error(`${subject} message must have tool source`);
  }
  if (messageRecord["toolCallId"] !== sourceRecord["callId"]) {
    throw new Error(`${subject} message has mismatched tool call ids`);
  }
}
function hasProviderModel(value) {
  if (typeof value !== "object" || value === null)
    return false;
  const pair = value;
  return typeof pair["provider"] === "string" && pair["provider"].length > 0 && typeof pair["model"] === "string" && pair["model"].length > 0;
}
// dsh@39163dd/packages/llm/llm-pi-ai/src/replay.ts
function parseArguments(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {}
  return {};
}
function emptyPiUsage() {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }
  };
}
function invalidReplay(message) {
  throw new LlmError(`invalid pi-ai replay state: ${message}`, "INVALID_REPLAY_STATE");
}
function readReplayState(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalidReplay("expected a replay envelope");
  const envelope = value;
  const rawResponse = envelope["response"];
  if (typeof rawResponse !== "object" || rawResponse === null || Array.isArray(rawResponse))
    return invalidReplay("expected a response object");
  const response = rawResponse;
  if (response["kind"] !== "pi-ai")
    return invalidReplay("unknown state kind");
  if (response["version"] !== 2)
    return invalidReplay(`unsupported version ${String(response["version"])}`);
  for (const key of ["api", "provider", "model"]) {
    if (typeof response[key] !== "string" || response[key].length === 0)
      return invalidReplay(`${key} must be a non-empty string`);
  }
  if (!["stop", "length", "toolUse", "error", "aborted"].includes(String(response["stopReason"]))) {
    return invalidReplay("unknown stopReason");
  }
  if (response["responseModel"] !== undefined && typeof response["responseModel"] !== "string")
    return invalidReplay("responseModel must be a string");
  if (response["responseId"] !== undefined && typeof response["responseId"] !== "string")
    return invalidReplay("responseId must be a string");
  if (response["providerThinkingLevel"] !== undefined && typeof response["providerThinkingLevel"] !== "string")
    return invalidReplay("providerThinkingLevel must be a string");
  if (response["prefixDigest"] !== undefined && typeof response["prefixDigest"] !== "string")
    return invalidReplay("prefixDigest must be a string");
  const blocks = envelope["blocks"];
  if (!Array.isArray(blocks))
    return invalidReplay("blocks must be an array");
  for (const [index, value] of blocks.entries()) {
    if (typeof value !== "object" || value === null || Array.isArray(value))
      return invalidReplay(`block ${index} must be an object`);
    const block = value;
    if (!["text", "reasoning", "tool-call"].includes(String(block["type"])))
      return invalidReplay(`block ${index} has an unknown type`);
    for (const signature of ["textSignature", "thinkingSignature", "thoughtSignature", "namespace"]) {
      if (block[signature] !== undefined && typeof block[signature] !== "string")
        return invalidReplay(`block ${index} ${signature} must be a string`);
    }
    if (block["redacted"] !== undefined && typeof block["redacted"] !== "boolean")
      return invalidReplay(`block ${index} redacted must be boolean`);
  }
  return {
    response,
    blocks
  };
}
function foreignAssistant(message) {
  const source = message.source;
  const content = [];
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        content.push({ type: "text", text: block.text });
        break;
      case "reasoning":
        content.push({ type: "thinking", thinking: block.text });
        break;
      case "tool-call":
        content.push({
          type: "toolCall",
          id: block.id,
          name: block.name,
          arguments: parseArguments(block.arguments)
        });
        break;
      case "image":
        throw new LlmError("pi-ai chat history cannot represent structured assistant image output", "UNSUPPORTED_CONTENT");
      default:
        break;
    }
  }
  return {
    role: "assistant",
    content,
    api: "dsh-foreign",
    provider: source.provider,
    model: source.model,
    usage: emptyPiUsage(),
    stopReason: content.some((piece) => piece.type === "toolCall") ? "toolUse" : "stop",
    timestamp: 0
  };
}
function replayedAssistant(message, source, rawState, prefixDigests) {
  const state = readReplayState(rawState);
  if (state.response.provider !== source.provider)
    return invalidReplay("provider does not match assistant source");
  if (state.response.model !== source.model)
    return invalidReplay("model does not match assistant source");
  if (state.blocks.length !== message.content.length)
    return invalidReplay("block count does not match assistant content");
  const content = message.content.map((block, index) => {
    const replay = state.blocks[index];
    if (replay === undefined || replay.type !== block.type)
      return invalidReplay(`block ${index} does not match assistant content`);
    switch (block.type) {
      case "text":
        return {
          type: "text",
          text: block.text,
          ...replay.type === "text" && replay.textSignature !== undefined ? { textSignature: replay.textSignature } : {}
        };
      case "reasoning":
        return {
          type: "thinking",
          thinking: block.text,
          ...replay.type === "reasoning" && replay.thinkingSignature !== undefined ? { thinkingSignature: replay.thinkingSignature } : {},
          ...replay.type === "reasoning" && replay.redacted !== undefined ? { redacted: replay.redacted } : {}
        };
      case "tool-call":
        return {
          type: "toolCall",
          id: block.id,
          name: block.name,
          arguments: parseArguments(block.arguments),
          ...replay.type === "tool-call" && replay.thoughtSignature !== undefined ? { thoughtSignature: replay.thoughtSignature } : {},
          ...replay.type === "tool-call" && replay.namespace !== undefined ? { namespace: replay.namespace } : {}
        };
      default:
        return invalidReplay(`block ${index} has an unsupported Harness type`);
    }
  });
  const assistant = {
    role: "assistant",
    content,
    api: state.response.api,
    provider: state.response.provider,
    model: state.response.model,
    ...state.response.responseModel === undefined ? {} : { responseModel: state.response.responseModel },
    ...state.response.responseId === undefined ? {} : { responseId: state.response.responseId },
    ...state.response.providerThinkingLevel === undefined ? {} : { providerThinkingLevel: state.response.providerThinkingLevel },
    usage: emptyPiUsage(),
    stopReason: state.response.stopReason,
    timestamp: 0
  };
  if (state.response.prefixDigest !== undefined)
    prefixDigests?.set(assistant, state.response.prefixDigest);
  return assistant;
}
function toPiAssistant(message, onDegrade, prefixDigests) {
  const source = message.source;
  if (source.replayState === undefined)
    return foreignAssistant(message);
  try {
    return replayedAssistant(message, source, source.replayState, prefixDigests);
  } catch (error) {
    if (!(error instanceof LlmError) || error.code !== "INVALID_REPLAY_STATE")
      throw error;
    onDegrade?.(error.message);
    return foreignAssistant(message);
  }
}

// dsh@39163dd/packages/attachment/attachment/src/request-projection.ts
function requestImageDimensions(width, height, maxPixels) {
  const scale = Math.min(1, Math.sqrt(maxPixels / (width * height)));
  if (scale === 1)
    return { width, height };
  if (width >= height) {
    let projectedWidth = Math.max(1, Math.floor(width * scale));
    let projectedHeight = Math.max(1, Math.round(projectedWidth * height / width));
    while (projectedWidth * projectedHeight > maxPixels && projectedWidth > 1) {
      projectedWidth -= 1;
      projectedHeight = Math.max(1, Math.round(projectedWidth * height / width));
    }
    return { width: projectedWidth, height: projectedHeight };
  }
  let projectedHeight = Math.max(1, Math.floor(height * scale));
  let projectedWidth = Math.max(1, Math.round(projectedHeight * width / height));
  while (projectedWidth * projectedHeight > maxPixels && projectedHeight > 1) {
    projectedHeight -= 1;
    projectedWidth = Math.max(1, Math.round(projectedHeight * width / height));
  }
  return { width: projectedWidth, height: projectedHeight };
}
// dsh@39163dd/packages/llm/llm-pi-ai/src/config.ts
var DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET = 2048 * 2048;
var DEFAULT_REQUEST_IMAGE_MAX_BYTES = 1024 * 1024;

// dsh@39163dd/packages/llm/llm-pi-ai/src/context.ts
function flattenText(message) {
  return message.content.filter((block) => block.type === "text").map((block) => block.text).join("");
}
function toolResultOf(message, toolNames, content) {
  return {
    role: "toolResult",
    toolCallId: message.toolCallId,
    toolName: toolNames.get(message.toolCallId) ?? "unknown",
    content: typeof content === "string" ? [{ type: "text", text: content || "(no output)" }] : content,
    isError: message.isError ?? false,
    timestamp: 0
  };
}
function assertSupportedHistory(messages) {
  for (const message of messages) {
    if (message.role !== "developer" && message.content.some((block) => block.type === "tool-addition" || block.type === "tool-removal")) {
      throw new LlmError("Tool-change blocks require developer role", "UNSUPPORTED_CONTENT");
    }
    if (message.role !== "user" && message.role !== "tool" && contentHasImage(message.content)) {
      throw new LlmError(`pi-ai cannot represent an image in an in-history ${message.role} message`, "UNSUPPORTED_CONTENT");
    }
    if (message.role === "system" && message.content.some((block) => block.type !== "text")) {
      throw new LlmError("pi-ai cannot represent non-text system messages", "UNSUPPORTED_CONTENT");
    }
  }
}
function userContent(blocks, requestImages, resolveImageAccess) {
  const content = [];
  for (const block of blocks) {
    switch (block.type) {
      case "text":
        if (block.text.length > 0)
          content.push({ type: "text", text: block.text });
        break;
      case "image": {
        const version = requestImages.get(block.attachment.attachmentId);
        content.push({
          type: "text",
          text: requestImageHandleText(block.attachment, version, resolveImageAccess(block.attachment))
        });
        content.push({
          type: "image",
          data: Buffer.from(version.data).toString("base64"),
          mimeType: version.mediaType
        });
        break;
      }
      default:
        break;
    }
  }
  if (content.every((block) => block.type === "text"))
    return content.map((block) => block.text).join("");
  return content;
}
function collectImageRefs(blocks, refs) {
  for (const block of blocks) {
    if (block.type === "image") {
      if (block.offloaded !== true)
        refs.set(block.attachment.attachmentId, block.attachment);
    }
  }
}
async function prepareRequestImages(messages, attachments, budget, signal) {
  const refs = new Map;
  for (const message of messages)
    collectImageRefs(message.content, refs);
  const orderedRefs = [...refs.values()];
  const prepared = await Promise.all(orderedRefs.map((ref) => attachments.readImageRequest(ref, requestImageTarget(ref, budget), signal)));
  const versions = new Map;
  for (const [index, ref] of orderedRefs.entries()) {
    versions.set(ref.attachmentId, prepared[index]);
  }
  return versions;
}
function piTool(tool) {
  return { name: tool.name, description: tool.description, parameters: tool.parameters };
}
function toolsOf(options) {
  return options.tools?.filter((tool) => !tool.deferLoading).map(piTool);
}
function splitSystemPrompt(options) {
  const text = [options.system];
  let end = 0;
  for (const message of options.messages) {
    if (message.role !== "system")
      break;
    text.push(flattenText(message));
    end++;
  }
  const systemPrompt = text.filter(Boolean).join(`

`);
  return { systemPrompt: systemPrompt || undefined, messages: options.messages.slice(end) };
}
function piContext(systemPrompt, options, messages) {
  const tools = toolsOf(options);
  return {
    ...systemPrompt !== undefined ? { systemPrompt } : {},
    messages,
    ...tools !== undefined && tools.length > 0 ? { tools } : {}
  };
}
function appendDeveloper(message, options, messages) {
  const content = [];
  const toolsAdded = [];
  const toolsRemoved = [];
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        if (block.text.length > 0)
          content.push({ type: "text", text: block.text });
        break;
      case "tool-addition": {
        const tool = options.tools?.find((tool) => tool.name === block.toolName);
        if (tool === undefined)
          throw new LlmError(`pi-ai tool update references undeclared tool "${block.toolName}"`, "INVALID_REQUEST");
        toolsAdded.push(piTool(tool));
        break;
      }
      case "tool-removal":
        toolsRemoved.push({ name: block.toolName });
        break;
      default:
        throw new LlmError(`pi-ai cannot represent developer content ${block.type}`, "UNSUPPORTED_CONTENT");
    }
  }
  if (content.length === 0 && toolsAdded.length === 0 && toolsRemoved.length === 0)
    return;
  messages.push({
    role: "system",
    content,
    timestamp: 0,
    ...toolsAdded.length === 0 ? {} : { toolsAdded },
    ...toolsRemoved.length === 0 ? {} : { toolsRemoved }
  });
}
function appendAssistant(message, messages, toolNames, onReplayDegrade, prefixDigests) {
  const assistant = toPiAssistant(message, onReplayDegrade, prefixDigests);
  for (const block of assistant.content) {
    if (block.type === "toolCall")
      toolNames.set(brandString(block.id), block.name);
  }
  messages.push(assistant);
}
function appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  if (message.role === "developer") {
    appendDeveloper(message, options, messages);
    return true;
  }
  if (message.role === "system") {
    const content = flattenText(message);
    if (content.length > 0) {
      if (supportsMidConvoSystemMessages) {
        messages.push({ role: "system", content, timestamp: 0 });
      } else {
        const reminder = content.replaceAll("</system-reminder>", "<\\/system-reminder>");
        messages.push({ role: "user", content: `<system-reminder>
${reminder}
</system-reminder>`, timestamp: 0 });
      }
    }
    return true;
  }
  if (message.role === "assistant") {
    appendAssistant(message, messages, toolNames, onReplayDegrade, prefixDigests);
    return true;
  }
  return false;
}
function textOnlyContext(options, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  assertSupportedHistory(options.messages);
  const split = splitSystemPrompt(options);
  const toolNames = new Map;
  const messages = [];
  for (const message of split.messages) {
    if (contentHasImage(message.content)) {
      throw new LlmError("pi-ai image conversion requires the durable attachment service", "UNSUPPORTED_CONTENT");
    }
    if (appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests))
      continue;
    if (message.role === "tool") {
      messages.push(toolResultOf(message, toolNames, flattenText(message)));
      continue;
    }
    messages.push({ role: "user", content: flattenText(message), timestamp: 0 });
  }
  return piContext(split.systemPrompt, options, messages);
}
function requestImageTarget(ref, budget) {
  return { ...requestImageDimensions(ref.width, ref.height, budget.maxPixels), maxBytes: budget.maxBytes };
}
function toPiContext(options, images, onReplayDegrade, supportsMidConvoSystemMessages = false, prefixDigests) {
  return images === undefined ? textOnlyContext(options, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) : toPiContextWithImages(options, images, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests);
}
async function toPiContextWithImages(options, images, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests) {
  const { attachments, resolveImageAccess, maxRequestImageBytes, maxRequestImages, imageOffloadCountQuantum } = images;
  const requestImagePolicy = images.requestImagePolicy ?? {
    maxPixels: DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET,
    maxBytes: DEFAULT_REQUEST_IMAGE_MAX_BYTES
  };
  assertSupportedHistory(options.messages);
  const split = splitSystemPrompt(options);
  const requestImages = await prepareRequestImages(split.messages, attachments, requestImagePolicy, options.signal);
  const offloadImages = requiredImageOffload(split.messages, {
    representation: "base64",
    ...maxRequestImageBytes === undefined ? {} : { maxBytes: maxRequestImageBytes },
    ...maxRequestImages === undefined ? {} : { maxImages: maxRequestImages },
    ...imageOffloadCountQuantum === undefined ? {} : { countQuantum: imageOffloadCountQuantum }
  }, (block) => requestImages.get(block.attachment.attachmentId).bytes);
  if (offloadImages > 0) {
    throw new LlmError(`pi-ai request images exceed the route image budget; ${offloadImages} more oldest occurrence(s) must be offloaded.`, IMAGE_OFFLOAD_REQUIRED_CODE, { offloadImages });
  }
  const exactMessages = projectOffloadedImages(split.messages, (ref) => offloadedImageText(ref, resolveImageAccess(ref)));
  const toolNames = new Map;
  const messages = [];
  for (const message of exactMessages) {
    if (appendSharedHistory(message, options, messages, toolNames, supportsMidConvoSystemMessages, onReplayDegrade, prefixDigests))
      continue;
    if (message.role === "tool") {
      messages.push(toolResultOf(message, toolNames, userContent(message.content, requestImages, resolveImageAccess)));
      continue;
    }
    const content = userContent(message.content, requestImages, resolveImageAccess);
    messages.push({ role: "user", content, timestamp: 0 });
  }
  return piContext(split.systemPrompt, options, messages);
}

// capture:projection-entry
var harnessVersion = "0.2.2-rc.3";
export {
  KNOWN_SESSION_EVENT_TYPES,
  SurfaceManager,
  adoptSessionEvent,
  foldRequestHeader,
  harnessVersion,
  isJsonValue,
  releasedV4SessionFormatCodec,
  restoreReleasedV4Artifact,
  toPiContext
};
