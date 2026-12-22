import {t3codeAdapter} from './t3code/adapter.ts';
import {antigravityAdapter} from './antigravity/adapter.ts';
import {claudeAdapter} from './claude/adapter.ts';
import {codexAdapter} from './codex/adapter.ts';
import {dshAdapter} from './dsh/adapter.ts';
import {piRoamAdapter} from './pi-roam/adapter.ts';
import {piAdapter} from './pi/adapter.ts';
import {isHarness,requireReceiver,type Harness} from './catalog.ts';
import type {HarnessAdapter} from './types.ts';

const adapters = {'pi-roam':piRoamAdapter,pi:piAdapter,dsh:dshAdapter,codex:codexAdapter,claude:claudeAdapter,antigravity:antigravityAdapter,t3code:t3codeAdapter} satisfies {[H in Harness]:HarnessAdapter<H>};

export function getHarnessAdapter<H extends Harness>(host:H):(typeof adapters)[H] {
  if(!isHarness(host))throw new Error('Unknown source harness');
  return adapters[host];
}
export function getReceiver(host:Harness,source?:Harness) {
  requireReceiver(host);
  return adapters[host==='t3code'?t3codeAdapter.receiver.via(source):host].receiver;
}
export {registeredHarnesses,restorableHarnesses,requireReceiver} from './catalog.ts';
export type {HarnessAdapter,NativeReceiver} from './types.ts';
