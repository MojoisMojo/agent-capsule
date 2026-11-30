# Repairing one project across three harnesses

A slug formatter has two independent defects. Its core function preserves uppercase characters and its formatting helper emits one separator per whitespace character. This fixture exercises a staged fix, an unstaged fix, a new untracked regression test and two successive session captures.

| Leg | Codex CLI → Pi → DSH | DSH → Pi → Codex CLI |
| --- | --- | --- |
| Investigate and stage | Codex searches the project, reads the core implementation, applies a native patch and stages the file | DSH discovers the same symbols and repairs the core with its file and shell tools |
| Finish the implementation | Pi restores the first checkpoint, fixes the helper, writes a new test and runs the suite | Pi restores the DSH checkpoint and completes the same work |
| Verify and close | DSH restores the **second** checkpoint and executes the tests and both Git diff checks | The official Codex CLI restores the second checkpoint and runs the final checks with its native shell |

The coordinator checks what the harness actually sent to its provider. The final request must contain both earlier task turns. Each native call must match the schema advertised on that request and have a successful native result. The fixture independently checks its public functions against boundary cases after each repair. At the final handoff, the staged diff, unstaged diff, new test file and porcelain status must all match the preceding workspace.

The captured middle session creates a new image with the first checkpoint as its parent. The two transfers use the Agent Capsule CLI with external network access disabled. All six native host processes and every generated shell command run within srt. Replay serves deterministic responses on loopback. Live uses the authorized provider from a separate coordinator outside the workers. The provider credential stays in the coordinator.

## Reproduction

Prepare the pinned Pi and DSH checkouts with dependencies installed and the official Codex 0.135.0 executable. Source and platform archive hashes in the result identify the exact artifacts. The coordinator defaults the archive paths to `launcher.tgz` and `darwin.tgz` beside the executable. Override those with `CAPSULE_CODEX_LAUNCHER_TARBALL` and `CAPSULE_CODEX_PLATFORM_TARBALL` if the archives are stored separately.

```sh
bun benchmark/relay/run.ts replay "$PRIVATE_OUTPUT" "$PI_SOURCE" "$DSH_SOURCE" "$CODEX_BINARY"
bun benchmark/relay/run.ts live "$PRIVATE_OUTPUT" "$PI_SOURCE" "$DSH_SOURCE" "$CODEX_BINARY"
```

The Live coordinator reads `CAPSULE_API_KEY` from its environment. Both modes retain all runs under `PRIVATE_OUTPUT`, including failed investigations. Each attempt records the source hashes, runtime and npm package fingerprints, Git snapshots, native tool and request counts, sandbox policy digests, and raw HTTP and command logs. [Replay evidence](../../benchmark/capabilities/relay-replay.json) · [Live evidence](../../benchmark/capabilities/relay-live.json)
