# Workspace policy and verified rebuilds

Capsule records path decisions in a versioned policy manifest. The manifest travels with the capsule and supplies the recovery contract.

The v1 manifest records disk allocation at capture time. A named checkpoint retains that sample while its path decisions, logical sizes, and recovery contract stay identical. Filesystems can allocate extents after close. Run `cap plan` for the current logical and allocated byte counts, including sparse files.

On macOS the package includes a small universal executable that walks directory metadata for repeated checkpoints. It reads names, file identities, timestamps, modes and sizes. Unsupported trees use the ordinary capture path, and installations without the executable retain the TypeScript observer. Maintainers can reproduce the binary on macOS with `sh scripts/build-workspace-stat.sh`.

## Local environments and symbolic links

A full pack skips untracked environment and build directories at any depth: `.venv`, `venv`, `node_modules`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.tox`, `.next`, `.nuxt`, `dist`, `build` and `target`. This also works outside Git. Tracked files under those directories remain eligible for capture, along with their parents. Pass `--include-ephemeral` to disable the built-in cache exclusion. Git ignore rules, credentials and explicit workspace policy still apply. The workspace tree excludes `.git`; full repository capture stores its Git state separately.

An external symbolic link is omitted by default, including links that escape through another link. Capture records its relative path in `report.skippedExternalSymlinks`; the workspace policy manifest records the same decision. A pruned cache directory is never opened just to list its contents or links. Its allocation is marked incomplete. Use `--strict-symlinks` to stop if a selected link points outside. Restore continues to reject an archive that contains an escaping link.

## Configuration

`.capsuleignore` (with legacy `.agentgoignore` honored as fallback) is a line-based omit list. Blank lines and lines beginning with `#` are ignored. A leading `!` declares keep. `.capsule-policy.json` (with legacy `.agentgo-policy.json` honored as fallback) adds the four actions and their metadata.

```json
{
  "version": 1,
  "rules": [
    {"pattern": "notes/local.md", "action": "keep"},
    {
      "pattern": "cache/",
      "action": "rebuild",
      "reason": "Generated from the kept source and lock file",
      "rebuild": {
        "id": "compile-cache",
        "argv": ["bun", "--no-env-file", "build.mjs"],
        "cwd": ".",
        "locks": [{"path": "project.lock"}],
        "outputs": [{"path": "cache/generated.bin"}]
      }
    },
    {
      "pattern": "assets/model.bin",
      "action": "reference",
      "reference": {
        "missing": "defer",
        "source": "https://assets.example.invalid/model.bin"
      }
    },
    {"pattern": "run/", "action": "omit"}
  ]
}
```

Paths use relative POSIX syntax. `*` matches within one path segment, `?` matches one character, and `**` matches across segments. A pattern containing `/` starts at the workspace root. A basename pattern matches a segment at any depth. A trailing `/` selects that directory and its descendants. Matching is case-sensitive. Ignore rules are loaded first, JSON rules afterward, and the last matching rule decides a path.

Explicit keep can select files excluded by Git selection or cache defaults. A keep/rebuild/reference descendant causes traversal into a default-excluded parent. An explicit omitted/rebuild/reference directory followed by a nested keep rule is rejected, and the configuration can keep the parent while classifying its children. Credential files and `.git` retain their protected handling.

## Actions

| Action | Capture | Recovery |
| --- | --- | --- |
| `keep` | Content enters the image CAS | The selected state is restored |
| `rebuild` | The physical cache is omitted, lock and expected-output hashes are recorded | An explicit sandbox rebuild verifies the declared outputs |
| `reference` | Expected path, size, SHA-256 and missing behavior are recorded | Available content can be verified against the fingerprint |
| `omit` | The decision and allocation are recorded | The transient path stays omitted |

Capture records rule file, rule number, matching pattern and reason. Logical bytes and allocated bytes are separate. Sparse holes contribute logical size while physical allocation comes from filesystem block counts. Directory entries describe their subtree allocation, and totals use non-overlapping paths.

Policy applies to the workspace root. Resources follow resource-specific selection. Inaccessible omitted directory allocation is marked `allocationIncomplete`, with byte totals covering the measured portion.

Reference fingerprints are computed through bounded reads and source descriptor checks. A declared size or SHA-256 is checked against source content. `missing: "error"` requires the asset at verification time. `missing: "defer"` records a deferred reference when it is absent. Reference rules apply to regular-file leaves.

## Rebuild contract

Rebuild declarations contain an argument vector, a workspace-relative working directory, kept lock files, expected outputs and the omitted paths owned by the contract. Capture fills each lock and output with its source SHA-256 and byte count. Locks sit outside the omitted cache. Outputs belong to the declared rebuild paths.

Loading writes the recovery contract. Explicit rebuild execution uses srt with the workspace read scope, a write allowlist for the declared cache paths, a credential-free environment and denied network. The executor checks locks before and after the command, then checks output sizes and hashes. An atomic `rebuild-verification.json` records verified or failed status.

The recovery descriptor exposes `policyManifest`, pointing to `policy-manifest.json`. The CLI executor accepts the descriptor and explicit sandbox authorization. Commands are passed as argv. A shell interpreter can appear only as a declared executable and arguments.

```sh
cap rebuild --recovery /path/to/restored/recovery.json --sandbox
```

## Verification

Policy regression checks cover explicit overrides, protected paths, sparse allocation, path containment, reference offline behavior and manifest validation. The rebuild fixture generates a 32 MiB cache inside srt, omits it from the receiving workspace, rebuilds it under the captured contract, and verifies its SHA-256. Changed-lock and incorrect-output fixtures fail their contract.
