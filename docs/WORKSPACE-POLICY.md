# Workspace Policy & Verified Rebuilds

A full capture without path overrides carries a versioned policy manifest (`policy-manifest.json`) that records how each path in your workspace was classified—kept, omitted, referenced externally, or marked for deterministic sandbox rebuild—along with the recovery contract needed on the receiving machine.

Capture records physical disk allocation at snapshot time and reuses that sample on later named checkpoints as long as path rules, logical sizes, and the recovery contract haven’t changed. Because filesystems can flush delayed extents after `close()`, run `cap plan` whenever you want a live readout of logical vs. allocated bytes (including sparse files).

On macOS, Capsule ships a compact universal helper binary (`sh scripts/build-workspace-stat.sh` reproduces it from source) that scans directory metadata—names, device/inode pairs, timestamps, modes, and sizes—for fast incremental checkpoints, falling back automatically to the TypeScript walker on other platforms or unsupported filesystem trees.

## Choosing what to save

`cap save` chooses `git` at a Git project root and `used` elsewhere. Multiple sessions from one workspace share a single snapshot. The ordered collection points to an ordinary v1 image for each session.

| Mode | Contents |
| --- | --- |
| `none` | An empty workspace tree without Git history. Available project skills may travel separately as resources. |
| `skills` or `skeleton` | Project instructions and skills, including `AGENTS.md`, `CLAUDE.md`, `skills/` and harness skill directories. |
| `used` | Everything in `skills` plus existing workspace files identified in the selected sessions’ tool calls. |
| `git` | Filtered working files, the checked-out branch or detached HEAD, reachable history, staged and unstaged changes, and eligible untracked files. |
| `full` | Filtered project files and the full Git metadata snapshot when present. Reserve this mode for private backups. |

Repeat `-I <path>` or `-X <path>` to include or exclude project-relative files and directories. Exclusions take precedence. Protected paths and project policy still apply. File discovery in `used` recognizes explicit tool arguments, patch headers and simple command arguments. Use `-I` for paths computed by scripts or shell expansions.

In `git` mode Capsule bundles the merge base with the tracking branch separately from the commits unique to HEAD. If there is no tracking branch it tries the default remote branch. Without a usable base it carries the reachable history in one bundle. This makes an offline restore possible and can make the first archive large. The filtered tree supplies working file contents, including unstaged changes. Capsule records both diffs and applies the staged diff to reconstruct the index.

The portable Git snapshot omits local Git configuration, credentials, signing settings, hooks and reflogs. **Commit authors, messages and historical file contents remain in Git objects.** Excluding a path from the current workspace cannot erase it from history. Choose `skills`, `used` or `none` to leave Git history out. Review the retained conversation before sharing.

Use `cap load review pi -d ./review-copy` to recreate a Git snapshot in a new directory. Binding sessions to an existing project keeps its files in place. Capsule rejects dirty Git worktrees and incompatible branches or commits. Use a new directory to restore saved working changes.

## Default Exclusions & Symlinks

Out of the box, `pack` / `save` skips untracked local environments and build outputs at any directory depth—even outside a Git repository:

`.venv`, `venv`, `node_modules`, `__pycache__`, `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.tox`, `.next`, `.nuxt`, `dist`, `build`, `target`

Files inside those directories that *are* tracked by Git are still captured along with their parent folders. Pass `--include-ephemeral` if you explicitly want untracked build or environment folders included (`.capsuleignore`, credential redaction, and `.capsule-policy.json` rules still apply). `.git` is always omitted from the workspace file tree because full repository captures snapshot Git state in a dedicated plane.

Symbolic links pointing outside the workspace root—including chains that escape through an intermediate link—are skipped by default and listed under `report.skippedExternalSymlinks` as well as in the policy manifest. Pruned cache directories aren’t traversed just to inventory internal symlinks (their entries carry `allocationIncomplete`). Pass `--strict-symlinks` during capture to abort on the first escaping symlink; on restore, Capsule always rejects any archive containing an escaping link.

## Configuring `.capsuleignore` and `.capsule-policy.json`

Use `.capsuleignore` for quick `.gitignore`-style rules (blank lines and `#` comments are ignored; prefix a pattern with `!` to force `keep`), or add `.capsule-policy.json` when you need `rebuild` and `reference` contracts alongside `keep` and `omit`:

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

### Pattern Matching & Precedence

- Patterns use case-sensitive relative POSIX paths: `*` matches within a path segment, `?` matches a single character, and `**` spans across directories.
- A pattern containing `/` anchors at the workspace root; a bare name matches at any depth; a trailing `/` targets a directory and everything beneath it.
- `.capsuleignore` loads first and `.capsule-policy.json` loads second—the **last matching rule wins**.
- An explicit `keep`, `rebuild`, or `reference` rule on a nested path will traverse into a parent folder that would otherwise have been skipped by default cache exclusions. However, declaring an ancestor directory `omit`, `rebuild`, or `reference` and then trying to `keep` a child inside it is rejected—keep the parent directory instead and classify its children individually. Protected credential files and `.git` cannot be overridden.

## Policy Actions

| Action | At Capture Time | On Restore |
| --- | --- | --- |
| `keep` | File chunks are stored in the content-addressed store (CAS). | Restored into the target workspace. |
| `rebuild` | Cache bytes are omitted; lockfile and expected-output SHA-256 digests are recorded. | Re-created on demand inside `srt` and verified against the recorded digests. |
| `reference` | Expected path, byte size, SHA-256, and `missing` policy are recorded without bundling bytes. | Verified against the recorded fingerprint when present on the target machine. |
| `omit` | Decision and disk allocation are logged; file bytes are skipped. | Left out of the restored workspace. |

Each manifest entry records which rule file, rule index, pattern, and reason matched, tracking logical bytes (including sparse holes) separately from physical filesystem block allocation without double-counting overlapping directory subtrees. Policy rules govern the workspace root, whereas `--resources` directories follow resource selection rules.

`reference` rules apply to regular files and hash their source bytes via bounded descriptor reads: `"missing": "error"` requires the file to exist when verified, whereas `"missing": "defer"` records a deferred check if the external asset hasn’t been downloaded yet.

## Sandboxed Rebuild Contract

A `rebuild` rule specifies an `argv` array (never a raw shell string—if you need a shell, declare the interpreter binary and arguments explicitly), a workspace-relative `cwd`, kept `locks` outside the omitted cache, and expected `outputs` inside the cache. At capture time, Capsule records the byte length and SHA-256 of every lockfile and expected output.

Restoring a capsule writes the contract into `recovery.json` (`policyManifest` points to `policy-manifest.json`) without running any build code automatically. When you explicitly authorize a rebuild:

```sh
cap rebuild --recovery /path/to/restored/recovery.json --sandbox
```

Capsule runs `argv` inside `srt` with read access scoped to the workspace, writes restricted to the declared cache paths, an empty credential environment, and network access disabled. It verifies lockfile digests both before and after execution, checks every output’s byte count and SHA-256, and writes the pass/fail verdict atomically to `rebuild-verification.json`.

## Regression Coverage

Automated policy tests cover override precedence, protected credential paths, sparse file accounting, symlink containment, offline `reference` verification, and manifest tampering. In the sandboxed rebuild test suite, a 32 MiB generated cache is omitted from capture, rebuilt inside `srt` on restore, and verified byte-for-byte by SHA-256—while mutated lockfiles or mismatched outputs fail verification as expected.
