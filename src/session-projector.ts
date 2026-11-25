// Worker-only disk-backed projection. Harness code owns each record's semantics.
import { DatabaseSync } from './sqlite.ts';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { boundedJson, rowsFromFile, writeAll } from './session-io.ts';
import type { CaptureSpool } from './session-spool.ts';
import { assertDshRestorationFields } from './dsh-admission.ts';

import { projectionSources } from './projection-sources.ts';

async function projection(harness: 'pi' | 'dsh', runtime?: string): Promise<Record<string, any>> {
  if (!runtime) {
    return import(new URL(`../lib/projection-${harness}.js`, import.meta.url).href);
  }
  const spec = projectionSources[harness];
  const result: Record<string, any> = {
    harnessVersion: JSON.parse(readFileSync(join(runtime, spec.manifest), 'utf8')).version,
  };
  for (const [file, names] of Object.entries(spec.modules)) {
    const module = await import(pathToFileURL(join(runtime, file)).href);
    for (const name of names) result[name] = module[name];
  }
  return result;
}

export async function projectSession(spool: CaptureSpool, runtime?: string): Promise<void> {
  const db = new DatabaseSync(join(spool.directory, 'projection.sqlite'));
  db.exec(`
    PRAGMA cache_size=-2048;
    PRAGMA temp_store=FILE;
    PRAGMA journal_mode=OFF;
    PRAGMA synchronous=OFF;
    CREATE TABLE records(seq INTEGER PRIMARY KEY, id TEXT, parent TEXT, type TEXT, body TEXT NOT NULL);
    CREATE INDEX record_id ON records(id);
  `);
  const insert = db.prepare('INSERT INTO records VALUES(?,?,?,?,?)');
  const rows = rowsFromFile(spool.nativePath);
  const header = rows.next().value;
  const output = openSync(spool.messagesPath, 'wx', 0o600);
  const emit = (message: any): void => {
    if (message.content === undefined) throw new Error('Projected message lacks content');
    writeAll(output, JSON.stringify(message) + '\n');
  };
  try {
    if (spool.harness === 'pi') {
      if (header?.type !== 'session' || header.version !== 3)
        throw new Error('Pi capture requires native session format v3');
      let count = 0;
      db.exec('BEGIN');
      for (const row of rows) insert.run(count++, row.id ?? null, row.parentId ?? null, row.type, JSON.stringify(row));
      db.exec(`
        COMMIT;
        CREATE TABLE path(depth INTEGER PRIMARY KEY, seq INTEGER UNIQUE);
        CREATE TABLE selected(ord INTEGER PRIMARY KEY, seq INTEGER);
        CREATE TABLE edits(id TEXT PRIMARY KEY, body TEXT);
        BEGIN;
      `);
      const byId = db.prepare('SELECT seq, body FROM records WHERE id=? ORDER BY seq DESC LIMIT 1');
      let leaf = spool.leafId
        ? byId.get(spool.leafId)
        : db.prepare('SELECT seq, body FROM records ORDER BY seq DESC LIMIT 1').get();
      if (spool.leafId && !leaf) throw new Error('Selected Pi leaf does not exist');
      const addPath = db.prepare('INSERT INTO path VALUES(?,?)');
      let depth = 0;
      while (leaf) {
        try {
          addPath.run(depth++, leaf.seq);
        } catch {
          throw new Error('Pi session parent cycle');
        }
        const entry = JSON.parse(String(leaf.body));
        leaf = entry.parentId ? byId.get(entry.parentId) : undefined;
      }
      const path = () =>
        db.prepare('SELECT records.seq, records.body FROM path JOIN records USING(seq) ORDER BY depth DESC').iterate();
      let thinkingLevel = 'off';
      let model: any = {};
      let compaction: any;
      for (const record of path()) {
        const entry = JSON.parse(String(record.body));
        if (entry.type === 'thinking_level_change') thinkingLevel = entry.thinkingLevel;
        else if (entry.type === 'model_change') model = { provider: entry.provider, modelId: entry.modelId };
        else if (entry.type === 'message' && entry.message.role === 'assistant')
          model = { provider: entry.message.provider, modelId: entry.message.model };
        if (entry.type === 'compaction') compaction = { ...entry, seq: record.seq };
      }
      const select = db.prepare('INSERT INTO selected VALUES(?,?)');
      if (!compaction) {
        // A rewind can select an interior branch. The materialized ancestry
        // already contains its exact chronological order, including that leaf.
        db.prepare('INSERT INTO selected(ord,seq) SELECT ?-depth,seq FROM path').run(depth-1);
      } else {
        let order = 0;
        select.run(order++, compaction.seq);
        let kept = false;
        let after = false;
        for (const record of path()) {
          const entry = JSON.parse(String(record.body));
          if (record.seq === compaction.seq) after = true;
          else if (after) select.run(order++, record.seq);
          else {
            if (entry.id === compaction.firstKeptEntryId) kept = true;
            if (kept && !(entry.type === 'message' && entry.message.role === 'system')) select.run(order++, record.seq);
          }
        }
      }
      const selected = () =>
        db.prepare('SELECT ord, body FROM selected JOIN records USING(seq) ORDER BY ord').iterate();
      const setEdit = db.prepare('INSERT OR REPLACE INTO edits VALUES(?,?)');
      let hasEdits = false;
      for (const record of db.prepare(
        "SELECT body FROM selected JOIN records USING(seq) WHERE records.type='context_edit' ORDER BY ord"
      ).iterate()) {
        const entry = JSON.parse(String(record.body));
        setEdit.run(entry.targetId, String(record.body));
        hasEdits = true;
      }
      db.exec('COMMIT');
      const { projectContextEntry, convertToLlm, getCurrentSystemMessage, getSystemMessageText, harnessVersion } =
        await projection('pi', runtime);
      const findEdit = db.prepare('SELECT body FROM edits WHERE id=?');
      let system: any;
      let lastConversation: any;
      for (const record of selected()) {
        const entry = JSON.parse(String(record.body));
        if (entry.type === 'compaction' && record.ord !== 0) continue;
        const edit = hasEdits ? findEdit.get(entry.id) : undefined;
        const projected = projectContextEntry(entry, edit ? JSON.parse(String(edit.body)) : undefined);
        for (const message of projected) {
          if (['user', 'assistant', 'toolResult'].includes(message.role)) lastConversation = message;
        }
        for (const message of convertToLlm(projected)) {
          if (message.role === 'system') {
            system = getCurrentSystemMessage(system ? [system, message] : [message]);
            if (system) boundedJson(system, 'Current system state');
          }
          emit(message);
        }
      }
      if (
        lastConversation &&
        (lastConversation.role !== 'assistant' ||
          lastConversation.content.some((block: any) => block.type === 'toolCall'))
      ) {
        throw new Error('Pi session is between turn checkpoints, retry after the turn completes');
      }
      writeFileSync(
        spool.headerPath,
        boundedJson({ effectiveSystem: system ? getSystemMessageText(system) : '' }, 'View header'),
        { flag: 'wx', mode: 0o600 },
      );
      writeFileSync(spool.modelPath, boundedJson({ ...model, thinkingLevel }, 'Model state'), {
        flag: 'wx',
        mode: 0o600,
      });
      spool.harnessVersion = harnessVersion;
      spool.notes.push('Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.');
    } else {
      if (spool.leafId) throw new Error('Explicit leaf selection applies to Pi sessions');
      if (header?.type !== 'session' || header.version !== 4)
        throw new Error('DSH capture requires native session format v4');
      const { releasedV4SessionFormatCodec, restoreReleasedV4Artifact, KNOWN_SESSION_EVENT_TYPES,
        adoptSessionEvent, foldRequestHeader, isJsonValue, SurfaceManager, toPiContext, harnessVersion } =
        await projection('dsh', runtime);
      const decoder = releasedV4SessionFormatCodec.createDecoder(header, 'strict');
      if (decoder.header.cwd !== undefined && !isAbsolute(decoder.header.cwd))
        throw new Error('DSH session cwd must be an absolute path');
      let count = 0;
      let request: any;
      let requestContext: any;
      let boundary: string | undefined;
      const append = (event: any): void => {
        if (!isJsonValue(event)) throw new Error('DSH event is not losslessly JSON-serializable');
        adoptSessionEvent(event);
        assertDshRestorationFields(event);
        insert.run(count++, null, null, event.type, JSON.stringify(event));
        request = foldRequestHeader([event], request);
        if (event.type === 'request/context') requestContext = event.data;
        if (event.type === 'turn/start' || event.type === 'turn/end') boundary = event.type;
      };
      const codecContext = {
        emitEvent: append,
        emitRun: (run: any) => {
          for (const event of run.expand()) append(event);
        },
      };
      db.exec('BEGIN');
      for (const row of rows) decoder.decodeRow(row, codecContext);
      const inheritedEventCount = decoder.finish(codecContext);
      db.exec('COMMIT');
      if (boundary === 'turn/start') throw new Error('DSH session is between turn checkpoints, retry after flush');
      const get = db.prepare('SELECT body FROM records WHERE seq=?');
      const at = (index: number): any => {
        const row = get.get(index);
        return row ? JSON.parse(String(row.body)) : undefined;
      };
      // Array-shaped read-only facade lets the installed validators and surface fold
      // use their native algorithms while event bodies remain on disk.
      const retainedDataTypes = new Set([
        'tool/ptc-dispatch-start',
        'tool/ptc-dispatch',
        'llm/retry',
        'llm/retry-started',
      ]);
      const validationRecord = (index: number): any => {
        const record = at(index);
        if (
          !record ||
          !retainedDataTypes.has(record.type) ||
          !record.data ||
          typeof record.data !== 'object' ||
          Array.isArray(record.data)
        )
          return record;
        // Released validators retain PTC/retry data for relationship checks. A
        // coordinate-backed object keeps their argument bodies in SQLite too.
        const data = new Proxy(
          {},
          {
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
            },
          },
        );
        return { ...record, data };
      };
      const logView = (read: (index: number) => any) =>
        new Proxy([] as any[], {
          get(_target, property) {
            if (property === 'length') return count;
            if (property === Symbol.iterator)
              return function* () {
                for (let i = 0; i < count; i++) yield read(i);
              };
            if (property === 'entries')
              return function* () {
                for (let i = 0; i < count; i++) yield [i, read(i)];
              };
            if (typeof property === 'string' && /^\d+$/.test(property)) return read(Number(property));
            return Reflect.get(Array.prototype, property);
          },
          has(_target, property) {
            return typeof property === 'string' && /^\d+$/.test(property)
              ? Number(property) < count
              : Reflect.has(Array.prototype, property);
          },
        });
      restoreReleasedV4Artifact(
        { header: decoder.header, events: logView(validationRecord), inheritedEventCount },
        KNOWN_SESSION_EVENT_TYPES,
      );
      const surface = new SurfaceManager(logView(at));
      request ??= { config: { provider: 'import', model: 'import' } };
      const options = { ...request.config, tools: request.tools };
      const context = toPiContext({ ...options, messages: [] });
      const { messages: _messages, ...head } = context;
      db.exec('CREATE TABLE calls(id TEXT PRIMARY KEY, body TEXT); BEGIN');
      const setCall = db.prepare('INSERT OR REPLACE INTO calls VALUES(?,?)');
      const getCall = db.prepare('SELECT body FROM calls WHERE id=?');
      let leading = true;
      const dummy = { role: 'user', content: [{ type: 'text', text: '' }] };
      const replayNotes = new Set<string>();
      for (const seq of surface.nodes) {
        const message = surface.deriveEventMessage(at(seq));
        if (!message) continue;
        if (leading && message.role === 'system') {
          const piece = toPiContext({ ...options, system: undefined, messages: [message] }).systemPrompt;
          if (piece) {
            head.systemPrompt = [head.systemPrompt, piece].filter(Boolean).join('\n\n');
            boundedJson(head, 'View header');
          }
          continue;
        }
        leading = false;
        let prefix: any[] = [];
        if (message.role === 'tool') {
          const call = getCall.get(message.toolCallId);
          if (call) prefix = [JSON.parse(String(call.body))];
        } else if (message.role === 'system') prefix = [dummy];
        const converted = toPiContext(
          { ...options, messages: [...prefix, message] },
          undefined,
          (reason: string) => replayNotes.add(reason),
          requestContext?.systemPromptUpdate === 'in-history',
        );
        for (const item of converted.messages.slice(prefix.length)) emit(item);
        if (message.role === 'assistant') {
          for (const block of message.content)
            if (block.type === 'tool-call') setCall.run(block.id, JSON.stringify(message));
        }
      }
      db.exec('COMMIT');
      spool.notes.push(...replayNotes);
      writeFileSync(spool.headerPath, boundedJson(head, 'View header'), { flag: 'wx', mode: 0o600 });
      writeFileSync(spool.modelPath, boundedJson(request.config, 'Model state'), { flag: 'wx', mode: 0o600 });
      spool.harnessVersion = harnessVersion;
    }
  } finally {
    closeSync(output);
    db.close();
  }
}
