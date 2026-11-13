// Runs in the selected harness's module-resolution environment. Capture never infers.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [runtime, harness, path, leafId] = process.argv.slice(2);
const source = (file: string) => import(pathToFileURL(join(runtime, file)).href);
globalThis.fetch = Object.assign(() => { throw new Error('Network access is disabled during capture'); }, { preconnect: () => {} });
const bytes = readFileSync(path);
const native = (path.endsWith('.zstd') ? Buffer.from(Bun.zstdDecompressSync(bytes)) : bytes).toString('utf8');
if (!native.endsWith('\n')) throw new Error('Session has an incomplete trailing record, flush before capture');
const rows = native.trimEnd().split('\n').map(line => JSON.parse(line));
const header = rows[0];
const notes: string[] = [];
let context;
let model;
let harnessVersion;
if (harness === 'pi') {
  if (header.type !== 'session' || header.version !== 3) throw new Error('Pi capture requires native session format v3');
  const { buildSessionContext } = await source('packages/coding-agent/src/core/session-manager.ts');
  const { convertToLlm } = await source('packages/coding-agent/src/core/messages.ts');
  const { getCurrentSystemMessage } = await source('packages/ai/src/utils/transcript.ts');
  const { getSystemMessageText } = await source('packages/ai/src/utils/text.ts');
  if (leafId && !rows.slice(1).some(row => row.id === leafId)) throw new Error('Selected Pi leaf does not exist');
  const view = buildSessionContext(rows.slice(1), leafId);
  const conversation = view.messages.filter((message: { role: string }) => ['user', 'assistant', 'toolResult'].includes(message.role));
  const last = conversation.at(-1);
  if (last && (last.role !== 'assistant' || last.content.some((block: { type: string }) => block.type === 'toolCall'))) {
    throw new Error('Pi session is between turn checkpoints, retry after the turn completes');
  }
  const projectedMessages = convertToLlm(view.messages);
  const system = getCurrentSystemMessage(projectedMessages);
  context = { messages: projectedMessages, effectiveSystem: system ? getSystemMessageText(system) : '' };
  model = { ...(view.model ?? {}), thinkingLevel: view.thinkingLevel };
  harnessVersion = JSON.parse(readFileSync(join(runtime, 'packages/coding-agent/package.json'), 'utf8')).version;
  notes.push('Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.');
} else if (harness === 'dsh') {
  if (leafId) throw new Error('Explicit leaf selection applies to Pi sessions');
  if (header.type !== 'session' || header.version !== 4) throw new Error('DSH capture requires native session format v4');
  const { SessionLogScanner } = await source('packages/session/session-persistence-jsonl/src/format.ts');
  const { Session } = await source('packages/core/session/src/index.ts');
  const { toPiContext } = await source('packages/llm/llm-pi-ai/src/context.ts');
  const headerEnd = Buffer.from(native).indexOf(10);
  const scanner = new SessionLogScanner(Buffer.from(native).subarray(0, headerEnd + 1), 'strict');
  scanner.write(Buffer.from(native).subarray(headerEnd + 1));
  const scan = scanner.finish();
  const boundary = scan.events.findLast((event: { type: string }) => event.type === 'turn/start' || event.type === 'turn/end');
  if (boundary?.type === 'turn/start') throw new Error('DSH session is between turn checkpoints, retry after flush');
  const session = Session.create(header.id, scan.events, scan.meta, scan.inheritedEventCount);
  const request = session.requestHeader() ?? { config: { provider: 'import', model: 'import' } };
  model = request.config;
  context = toPiContext({ ...request.config, messages: session.deriveMessages(), tools: request.tools, toolHistory: session.toolHistory() }, undefined,
    (reason: string) => notes.push(reason), session.requestContext()?.systemPromptUpdate === 'in-history');
  harnessVersion = JSON.parse(readFileSync(join(runtime, 'packages/core/session/package.json'), 'utf8')).version;
} else throw new Error('Unknown harness');
if (context.messages.some((message: { role: string; content: unknown }) => message.content === undefined)) {
  throw new Error('Projected message lacks content');
}
process.stdout.write(JSON.stringify({ harness, harnessVersion, native, context, model, notes, ...leafId ? { leafId } : {} }));
