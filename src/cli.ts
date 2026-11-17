#!/usr/bin/env bun
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { statSync } from 'node:fs';
import { Store, sync } from './store.ts';
import { save, load, fork, type SaveOptions } from './image.ts';
import type { Harness } from './types.ts';
import { scrubText } from './paths.ts';
import { planWorkspace } from './plan.ts';

const help = `Agent Go — deterministic agent migration

agent-go plan --workspace DIR [--resources DIR] [--large-file-bytes N]
agent-go save --harness pi|dsh --runtime SOURCE --session FILE --workspace DIR --store DIR [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID]
agent-go load IMAGE --store DIR --into DIR [--target pi|dsh]
agent-go fork IMAGE --store DIR [--ref NAME]
agent-go sync IMAGE --store DIR --to STORE [--ref NAME]
agent-go sync --harness pi|dsh --runtime SOURCE --session FILE --workspace DIR --store DIR --to STORE [--resources DIR] [--ref NAME] [--watch] [--interval MS]
agent-go migrate --harness pi|dsh --runtime SOURCE --session FILE --workspace DIR --store DIR --to STORE --into DIR [--target pi|dsh]
agent-go inspect IMAGE --store DIR

save, load, fork, sync and migrate run without model calls.
SOURCE is an installed upstream source checkout. load writes recovery.json with the native resume path.
The agenti command remains available as a compatibility alias.
`;

try {
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean' }, watch: { type: 'boolean' } };
  for (const key of ['harness', 'runtime', 'session', 'workspace', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes']) {
    options[key] = { type: 'string' };
  }
  const { values, positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options });
  const [command, argument] = positionals;
  if (!command || values.help) { console.log(help); process.exit(0); }
  const required = (name: string): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value) throw new Error(`Missing --${name}`);
    return value;
  };
  const optional = (name: string) => typeof values[name] === 'string' ? values[name] as string : undefined;
  const harness = (name: string): Harness | undefined => {
    const value = optional(name);
    if (value !== undefined && value !== 'pi' && value !== 'dsh') throw new Error(`Invalid --${name}`);
    return value;
  };
  const image = () => { if (!argument) throw new Error('Image or ref is required'); return argument; };
  if (command === 'plan') {
    console.log(JSON.stringify(planWorkspace({ workspace: required('workspace'), resources: optional('resources'),
      ...(optional('large-file-bytes') ? {largeFileBytes: Number(optional('large-file-bytes'))} : {}) }), null, 2));
    process.exit(0);
  }
  const store = new Store(required('store'));
  const capture = (): SaveOptions => {
    const selectedHarness = harness('harness');
    if (!selectedHarness) throw new Error('Missing --harness');
    return {
      harness: selectedHarness, runtime: required('runtime'), session: resolve(required('session')),
      workspace: required('workspace'), resources: optional('resources'), ref: optional('ref'),
      parent: optional('parent'), view: optional('view'), leaf: optional('leaf'),
    };
  };
  let result: unknown;
  switch (command) {
    case 'save': result = save(store, capture()); break;
    case 'load': result = load(store, image(), required('into'), harness('target')); break;
    case 'fork': result = fork(store, image(), optional('ref')); break;
    case 'sync': {
      const target = new Store(required('to'));
      const captureOptions = optional('session') ? { ...capture(), ref: optional('ref') ?? 'latest' } : undefined;
      const imageOrRef = captureOptions ? captureOptions.ref : image();
      const ref = captureOptions?.ref ?? optional('ref');
      let lastCheckpoint: string | undefined;
      const synchronize = () => {
        if (captureOptions) {
          const state = statSync(captureOptions.session, { bigint: true });
          const checkpoint = `${state.size}:${state.mtimeNs}`;
          if (!values.watch || checkpoint !== lastCheckpoint) {
            save(store, captureOptions);
            lastCheckpoint = checkpoint;
          }
        }
        return sync(store, target, imageOrRef!, ref);
      };
      if (!values.watch) { result = synchronize(); break; }
      const interval = Number(optional('interval') ?? 1000);
      if (!Number.isFinite(interval) || interval < 100) throw new Error('--interval must be at least 100 milliseconds');
      const controller = new AbortController();
      const stop = () => controller.abort();
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      let previous: string | undefined;
      try {
        while (!controller.signal.aborted) {
          try {
            const update = synchronize();
            if (update.image !== previous) console.log(JSON.stringify(update));
            previous = update.image;
          } catch (error) {
            console.error(JSON.stringify({ retrying: true, error: error instanceof Error ? error.message : String(error) }));
          }
          try { await setTimeout(interval, undefined, { signal: controller.signal }); }
          catch (error) { if (!controller.signal.aborted) throw error; }
        }
      } finally {
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
      }
      process.exit(0);
    }
    case 'migrate': {
      const target = new Store(required('to'));
      const into = required('into');
      const saved = save(store, capture());
      const transfer = sync(store, target, saved.image, optional('ref'));
      result = { ...transfer, restored: load(target, saved.image, into, harness('target')) };
      break;
    }
    case 'inspect': result = store.image(store.resolve(image())); break;
    default: throw new Error(`Unknown command ${command}`);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const detail = scrubText(error instanceof Error ? error.message : String(error)).text;
  console.error(JSON.stringify({ error: detail }));
  process.exitCode = 1;
}
