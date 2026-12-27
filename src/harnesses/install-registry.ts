import type {Harness} from './catalog.ts';
import type {HostIntegration} from './integration-types.ts';
import {antigravityIntegration} from './antigravity/integration.ts';
import {claudeIntegration} from './claude/integration.ts';
import {codexIntegration} from './codex/integration.ts';
import {dshIntegration} from './dsh/integration.ts';
import {piIntegration} from './pi/integration.ts';
import {piRoamIntegration} from './pi-roam/integration.ts';
import {t3codeIntegration} from './t3code/integration.ts';

// Keep installers out of the capture/restore registry and its workers.
export const hostIntegrations={
  t3code:t3codeIntegration,
  pi:piIntegration,dsh:dshIntegration,codex:codexIntegration,claude:claudeIntegration,antigravity:antigravityIntegration,
  'pi-roam':piRoamIntegration,
} satisfies Partial<Record<Harness,HostIntegration>>;
export const installableHarnesses=Object.keys(hostIntegrations) as (keyof typeof hostIntegrations)[];
