import type {Harness} from './catalog.ts';
import type {HostIntegration} from './integration-types.ts';
import {antigravityIntegration} from './antigravity/integration.ts';
import {claudeIntegration} from './claude/integration.ts';
import {codexIntegration} from './codex/integration.ts';
import {dshIntegration} from './dsh/integration.ts';
import {piIntegration} from './pi/integration.ts';

// Keep installers out of the capture/restore registry and its workers.
export const hostIntegrations={
  pi:piIntegration,dsh:dshIntegration,codex:codexIntegration,claude:claudeIntegration,antigravity:antigravityIntegration,
} satisfies Record<Harness,HostIntegration>;
