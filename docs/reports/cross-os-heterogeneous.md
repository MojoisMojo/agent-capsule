# Continue a conversation across operating systems and harnesses

The source is a real macOS x64 or Linux x64 machine. A session saved in Pi, DeepSeek Harness or Codex CLI travels to the other OS through the Agent Go Registry, OpenSSH or a portable bundle. The receiver resumes the checkpoint with a different harness and writes a new file using that harness's own tool.

## What each run measures

The source harness completes one conversation turn, saves a base image, appends two turns and saves a second image. The workspace includes a 1 MiB deterministic binary payload, a CRLF file with Unicode text, a relative symlink, executable permissions and an excluded credential fixture. Pi and DSH use their installed Agent Go command to save. Codex runs the official CLI and Agent Go reads its completed rollout in an isolated fixture home.

A Registry transfer pushes and pulls both checkpoints through a live HTTP endpoint, then repeats the transfer. SSH uses the product's bidirectional framed pipe and also exercises the remote load operation. A bundle transfer sends a full archive and a base-relative patch. Each source/transport combination has an independent destination store. The two eligible target harnesses open separate recovery directories from the resulting image. Together, three source harnesses, two physical directions and three transports yield 18 transfers and 36 target continuations.

The target starts through the installed Pi or DSH plugin, or through the official Codex `exec resume` entry point with a recovery-specific `CODEX_HOME`. The first actual HTTP request must contain the three source user messages, the continuation request, the new working directory, both platform names and the source-to-target harness handoff. The fixture provider answers with a target-native `write` or `apply_patch` operation. The harness executes it under srt. Its next HTTP request must return the matching tool result. The target file, directory mode, relative link, CRLF bytes, basename case and binary content are checked on disk.

## Read the measurements

| Source OS | Target OS | Target harness choices per source | Network transfers | Native continuations |
| --- | --- | --- | ---: | ---: |
| macOS x64 | Linux x64 | Pi → DSH or Codex, DSH → Pi or Codex, Codex → Pi or DSH | 9 | 18 |
| Linux x64 | macOS x64 | Pi → DSH or Codex, DSH → Pi or Codex, Codex → Pi or DSH | 9 | 18 |

All 36 continuations passed with the same Agent Go 1.0.0 package on both hosts. Initial transfers sent 1,060,885–1,097,999 object bytes. The two-turn increment sent 8,719–30,534 bytes. Repeating the Registry or SSH transfer sent zero object bytes. macOS resolved an alternate-case spelling of the instruction file and Linux required its exact spelling. Both preserved the stored filename.

The continuation provider sends deterministic scripted HTTP responses. The provider receives zero inference requests during the migration commands. Each continuation has two requests, one to dispatch the native writer and one carrying its result. The report records exact-case behavior separately from the target volume's case-insensitive lookup behavior.

A separate installed-plugin experiment on each OS runs `/go save`, `/go distill`, `/go inspect`, `/go diff`, `/go audit-share` and `/go load --attach`. The first request in the receiving session contains the captured skill description discovered through the target's default project roots. The student draft retains its bytes and the private mentor draft has no destination file. Pi uses a trusted fixture project, and both hosts use fresh, isolated installation directories.

The structured report binds each wire transcript, tool result, sandbox policy and transfer receipt to its digest, pins the platform-specific Codex executable, and records the shipped package and source bytes checked on both machines. The checker requires each unequal source/target pair for each transport and direction. [Cross-OS evidence](../../benchmark/capabilities/heterogeneous-os.json) · [Capability matrix](../MIGRATION-MATRIX.md)
