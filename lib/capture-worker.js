// src/worker.ts
import { closeSync as closeSync4, createReadStream, createWriteStream, openSync as openSync4 } from "node:fs";
import { join as join3 } from "node:path";
import { pipeline } from "node:stream/promises";

// src/zstd-frames.ts
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
function completeFrames(path) {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    const header = Buffer.alloc(5);
    let at = 0;
    const read = (count) => {
      if (at + count > size || readSync(fd, header, 0, count, at) !== count)
        return false;
      at += count;
      return true;
    };
    while (at < size) {
      if (!read(4))
        return false;
      const magic = header.readUInt32LE();
      if (magic >= 407710288 && magic <= 407710303) {
        if (!read(4))
          return false;
        at += header.readUInt32LE();
        if (at > size)
          return false;
        continue;
      }
      if (magic !== 4247762216 || !read(1))
        return false;
      const descriptor = header[0];
      if (descriptor & 8)
        return false;
      const single = (descriptor & 32) !== 0;
      const contentSize = [single ? 1 : 0, 2, 4, 8][descriptor >>> 6];
      at += (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + contentSize;
      let last;
      do {
        if (!read(3))
          return false;
        const block = header.readUIntLE(0, 3);
        const type = block >>> 1 & 3;
        const length = block >>> 3;
        if (type === 3 || length > 128 * 1024)
          return false;
        at += type === 1 ? 1 : length;
        last = (block & 1) !== 0;
      } while (!last);
      if (descriptor & 4)
        at += 4;
      if (at > size)
        return false;
    }
    return size > 0;
  } finally {
    closeSync(fd);
  }
}

// src/zstd.ts
import * as zlib from "node:zlib";
import { Duplex } from "node:stream";
import { Decompress } from "fzstd";
var zstdBackend = typeof zlib.createZstdDecompress === "function" ? "node:zlib" : "fzstd";
function createZstdDecompress2() {
  if (zstdBackend === "node:zlib")
    return zlib.createZstdDecompress();
  return Duplex.from(async function* (input) {
    const ready = [];
    const decoder = new Decompress((chunk) => {
      if (chunk.length)
        ready.push(chunk);
    });
    for await (const chunk of input) {
      for (let offset = 0;offset < chunk.length; offset += 256) {
        decoder.push(chunk.subarray(offset, offset + 256));
        yield* ready;
        ready.length = 0;
      }
    }
    decoder.push(new Uint8Array, true);
    yield* ready;
  });
}

// src/session-io.ts
import { closeSync as closeSync2, fstatSync as fstatSync2, openSync as openSync2, readSync as readSync2, statSync, writeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
var MAX_SESSION_RECORD_BYTES = 64 * 1024 * 1024;
function stamp(path) {
  const state = statSync(path, { bigint: true });
  return {
    dev: String(state.dev),
    ino: String(state.ino),
    size: String(state.size),
    mtimeNs: String(state.mtimeNs),
    ctimeNs: String(state.ctimeNs)
  };
}
function assertStamp(path, expected) {
  if (JSON.stringify(stamp(path)) !== JSON.stringify(expected))
    throw new Error("Session changed during capture, retry after flush");
}
function* fileBuffers(path) {
  const fd = openSync2(path, "r");
  try {
    const before = fstatSync2(fd, { bigint: true });
    const bytes = Buffer.allocUnsafe(64 * 1024);
    let length;
    while ((length = readSync2(fd, bytes, 0, bytes.length, null)) > 0)
      yield bytes.subarray(0, length);
    const after = fstatSync2(fd, { bigint: true });
    const current = statSync(path, { bigint: true });
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || before.dev !== current.dev || before.ino !== current.ino || before.size !== current.size || before.mtimeNs !== current.mtimeNs || before.ctimeNs !== current.ctimeNs) {
      throw new Error("Session changed during capture, retry after flush");
    }
  } finally {
    closeSync2(fd);
  }
}
function* jsonLines(chunks, maxRecordBytes = MAX_SESSION_RECORD_BYTES) {
  const decoder = new StringDecoder("utf8");
  let parts = [];
  let bytes = 0;
  const append = (text) => {
    bytes += Buffer.byteLength(text);
    if (bytes > maxRecordBytes)
      throw new Error("Session record exceeds 64 MiB streaming record bound");
    parts.push(text);
  };
  for (const chunk of chunks) {
    const text = decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    let offset = 0;
    let newline;
    while ((newline = text.indexOf(`
`, offset)) >= 0) {
      append(text.slice(offset, newline));
      const line = parts.join("");
      parts = [];
      offset = newline + 1;
      bytes = 0;
      if (line.trim())
        yield JSON.parse(line);
    }
    if (offset < text.length)
      append(text.slice(offset));
  }
  append(decoder.end());
  if (parts.join("").trim())
    throw new Error("Session has an incomplete trailing record, flush before capture");
}
function boundedJson(value, subject) {
  const text = JSON.stringify(value);
  if (text === undefined)
    throw new Error(`${subject} must be JSON`);
  if (Buffer.byteLength(text) > MAX_SESSION_RECORD_BYTES)
    throw new Error(`${subject} exceeds 64 MiB streaming value bound`);
  return text;
}
function rowsFromFile(path) {
  return jsonLines(fileBuffers(path));
}
function writeAll(fd, bytes) {
  const value = typeof bytes === "string" ? Buffer.from(bytes) : bytes;
  let offset = 0;
  while (offset < value.length)
    offset += writeSync(fd, value, offset, value.length - offset);
}

// src/sqlite.ts
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
var native;
var emitWarning = process.emitWarning;
try {
  process.emitWarning = function(message, ...args) {
    if (message === "SQLite is an experimental feature and might change at any time" && args[0] === "ExperimentalWarning")
      return;
    Reflect.apply(emitWarning, process, [message, ...args]);
  };
  native = require2("node:sqlite");
} catch (error) {
  if (error.code !== "ERR_UNKNOWN_BUILTIN_MODULE")
    throw error;
} finally {
  process.emitWarning = emitWarning;
}
var sqliteBackend = typeof native?.StatementSync?.prototype.iterate === "function" ? "node:sqlite" : "libsql-prebuilt";
var DatabaseSync = sqliteBackend === "node:sqlite" ? native.DatabaseSync : require2("libsql");

// src/session-projector.ts
import { readFileSync, writeFileSync as writeFileSync2 } from "node:fs";
import { isAbsolute, join as join2 } from "node:path";
import { pathToFileURL } from "node:url";

// src/session-spool.ts
import { closeSync as closeSync3, openSync as openSync3 } from "node:fs";
import { join } from "node:path";
function openMessageOutput(spool) {
  const output = openSync3(spool.messagesPath, "wx", 384);
  let positions;
  let index = 0;
  return {
    emit(message, disposition) {
      if (message.content === undefined)
        throw new Error("Projected message lacks content");
      if (disposition?.capsuleHostContext || disposition?.capsuleCompactionContext) {
        if (message.role !== "user")
          throw new Error("A conversation display disposition requires a user-role provider message");
        if (positions === undefined) {
          spool.messagePositionsPath = join(spool.directory, "message-positions.jsonl");
          positions = openSync3(spool.messagePositionsPath, "wx", 384);
        }
        const coordinate = [index, disposition.capsuleCompactionContext ? "summary" : "hidden"];
        writeAll(positions, JSON.stringify(coordinate) + `
`);
      }
      writeAll(output, JSON.stringify(message) + `
`);
      index++;
    },
    close() {
      try {
        closeSync3(output);
      } finally {
        if (positions !== undefined)
          closeSync3(positions);
      }
    }
  };
}

// src/harness-compatibility.ts
function recordExtension(target, feature) {
  const features = target.nativeExtensions ??= [];
  if (!features.includes(feature))
    features.push(feature);
}
var semanticFields = new Set(("role message messages content text input_text output_text encrypted_content thinking reasoning " + "call_id tool_call_id tool_use_id arguments input output result results tool_calls tool_use tool_result " + "replacement_history history history_base items item num_turns operations delta ops patch " + "parent_id parent_uuid logical_parent_uuid request_ref api_block_index is_compact_summary compact_metadata " + "schema_version rollout_version command commands prompt tool tool_name tools calls args invocation " + "payload_bytes ciphertext frame surface_op body user_body agent_body blob binary encoded bytes " + "cmd argv shell script executable code stdin stdout stderr instruction instructions turns conversation").split(" "));
var labels = new Set(("type kind subtype event operation action op status state level theme label peer server source effort " + "created_at updated_at timestamp unit category color channel mode version").split(" "));

// src/dsh-admission.ts
var settlementFields = new Set(["turn", "step", "stream", "message", "usage", "interrupted"]);
function dshUserDisposition(message) {
  const kind = message.source?.kind;
  if (message.role === "user") {
    if (kind === "user")
      return {};
    if (kind === "compact-checkpoint" || kind === "capsule.compaction-summary")
      return { capsuleCompactionContext: true };
  }
  return { capsuleHostContext: true };
}
function inspectDshEvent(event, known, extensions) {
  if (!known.has(event.type)) {
    if (event.ignorable !== true)
      throw new Error("DSH format v4 contains unknown event type " + event.type);
    if (event.surfaceOp !== undefined || event.sourceEventSeqs !== undefined)
      throw new Error("Unknown DSH event changes the conversation surface");
    recordExtension(extensions, "ignorable-event");
  }
  if (event.type === "assistant/message" && record(event.data) && Object.keys(event.data).some((key) => !settlementFields.has(key)))
    recordExtension(extensions, "message-metadata");
}
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function assertDshRestorationFields(event) {
  if (!Number.isSafeInteger(event.seq) || event.seq < 0 || Object.is(event.seq, -0))
    throw new Error("DSH event has invalid sequence");
  const data = record(event.data) ? event.data : undefined;
  if (event.type === "request/header") {
    const header = record(data?.header) ? data.header : undefined;
    const config = record(header?.config) ? header.config : undefined;
    if (typeof config?.provider !== "string" || !config.provider || typeof config.model !== "string" || !config.model) {
      throw new Error(`DSH request/header at ${event.seq} lacks provider/model`);
    }
    if (config.reasoningEffort !== undefined && (typeof config.reasoningEffort !== "string" || !config.reasoningEffort)) {
      throw new Error(`DSH request/header at ${event.seq} has invalid reasoningEffort`);
    }
    const defaults = header?.adapterDefaults;
    if (defaults !== undefined && (!record(defaults) || Object.keys(defaults).some((key) => key !== "reasoningEffort" && key !== "maxTokens") || Object.values(defaults).some((value) => value !== true) || defaults.reasoningEffort === true && config.reasoningEffort === undefined || defaults.maxTokens === true && config.maxTokens === undefined)) {
      throw new Error(`DSH request/header at ${event.seq} has invalid adapterDefaults`);
    }
    const reason = data?.reason;
    if (reason !== "initial" && reason !== "resume" && reason !== "change" && reason !== "series") {
      throw new Error(`DSH request/header at ${event.seq} has invalid reason`);
    }
    if (data?.startsSeries !== undefined && data.startsSeries !== true) {
      throw new Error(`DSH request/header at ${event.seq} has invalid startsSeries`);
    }
  }
  if (event.type === "assistant/message" || event.type === "assistant/attempt") {
    const valid = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
    if (!valid(data?.turn) || !valid(data?.step) || !Array.isArray(data?.stream)) {
      throw new Error(`DSH ${event.type} at ${event.seq} has invalid settlement fields`);
    }
  }
}

// src/pi-view.ts
import { writeFileSync } from "node:fs";
var entryTypes = new Set([
  "message",
  "thinking_level_change",
  "model_change",
  "usage",
  "compaction",
  "branch_summary",
  "custom",
  "custom_message",
  "context_edit",
  "label",
  "session_info"
]);
var assistantFields = new Set([
  "role",
  "content",
  "api",
  "provider",
  "model",
  "responseModel",
  "responseId",
  "providerThinkingLevel",
  "thinkingLevel",
  "diagnostics",
  "usage",
  "stopReason",
  "deferred",
  "errorMessage",
  "rawStopReason",
  "endTurn",
  "timestamp",
  "durationMs"
]);
var usageFields = new Set(["type", "id", "parentId", "timestamp", "kind", "provider", "model", "usage", "note"]);
function inspectPiEntry(entry, extensions) {
  if (!entryTypes.has(entry.type))
    throw new Error("Unsupported Pi session entry type: " + String(entry.type));
  if (entry.type === "usage" && Object.keys(entry).some((key) => !usageFields.has(key)))
    recordExtension(extensions, "telemetry-event");
  if (entry.type !== "message")
    return;
  const msg = entry.message;
  if (msg?.role === "assistant") {
    if (Object.keys(msg).some((key) => !assistantFields.has(key)))
      recordExtension(extensions, "message-metadata");
    if (Array.isArray(msg.content) && msg.content.some((part) => part?.type === "toolCall" && (typeof part.id !== "string" || !part.id)))
      throw new Error("Pi tool call lacks a pairing id");
  }
  if (msg?.role === "toolResult" && (typeof msg.toolCallId !== "string" || !msg.toolCallId)) {
    throw new Error("Pi tool result lacks a pairing id");
  }
}
function piUserDisposition(source) {
  if (source.role === "compactionSummary" || source.role === "branchSummary" || source.role === "custom" && source.customType === "capsule.compaction-summary")
    return { capsuleCompactionContext: true };
  if (source.role === "custom" && !source.display)
    return { capsuleHostContext: true };
  return {};
}

class PiView {
  api;
  emit;
  system;
  lastConversation;
  model = {};
  thinkingLevel = "off";
  constructor(api, emit) {
    this.api = api;
    this.emit = emit;
  }
  observe(entry) {
    if (entry.type === "thinking_level_change")
      this.thinkingLevel = entry.thinkingLevel;
    else if (entry.type === "model_change")
      this.model = { provider: entry.provider, modelId: entry.modelId };
    else if (entry.type === "message" && entry.message.role === "assistant")
      this.model = { provider: entry.message.provider, modelId: entry.message.model };
  }
  project(entry, edit) {
    for (const original of this.api.projectContextEntry(entry, edit)) {
      if (["user", "assistant", "toolResult"].includes(original.role))
        this.lastConversation = original;
      for (const message of this.api.convertToLlm([original])) {
        if (message.role === "system") {
          this.system = this.api.getCurrentSystemMessage(this.system ? [this.system, message] : [message]);
          if (this.system)
            boundedJson(this.system, "Current system state");
        }
        this.emit(message, message.role === "user" ? piUserDisposition(original) : undefined);
      }
    }
  }
  finish(spool) {
    const last = this.lastConversation;
    if (last && (last.role !== "assistant" || last.content.some((block) => block.type === "toolCall")))
      throw new Error("Pi session is between turn checkpoints, retry after the turn completes");
    const header = { effectiveSystem: this.system ? this.api.getSystemMessageText(this.system) : "" };
    writeFileSync(spool.headerPath, boundedJson(header, "View header"), { flag: "wx", mode: 384 });
    writeFileSync(spool.modelPath, boundedJson({ ...this.model, thinkingLevel: this.thinkingLevel }, "Model state"), { flag: "wx", mode: 384 });
    spool.harnessVersion = this.api.harnessVersion;
    spool.notes.push("Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.");
  }
}

// src/projection-sources.ts
var projectionSources = {
  pi: {
    revision: "90ed3e3b14b58c48193a467e4d5af035570ce56d",
    manifest: "packages/coding-agent/package.json",
    modules: {
      "packages/coding-agent/src/core/session-manager.ts": ["projectContextEntry"],
      "packages/coding-agent/src/core/messages.ts": ["convertToLlm"],
      "packages/ai/src/utils/transcript.ts": ["getCurrentSystemMessage"],
      "packages/ai/src/utils/text.ts": ["getSystemMessageText"]
    }
  },
  dsh: {
    revision: "39163dd30f703a79079e2d2446545cff3c453738",
    manifest: "packages/core/session/package.json",
    modules: {
      "packages/session/session-format-v3-to-v4/src/index.ts": ["releasedV4SessionFormatCodec", "restoreReleasedV4Artifact"],
      "packages/core/session/src/index.ts": ["KNOWN_SESSION_EVENT_TYPES", "adoptSessionEvent", "foldRequestHeader"],
      "packages/util/values/src/index.ts": ["isJsonValue"],
      "packages/core/session/src/surface.ts": ["SurfaceManager"],
      "packages/llm/llm-pi-ai/src/context.ts": ["toPiContext"]
    }
  }
};

// src/session-projector.ts
async function projection(harness, runtime) {
  if (!runtime) {
    return import(new URL(`../lib/projection-${harness}.js`, import.meta.url).href);
  }
  const spec = projectionSources[harness];
  const result = {
    harnessVersion: JSON.parse(readFileSync(join2(runtime, spec.manifest), "utf8")).version
  };
  for (const [file, names] of Object.entries(spec.modules)) {
    const module = await import(pathToFileURL(join2(runtime, file)).href);
    for (const name of names)
      result[name] = module[name];
  }
  return result;
}
async function projectSession(spool, runtime) {
  const db = new DatabaseSync(join2(spool.directory, "projection.sqlite"));
  db.exec(`
    PRAGMA cache_size=-2048;
    PRAGMA temp_store=FILE;
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    CREATE TABLE records(seq INTEGER PRIMARY KEY, id TEXT, parent TEXT, type TEXT, body TEXT NOT NULL);
    CREATE INDEX record_id ON records(id);
  `);
  const insert = db.prepare("INSERT INTO records VALUES(?,?,?,?,?)");
  const rows = rowsFromFile(spool.nativePath);
  const header = rows.next().value;
  const output = openMessageOutput(spool);
  const emit = output.emit;
  try {
    if (spool.harness === "pi") {
      if (header?.type !== "session" || header.version !== 3)
        throw new Error("Pi capture requires native session format v3");
      let count = 0;
      db.exec("BEGIN");
      for (const row of rows) {
        inspectPiEntry(row, spool);
        insert.run(count++, row.id ?? null, row.parentId ?? null, row.type, JSON.stringify(row));
      }
      db.exec(`
        COMMIT;
        CREATE TABLE path(depth INTEGER PRIMARY KEY, seq INTEGER UNIQUE);
        CREATE TABLE selected(ord INTEGER PRIMARY KEY, seq INTEGER);
        CREATE TABLE edits(id TEXT PRIMARY KEY, body TEXT);
        BEGIN;
      `);
      const byId = db.prepare("SELECT seq, body FROM records WHERE id=? ORDER BY seq DESC LIMIT 1");
      let leaf = spool.leafId ? byId.get(spool.leafId) : db.prepare("SELECT seq, body FROM records ORDER BY seq DESC LIMIT 1").get();
      if (spool.leafId && !leaf)
        throw new Error("Selected Pi leaf does not exist");
      const addPath = db.prepare("INSERT INTO path VALUES(?,?)");
      let depth = 0;
      while (leaf) {
        try {
          addPath.run(depth++, leaf.seq);
        } catch {
          throw new Error("Pi session parent cycle");
        }
        const entry = JSON.parse(String(leaf.body));
        leaf = entry.parentId ? byId.get(entry.parentId) : undefined;
      }
      const path = () => db.prepare("SELECT records.seq, records.body FROM path JOIN records USING(seq) ORDER BY depth DESC").iterate();
      const view = new PiView(await projection("pi", runtime), emit);
      let compaction;
      for (const record of path()) {
        const entry = JSON.parse(String(record.body));
        view.observe(entry);
        if (entry.type === "compaction")
          compaction = { ...entry, seq: record.seq };
      }
      const select = db.prepare("INSERT INTO selected VALUES(?,?)");
      if (!compaction) {
        db.prepare("INSERT INTO selected(ord,seq) SELECT ?-depth,seq FROM path").run(depth - 1);
      } else {
        let order = 0;
        select.run(order++, compaction.seq);
        let kept = false;
        let after = false;
        for (const record of path()) {
          const entry = JSON.parse(String(record.body));
          if (record.seq === compaction.seq)
            after = true;
          else if (after)
            select.run(order++, record.seq);
          else {
            if (entry.id === compaction.firstKeptEntryId)
              kept = true;
            if (kept && !(entry.type === "message" && entry.message.role === "system"))
              select.run(order++, record.seq);
          }
        }
      }
      const selected = () => db.prepare("SELECT ord, body FROM selected JOIN records USING(seq) ORDER BY ord").iterate();
      const setEdit = db.prepare("INSERT OR REPLACE INTO edits VALUES(?,?)");
      let hasEdits = false;
      for (const record of db.prepare("SELECT body FROM selected JOIN records USING(seq) WHERE records.type='context_edit' ORDER BY ord").iterate()) {
        const entry = JSON.parse(String(record.body));
        setEdit.run(entry.targetId, String(record.body));
        hasEdits = true;
      }
      db.exec("COMMIT");
      const findEdit = db.prepare("SELECT body FROM edits WHERE id=?");
      for (const record of selected()) {
        const entry = JSON.parse(String(record.body));
        if (entry.type === "compaction" && record.ord !== 0)
          continue;
        const edit = hasEdits ? findEdit.get(entry.id) : undefined;
        view.project(entry, edit ? JSON.parse(String(edit.body)) : undefined);
      }
      view.finish(spool);
    } else {
      if (spool.leafId)
        throw new Error("Explicit leaf selection applies to Pi sessions");
      if (header?.type !== "session" || header.version !== 4)
        throw new Error("DSH capture requires native session format v4");
      const {
        releasedV4SessionFormatCodec,
        restoreReleasedV4Artifact,
        KNOWN_SESSION_EVENT_TYPES,
        adoptSessionEvent,
        foldRequestHeader,
        isJsonValue,
        SurfaceManager,
        toPiContext,
        harnessVersion
      } = await projection("dsh", runtime);
      const decoder = releasedV4SessionFormatCodec.createDecoder(header, "strict");
      if (decoder.header.cwd !== undefined && !isAbsolute(decoder.header.cwd))
        throw new Error("DSH session cwd must be an absolute path");
      let count = 0;
      let request;
      let requestContext;
      let boundary;
      const append = (event) => {
        if (!isJsonValue(event))
          throw new Error("DSH event is not losslessly JSON-serializable");
        inspectDshEvent(event, KNOWN_SESSION_EVENT_TYPES, spool);
        adoptSessionEvent(event);
        assertDshRestorationFields(event);
        insert.run(count++, null, null, event.type, JSON.stringify(event));
        request = foldRequestHeader([event], request);
        if (event.type === "request/context")
          requestContext = event.data;
        if (event.type === "turn/start" || event.type === "turn/end")
          boundary = event.type;
      };
      const codecContext = {
        emitEvent: append,
        emitRun: (run) => {
          for (const event of run.expand())
            append(event);
        }
      };
      db.exec("BEGIN");
      for (const row of rows)
        decoder.decodeRow(row, codecContext);
      const inheritedEventCount = decoder.finish(codecContext);
      db.exec("COMMIT");
      if (boundary === "turn/start")
        throw new Error("DSH session is between turn checkpoints, retry after flush");
      const get = db.prepare("SELECT body FROM records WHERE seq=?");
      const at = (index) => {
        const row = get.get(index);
        return row ? JSON.parse(String(row.body)) : undefined;
      };
      const retainedDataTypes = new Set([
        "tool/ptc-dispatch-start",
        "tool/ptc-dispatch",
        "llm/retry",
        "llm/retry-started"
      ]);
      const validationRecord = (index) => {
        const record = at(index);
        if (!record || !retainedDataTypes.has(record.type) || !record.data || typeof record.data !== "object" || Array.isArray(record.data))
          return record;
        const data = new Proxy({}, {
          get(_target, property) {
            return Reflect.get(at(index).data, property);
          },
          has(_target, property) {
            return Reflect.has(at(index).data, property);
          },
          ownKeys() {
            return Reflect.ownKeys(at(index).data);
          },
          getOwnPropertyDescriptor(_target, property) {
            const descriptor = Object.getOwnPropertyDescriptor(at(index).data, property);
            return descriptor ? { ...descriptor, configurable: true } : undefined;
          }
        });
        return { ...record, data };
      };
      const logView = (read) => new Proxy([], {
        get(_target, property) {
          if (property === "length")
            return count;
          if (property === Symbol.iterator)
            return function* () {
              for (let i = 0;i < count; i++)
                yield read(i);
            };
          if (property === "entries")
            return function* () {
              for (let i = 0;i < count; i++)
                yield [i, read(i)];
            };
          if (typeof property === "string" && /^\d+$/.test(property))
            return read(Number(property));
          return Reflect.get(Array.prototype, property);
        },
        has(_target, property) {
          return typeof property === "string" && /^\d+$/.test(property) ? Number(property) < count : Reflect.has(Array.prototype, property);
        }
      });
      restoreReleasedV4Artifact({ header: decoder.header, events: logView(validationRecord), inheritedEventCount }, KNOWN_SESSION_EVENT_TYPES);
      const surface = new SurfaceManager(logView(at));
      request ??= { config: { provider: "import", model: "import" } };
      const options = { ...request.config, tools: request.tools };
      const context = toPiContext({ ...options, messages: [] });
      const { messages: _messages, ...head } = context;
      db.exec("CREATE TABLE calls(id TEXT PRIMARY KEY, body TEXT); BEGIN");
      const setCall = db.prepare("INSERT OR REPLACE INTO calls VALUES(?,?)");
      const getCall = db.prepare("SELECT body FROM calls WHERE id=?");
      let leading = true;
      const dummy = { role: "user", content: [{ type: "text", text: "" }] };
      const replayNotes = new Set;
      for (const seq of surface.nodes) {
        const message = surface.deriveEventMessage(at(seq));
        if (!message)
          continue;
        if (leading && message.role === "system") {
          const piece = toPiContext({ ...options, system: undefined, messages: [message] }).systemPrompt;
          if (piece) {
            head.systemPrompt = [head.systemPrompt, piece].filter(Boolean).join(`

`);
            boundedJson(head, "View header");
          }
          continue;
        }
        leading = false;
        let prefix = [];
        if (message.role === "tool") {
          const call = getCall.get(message.toolCallId);
          if (call)
            prefix = [JSON.parse(String(call.body))];
        } else if (message.role === "system")
          prefix = [dummy];
        const converted = toPiContext({ ...options, messages: [...prefix, message] }, undefined, (reason) => replayNotes.add(reason), requestContext?.systemPromptUpdate === "in-history");
        for (const item of converted.messages.slice(prefix.length)) {
          emit(item, item.role === "user" ? dshUserDisposition(message) : undefined);
        }
        if (message.role === "assistant") {
          for (const block of message.content)
            if (block.type === "tool-call")
              setCall.run(block.id, JSON.stringify(message));
        }
      }
      db.exec("COMMIT");
      spool.notes.push(...replayNotes);
      writeFileSync2(spool.headerPath, boundedJson(head, "View header"), { flag: "wx", mode: 384 });
      writeFileSync2(spool.modelPath, boundedJson(request.config, "Model state"), { flag: "wx", mode: 384 });
      spool.harnessVersion = harnessVersion;
    }
  } finally {
    output.close();
    db.close();
  }
}

// src/worker.ts
var [runtime, harness, path, directory, leafId] = process.argv.slice(2);
globalThis.fetch = Object.assign(() => {
  throw new Error("Network access is disabled during capture");
}, { preconnect: () => {} });
if (harness !== "pi" && harness !== "dsh")
  throw new Error("Unknown harness");
var before = stamp(path);
var nativePath = join3(directory, "native.jsonl");
if (path.endsWith(".zstd")) {
  if (!completeFrames(path))
    throw new Error("incomplete compressed frame");
  await pipeline(createReadStream(path), createZstdDecompress2(), createWriteStream(nativePath, { flags: "wx", mode: 384 }));
} else {
  const output = openSync4(nativePath, "wx", 384);
  try {
    for (const bytes of fileBuffers(path))
      writeAll(output, bytes);
  } finally {
    closeSync4(output);
  }
}
assertStamp(path, before);
var spool = {
  version: 1,
  harness,
  harnessVersion: "",
  directory,
  nativePath,
  messagesPath: join3(directory, "messages.jsonl"),
  headerPath: join3(directory, "header.json"),
  modelPath: join3(directory, "model.json"),
  sourceStamp: before,
  notes: [],
  ...leafId ? { leafId } : {},
  memory: {
    payload: "bounded-records",
    recordLimitBytes: MAX_SESSION_RECORD_BYTES,
    index: "disk-backed",
    metadata: "surface positions, validator coordinates and v1 object identifiers"
  }
};
await projectSession(spool, runtime);
assertStamp(path, before);
process.stdout.write(JSON.stringify(spool));
