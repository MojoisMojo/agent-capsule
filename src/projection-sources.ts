// These are the sole upstream APIs used to project a persisted session.
// The release builder and the optional checkout-backed diagnostic use this same list.
// Repository names and revisions live in runtime-pins.json so local builds and
// GitHub Actions cannot drift from each other.
import runtimePins from '../runtime-pins.json' with { type: 'json' };

export const projectionSources = {
  pi: {
    revision: runtimePins.pi.revision,
    manifest: 'packages/coding-agent/package.json',
    modules: {
      'packages/coding-agent/src/core/session-manager.ts': ['projectContextEntry'],
      'packages/coding-agent/src/core/messages.ts': ['convertToLlm'],
      'packages/ai/src/utils/transcript.ts': ['getCurrentSystemMessage'],
      'packages/ai/src/utils/text.ts': ['getSystemMessageText'],
    },
  },
  dsh: {
    revision: runtimePins.dsh.revision,
    manifest: 'packages/core/session/package.json',
    modules: {
      'packages/session/session-format-v3-to-v4/src/index.ts': ['releasedV4SessionFormatCodec', 'restoreReleasedV4Artifact'],
      'packages/core/session/src/index.ts': ['KNOWN_SESSION_EVENT_TYPES', 'adoptSessionEvent', 'foldRequestHeader'],
      'packages/util/values/src/index.ts': ['isJsonValue'],
      'packages/core/session/src/surface.ts': ['SurfaceManager'],
      'packages/llm/llm-pi-ai/src/context.ts': ['toPiContext'],
    },
  },
} as const;
