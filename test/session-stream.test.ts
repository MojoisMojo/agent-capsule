import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { captureSessionSpool } from '../src/adapter.ts';
import { spoolContextFile } from '../src/sessions/context-spool.ts';
import { convertSession } from '../src/migration/conversion/convert.ts';
import { convertSessionRows } from '../src/migration/conversion/stream.ts';
import { load, save, saveCaptureRecords } from '../src/image.ts';
import { nativeBytes, storeCapturedRows, storeSessionRows } from '../src/native-objects.ts';
import {
  boundedJson,
  fileBuffers,
  jsonLines,
  MAX_SESSION_RECORD_BYTES,
  rowsFromFile,
  writeAll,
} from '../src/session-io.ts';
import { Store, sync } from '../src/store.ts';
import type { RecordValue } from '../src/types.ts';
const runtime = process.env.AGENT_GO_PI_RUNTIME;
const dshRuntime = process.env.AGENT_GO_DSH_RUNTIME;
const temporary = () => mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'agent-go-session-stream-'));
const usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};
const assistant = (text: string) => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
  api: 'openai-completions',
  provider: 'fixture',
  model: 'fixture',
  usage,
  stopReason: 'stop',
  timestamp: 0,
});
test('JSONL decoder preserves UTF-8 across tiny chunks and rejects torn records', () => {
  const bytes = Buffer.from(JSON.stringify({ text: '中文 🌱', token: 'sk-' + 'a'.repeat(200000) }) + '\n');
  function* chunks() {
    for (let offset = 0; offset < bytes.length; offset += 113) yield bytes.subarray(offset, offset + 113);
  }
  expect([...jsonLines(chunks())][0].text).toBe('中文 🌱');
  expect(() => [...jsonLines([Buffer.from('{"truncated":true}')])]).toThrow('incomplete');
});
test('native v1 segments keep their record and byte boundaries, including oversized Unicode records',()=>{
  const root=temporary();
  try {
    const workspace=join(root,'project'); mkdirSync(workspace);
    const store=new Store(join(root,'store'));
    const header={type:'session',id:'segment-test',version:3,cwd:workspace};
    const custom=(id:string,data:string)=>({type:'custom',customType:'fixture',id,data});
    const line=(row:unknown)=>JSON.stringify(row)+'\n';
    const tiny=Array.from({length:63},(_,i)=>custom(String(i),'λ'));
    const exact=custom('exact','');
    exact.data='x'.repeat(1024*1024-Buffer.byteLength(line(exact)));
    const huge=custom('wide','');
    // Place a supplementary character across the encoder's UTF-16 slice.
    huge.data='x'.repeat(32767-line(huge).lastIndexOf('"'))+'🌱'+'中'.repeat(350000);
    const tail=custom('tail','after the large record');
    const segments=[[header,...tiny],[exact],[huge],[tail]];
    const result=saveCaptureRecords(store,{harness:'pi',harnessVersion:'1.5.2',native:segments.flat(),
      header:{},messages:[],model:{},notes:[]},{workspace,session:join(root,'session.jsonl')});
    const ids=store.image(result.image).native;
    expect(ids).toHaveLength(segments.length);
    for(let i=0;i<ids.length;i++) {
      expect(store.get(ids[i]).equals(Buffer.from(segments[i].map(line).join('')))).toBe(true);
    }
  } finally {rmSync(root,{recursive:true,force:true});}
});

test('capture preserves repeated native chunks while rewrites group the same rows by byte size', () => {
  const root = temporary();
  try {
    const store = new Store(join(root, 'store'));
    const block = Array.from({length: 64}, (_, i) => ({text: 'row ' + i}));
    const rows = [...block, ...block, {text: 'tail'}];
    const lines = rows.map(row => JSON.stringify(row) + '\n');
    const captured = storeCapturedRows(store, rows);
    expect(captured).toHaveLength(3);
    expect(captured[0]).toEqual(captured[1]);
    expect(store.get(captured[0]).toString()).toEqual(lines.slice(0, 64).join(''));
    expect(store.get(captured[2]).toString()).toEqual(lines[128]);
    const observed: string[] = [];
    const rewritten = storeSessionRows(store, rows, line => observed.push(line));
    expect(observed).toEqual(lines);
    expect(rewritten).toHaveLength(1);
    expect(Buffer.concat([...nativeBytes(store, {native: captured})]).equals(store.get(rewritten[0]))).toBe(true);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('legacy native chunks share one UTF-8 decoder and each object is verified', () => {
  const root = temporary();
  try {
    const store = new Store(join(root, 'store'));
    const row = {text: 'a🌱b'};
    const line = Buffer.from(JSON.stringify(row) + '\n');
    const split = line.indexOf('🌱') + 1;
    const native = [store.put(line.subarray(0, split)), store.put(line.subarray(split))];
    expect([...jsonLines(nativeBytes(store, {native}))]).toEqual([row]);
    const wrongObject = {objectPath: () => store.objectPath(native[0])};
    expect(() => [...nativeBytes(wrongObject, {native})]).toThrow('Corrupt object');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('legacy v1 native objects retain records above the new capture admission limit', () => {
  const root = temporary();
  try {
    const path = join(root, 'legacy.jsonl');
    const fd = openSync(path, 'wx', 0o600);
    const payload = Buffer.alloc(1024 * 1024, 'x');
    try {
      writeAll(fd, JSON.stringify({ type: 'session', version: 3, id: 'legacy', cwd: '/legacy' }) + '\n');
      writeAll(fd, '{"type":"custom","id":"large","parentId":null,"data":{"text":"');
      for (let chunk = 0; chunk < 65; chunk++) writeAll(fd, payload);
      writeAll(fd, '"}}\n');
    } finally {
      closeSync(fd);
    }
    const store = new Store(join(root, 'store'));
    const empty = store.put(Buffer.from('{}'));
    const image = store.putJson({
      kind: 'image',
      version: 1,
      harness: 'pi',
      harnessVersion: '1.5.2',
      cwd: '/legacy',
      workspace: store.putJson({ kind: 'tree', entries: [] }),
      native: [store.putFile(path)],
      view: { header: empty, model: empty, messages: [] },
      redactions: { count: 0, excluded: [] },
      notes: [],
    });
    const recovery = load(store, image, join(root, 'restored'));
    let records = 0;
    for (const row of jsonLines(fileBuffers(recovery.session), Infinity)) {
      records++;
      if (row.type === 'custom') expect(row.data.text.length).toBe(65 * 1024 * 1024);
    }
    expect(records).toBe(2);
    expect(() => [...rowsFromFile(path)]).toThrow('64 MiB');
    expect(() => boundedJson({ system: 'x'.repeat(MAX_SESSION_RECORD_BYTES) }, 'View header')).toThrow('64 MiB');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 120_000);
test('explicit context overrides spool nested JSON and messages without a history array', () => {
  const root = temporary();
  try {
    const input = join(root, 'view.json'),
      header = join(root, 'header.json'),
      messages = join(root, 'messages.jsonl');
    const expected = {
      systemPrompt: '中文 "quoted"',
      tools: [{ parameters: { values: [1, null, true, { nested: '} ] "' }] } }],
      messages: [{ role: 'user', content: '🌱'.repeat(40000) }, assistant('Done')],
      after: { key: 'value' },
    };
    writeFileSync(input, JSON.stringify(expected, null, 2));
    spoolContextFile(input, header, messages);
    const { messages: history, ...head } = expected;
    expect(JSON.parse(readFileSync(header, 'utf8'))).toEqual(head);
    expect([...rowsFromFile(messages)]).toEqual(history);
    writeFileSync(input, '{"messages":[1,]}');
    expect(() => spoolContextFile(input, join(root, 'bad-header'), join(root, 'bad-messages'))).toThrow(
      'trailing comma',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test('stream conversion preserves existing native bytes in both directions', () => {
  const context: RecordValue = {
    effectiveSystem: 'Use UTF-8.',
    messages: [{ role: 'user', content: 'Continue', timestamp: 0 }, assistant('Done')],
  };
  const { messages, ...header } = context;
  for (const target of ['pi', 'dsh'] as const) {
    const changes: string[] = [];
    const rows = [...convertSessionRows(header, messages as RecordValue[], {}, target, '/fixture', 'sample', changes)];
    const original = convertSession(context, {}, target, '/fixture', 'sample');
    expect(rows.map((row) => JSON.stringify(row) + '\n').join('')).toBe(original.native);
    expect(changes).toEqual(original.changes);
  }
});
test.skipIf(!runtime)(
  'disk-backed Pi projection matches installed branch, edits and compaction semantics',
  () => {
    const root = temporary();
    try {
      const session = join(root, 'session.jsonl');
      const entries: any[] = [
        {
          type: 'message',
          id: 'sys',
          parentId: null,
          message: { role: 'system', content: 'Before', sections: { zeta: 'one', alpha: 'two' }, timestamp: 0 },
        },
        { type: 'message', id: 'u1', parentId: 'sys', message: { role: 'user', content: 'Original', timestamp: 0 } },
        { type: 'message', id: 'a1', parentId: 'u1', message: assistant('First') },
        {
          type: 'compaction',
          id: 'c1',
          parentId: 'a1',
          summary: 'First summary',
          tokensBefore: 1,
          firstKeptEntryId: 'u1',
        },
        { type: 'context_edit', id: 'edit', parentId: 'c1', targetId: 'u1', replacement: { content: 'Edited' } },
        {
          type: 'message',
          id: 'sys2',
          parentId: 'edit',
          message: { role: 'system', content: 'After', sections: { zeta: null, beta: 'three' }, timestamp: 0 },
        },
        {
          type: 'compaction',
          id: 'c2',
          parentId: 'sys2',
          summary: 'Current summary',
          tokensBefore: 2,
          firstKeptEntryId: 'u1',
          systemMessage: { role: 'system', content: 'Snapshot', timestamp: 0 },
        },
        { type: 'message', id: 'a2', parentId: 'c2', message: assistant('Checkpoint') },
        {
          type: 'custom_message',
          id: 'custom',
          parentId: 'a2',
          customType: 'fixture',
          content: 'Durable note',
          display: true,
          timestamp: '2000-01-01T00:00:00.000Z',
        },
        { type: 'message', id: 'other', parentId: 'a1', message: assistant('Other branch') },
      ];
      writeFileSync(
        session,
        [{ type: 'session', version: 3, id: 'fixture', cwd: root }, ...entries]
          .map((row) => JSON.stringify(row) + '\n')
          .join(''),
      );
      const source = (path: string) => pathToFileURL(join(resolve(runtime!), path)).href;
      const oracle = `import {readFileSync} from 'node:fs';import {buildSessionContext} from ${JSON.stringify(source('packages/coding-agent/src/core/session-manager.ts'))};import {convertToLlm} from ${JSON.stringify(source('packages/coding-agent/src/core/messages.ts'))};import {getCurrentSystemMessage} from ${JSON.stringify(source('packages/ai/src/utils/transcript.ts'))};import {getSystemMessageText} from ${JSON.stringify(source('packages/ai/src/utils/text.ts'))};const rows=JSON.parse(readFileSync(0,'utf8'));const view=buildSessionContext(rows,'custom');const messages=convertToLlm(view.messages);const system=getCurrentSystemMessage(messages);process.stdout.write(JSON.stringify({messages,effectiveSystem:system?getSystemMessageText(system):''}));`;
      const expected = JSON.parse(
        execFileSync(
          process.execPath,
          ['--tsconfig-override', join(resolve(runtime!), 'tsconfig.json'), '-e', oracle],
          { input: JSON.stringify(entries), encoding: 'utf8' },
        ),
      );
      const spool = captureSessionSpool('pi', undefined, session, 'custom');
      try {
        expect([...rowsFromFile(spool.messagesPath)]).toEqual(expected.messages);
        expect(JSON.parse(readFileSync(spool.headerPath, 'utf8')).effectiveSystem).toBe(expected.effectiveSystem);
        expect(JSON.stringify(spool).length).toBeLessThan(4096);
      } finally {
        rmSync(spool.directory, { recursive: true, force: true });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  60000,
);
test.skipIf(!runtime)(
  '2000-turn capture above old 256 MiB IPC ceiling saves, syncs and restores incrementally',
  () => {
    const root = temporary();
    try {
      const workspace = join(root, 'workspace');
      mkdirSync(workspace);
      const session = join(root, 'native.jsonl');
      const fd = openSync(session, 'wx', 0o600);
      const payload = '上下文 migration 🌱 '.repeat(4096);
      try {
        writeAll(fd, JSON.stringify({ type: 'session', version: 3, id: 'large-fixture', cwd: workspace }) + '\n');
        let parentId: string | null = null;
        for (let turn = 0; turn < 2000; turn++) {
          const userId = `user-${turn}`,
            assistantId = `assistant-${turn}`;
          writeAll(
            fd,
            JSON.stringify({
              type: 'message',
              id: userId,
              parentId,
              message: { role: 'user', content: `${turn} ${payload}`, timestamp: 0 },
            }) + '\n',
          );
          writeAll(
            fd,
            JSON.stringify({
              type: 'message',
              id: assistantId,
              parentId: userId,
              message: assistant(`${turn} ${payload}`),
            }) + '\n',
          );
          parentId = assistantId;
        }
      } finally {
        closeSync(fd);
      }
      expect(statSync(session).size).toBeGreaterThan(256 * 1024 * 1024);
      const store = new Store(join(root, 'store'));
      const result = save(store, { harness: 'pi', runtime: runtime!, session, workspace, ref: 'long' });
      const image = store.image(result.image);
      expect(image.view.messages.length).toBe(4000);
      const remote = new Store(join(root, 'remote'));
      expect(sync(store, remote, result.image, 'long').transferredBytes).toBeGreaterThan(256 * 1024 * 1024);
      expect(sync(store, remote, result.image, 'long').transferredBytes).toBe(0);
      const recovery = load(remote, result.image, join(root, 'restored'));
      let restoredRows = 0;
      for (const _row of rowsFromFile(recovery.session)) restoredRows++;
      expect(restoredRows).toBe(4001);
      expect(statSync(join(root, 'restored/view.json')).size).toBeGreaterThan(256 * 1024 * 1024);
      expect(store.readRef('long')).toBe(result.image);
      // A second capture reuses every immutable view and native object.
      expect(save(store, { harness: 'pi', runtime: runtime!, session, workspace, ref: 'long' }).image).toBe(
        result.image,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  300000,
);
for (const harness of ['pi', 'dsh'] as const) {
  const selectedRuntime = harness === 'pi' ? runtime : dshRuntime;
  test.skipIf(!selectedRuntime)(
    `10000-round ${harness} native history uses a small disk-spool descriptor`,
    () => {
      const root = temporary();
      try {
        const path = join(root, 'native.jsonl');
        const fd = openSync(path, 'wx', 0o600);
        try {
          const emit = (row: unknown) => writeAll(fd, JSON.stringify(row) + '\n');
          emit(
            harness === 'pi'
              ? { type: 'session', version: 3, id: 'ten-thousand', cwd: root }
              : {
                  type: 'session',
                  version: 4,
                  id: 'ten-thousand',
                  createdAt: 0,
                  cwd: root,
                  isSeeded: false,
                  delegationDepth: 0,
                },
          );
          let seq = 0;
          const event = (type: string, data: unknown, surface = false) =>
            emit({ type, seq: seq++, time: 0, data, ...(surface ? { surfaceOp: 'append' } : {}) });
          let parentId: string | null = null;
          for (let round = 1; round <= 10000; round++) {
            const userId = `u-${round}`,
              assistantId = `a-${round}`;
            if (harness === 'pi') {
              emit({
                type: 'message',
                id: userId,
                parentId,
                message: { role: 'user', content: `Question ${round}`, timestamp: 0 },
              });
              emit({ type: 'message', id: assistantId, parentId: userId, message: assistant(`Answer ${round}`) });
              parentId = assistantId;
            } else {
              event('turn/start', { turn: round });
              event('step/start', { turn: round, step: 1 });
              event(
                'user/message',
                {
                  id: userId,
                  role: 'user',
                  source: { kind: 'user' },
                  content: [{ type: 'text', text: `Question ${round}` }],
                },
                true,
              );
              event(
                'assistant/message',
                {
                  turn: round,
                  step: 1,
                  stream: [],
                  message: {
                    id: assistantId,
                    role: 'assistant',
                    source: { kind: 'model', provider: 'fixture', model: 'fixture' },
                    content: [{ type: 'text', text: `Answer ${round}` }],
                  },
                },
                true,
              );
              event('step/end', { turn: round, step: 1 });
              event('turn/end', { turn: round, reason: { kind: 'completed' } });
            }
          }
        } finally {
          closeSync(fd);
        }
        const spool = captureSessionSpool(harness, selectedRuntime!, path);
        try {
          expect(Buffer.byteLength(JSON.stringify(spool))).toBeLessThan(4096);
          let messages = 0;
          for (const _message of rowsFromFile(spool.messagesPath)) messages++;
          expect(messages).toBe(20000);
          expect(spool.memory.index).toBe('disk-backed');
        } finally {
          rmSync(spool.directory, { recursive: true, force: true });
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    },
    120000,
  );
}
test.skipIf(!dshRuntime)(
  'DSH disk-backed retained PTC and retry data preserve relationship validation',
  () => {
    const root = temporary();
    try {
      const path = join(root, 'native.jsonl');
      const rows: any[] = [
        {
          type: 'session',
          version: 4,
          id: 'retained-data',
          createdAt: 0,
          cwd: root,
          isSeeded: false,
          delegationDepth: 0,
        },
      ];
      let seq = 0;
      const event = (type: string, data: unknown) => rows.push({ type, seq: seq++, time: 0, data });
      for (let round = 1; round <= 3; round++) {
        event('turn/start', { turn: round });
        event('step/start', { turn: round, step: 1 });
        event('request/header', { header: { config: { provider: 'fixture', model: 'fixture' } }, reason: 'initial' });
        const retry = {
          turn: round,
          step: 1,
          provider: 'fixture',
          policyKey: 'fixture',
          retryId: `retry-${round}`,
          retry: 1,
        };
        event('llm/retry', retry);
        event('llm/retry-started', retry);
        const call = {
          subCallId: `child-${round}`,
          rootCallId: `root-${round}`,
          parentCallId: `root-${round}`,
          name: 'fixture',
          arguments: { large: 'x'.repeat(65536) },
        };
        event('tool/ptc-dispatch-start', call);
        event('tool/ptc-dispatch', structuredClone(call));
        event('step/end', { turn: round, step: 1 });
        event('turn/end', { turn: round, reason: { kind: 'completed' } });
      }
      const write = () => writeFileSync(path, rows.map((row) => JSON.stringify(row) + '\n').join(''));
      write();
      const spool = captureSessionSpool('dsh', undefined, path);
      rmSync(spool.directory, { recursive: true, force: true });
      const dispatch = rows.findLast((row) => row.type === 'tool/ptc-dispatch');
      dispatch.data.arguments.large = 'changed';
      write();
      expect(() => captureSessionSpool('dsh', undefined, path)).toThrow('PTC dispatch does not match its start');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  60000,
);
test.skipIf(!dshRuntime)(
  'DSH streamed admission matches Session.create on malformed request and message state',
  () => {
    const root = temporary();
    try {
      const path = join(root, 'native.jsonl');
      const changes: string[] = [];
      const native = [
        ...convertSessionRows(
          {},
          [{ role: 'user', content: 'Question' }, assistant('Done')],
          {},
          'dsh',
          root,
          'admission',
          changes,
        ),
      ];
      native.splice(3, 0, {
        type: 'request/header',
        seq: 0,
        time: 0,
        data: {
          header: {
            config: { provider: 'fixture', model: 'fixture', reasoningEffort: 'low' },
            adapterDefaults: { reasoningEffort: true },
          },
          reason: 'initial',
          startsSeries: true,
        },
      });
      native.slice(1).forEach((row, index) => (row.seq = index));
      const source = (file: string) => pathToFileURL(join(resolve(dshRuntime!), file)).href;
      const oracle = `import {readFileSync} from 'node:fs';import {SessionLogScanner} from ${JSON.stringify(source('packages/session/session-persistence-jsonl/src/format.ts'))};import {Session} from ${JSON.stringify(source('packages/core/session/src/index.ts'))};const input=readFileSync(0);const cut=input.indexOf(10)+1;try{const scanner=new SessionLogScanner(input.subarray(0,cut),'strict');scanner.write(input.subarray(cut));const scan=scanner.finish();Session.create(JSON.parse(input.subarray(0,cut).toString()).id,scan.events,scan.meta,scan.inheritedEventCount);process.stdout.write('accepted')}catch{process.stdout.write('rejected')}`;
      const original = (input: string) =>
        execFileSync(
          process.execPath,
          ['--tsconfig-override', join(resolve(dshRuntime!), 'tsconfig.json'), '-e', oracle],
          { input, encoding: 'utf8' },
        );
      const encode = (rows: RecordValue[]) => rows.map((row) => JSON.stringify(row) + '\n').join('');
      const valid = encode(native);
      expect(original(valid)).toBe('accepted');
      writeFileSync(path, valid);
      const spool = captureSessionSpool('dsh', undefined, path);
      rmSync(spool.directory, { recursive: true, force: true });
      const mutations: ((rows: any[]) => void)[] = [
        (rows) => delete rows.find((row) => row.type === 'request/header').data.reason,
        (rows) => (rows.find((row) => row.type === 'request/header').data.reason = ['initial']),
        (rows) => (rows.find((row) => row.type === 'request/header').data.startsSeries = false),
        (rows) => (rows.find((row) => row.type === 'request/header').data.header.config.provider = ''),
        (rows) => (rows.find((row) => row.type === 'request/header').data.header.config.reasoningEffort = 1),
        (rows) => (rows.find((row) => row.type === 'request/header').data.header.adapterDefaults = { maxTokens: true }),
        (rows) => delete rows.find((row) => row.type === 'assistant/message').data.stream,
        (rows) => delete rows.find((row) => row.type === 'assistant/message').data.message.source.provider,
        (rows) => (rows.find((row) => row.type === 'user/message').data.content = {}),
        (rows) => (rows[0].cwd = 'relative/workspace'),
      ];
      for (const mutate of mutations) {
        const rows = structuredClone(native);
        mutate(rows);
        const input = encode(rows);
        expect(original(input)).toBe('rejected');
        writeFileSync(path, input);
        expect(() => captureSessionSpool('dsh', undefined, path)).toThrow();
      }
      const negativeZero = valid.replace('"time":0', '"time":-0');
      expect(original(negativeZero)).toBe('rejected');
      writeFileSync(path, negativeZero);
      expect(() => captureSessionSpool('dsh', undefined, path)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  60_000,
);

test('source file identity checks reject concurrent writes during a streaming read', () => {
  const root = temporary();
  try {
    const path = join(root, 'changing');
    writeFileSync(path, Buffer.alloc(128 * 1024));
    const chunks = fileBuffers(path);
    chunks.next();
    writeFileSync(path, Buffer.alloc(128 * 1024, 1));
    expect(() => [...chunks]).toThrow('changed');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
