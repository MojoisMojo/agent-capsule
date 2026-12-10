# Releasing Agent Capsule

A `vVERSION` tag prepares a **draft GitHub release**. It does not publish to npm or make the GitHub release public. Keep `package.json`, the package badge and the tag version aligned; commit the full generated `lib/` entries with their sources before tagging.

## Required checks

PR CI preserves the Codex 0.135.0 native corpus baseline on macOS. Separate Linux/macOS jobs run the modern Codex 0.175.0 first-list index regression with an explicit `CAPSULE_CODEX_BIN`; a missing executable fails the gate. Two package build jobs, one per OS with Bun 1.4.4, rebuild every JavaScript/declaration entry from fixed Pi/DSH inputs and compare against committed `lib/`. They upload candidate tarballs and SHA-256 manifests with the official artifact actions. Four install jobs verify both manifests, require byte-identical Linux/macOS tarballs, and all install the same Linux-built archive into independent prefixes on Node 22 and 24. Their synthetic smoke checks the Node API, CLI and executable shim, read-only welcome, and a `.capsule` file/workspace round trip. The actual tarball is also scanned for personal/machine paths and the recognizable credential signatures used by the share audit. Reports contain entry names and rule names, never matching contents. Native plugin loading and real model continuation need their own host evidence.

Maintainers need Bun 1.4.4, Node 22+ and the source revisions below. Full builds do not install or update daily-use clients.

- Pi: `badlogic/pi-mono`, `90ed3e3b14b58c48193a467e4d5af035570ce56d`.
- DSH: `deepseek-ai/deepseek-harness`, `39163dd30f703a79079e2d2446545cff3c453738`.

```sh
export CAPSULE_PI_RUNTIME=/path/to/pinned/pi
export CAPSULE_DSH_RUNTIME=/path/to/pinned/deepseek-harness
bun install --frozen-lockfile
bun run build
bun run check:built
bun run test:package
CAPSULE_CODEX_BIN=/path/to/native/codex-0.175.0 bun run test:codex-index
```

`check:built` uses a temporary tree and leaves the checkout untouched. It covers all generated JavaScript and declaration entries, including obsolete entries; the Darwin metadata helper has its separate C build. `test:package --tarball /absolute/path/package.tgz` checks a specific candidate. `--keep-output` retains its isolated synthetic fixtures for inspection. Check free disk space before retaining multiple candidates and remove only disposable build/smoke directories.

## Review the candidate

The release workflow creates two independent clean checkouts, installs the frozen lockfile, runs the full build with the fixed upstream sources, and checks committed artifacts. It compares the two archive bytes, checks the sample checksums, and creates `SHA256SUMS` for the npm archive and sample capsules. It then installs and smokes that exact archive before attaching it to a draft. Public archives include their source commit in `package.json.gitHead`; README assets also point to that commit.

Review the draft assets and their checksums together with the CI results and real client acceptance evidence. Downloading/installing a draft is sufficient to test a candidate without publishing to npm. The tarball is the publication input; do not repack or rebuild after review. Public pack, installed-package smoke and publication verification all scan that actual archive with system tar without extracting files. Review limits are 16 MiB compressed, 64 MiB total payload, 8 MiB per file and 2048 entries; links and special entries are rejected. These rule checks do not prove the absence of every kind of secret. Source documentation/path checks remain separate from archive checks, and `.capsule` sharing still uses `audit-share`.

## Optional npm trusted publishing

`publish.yml` is a separate, manual workflow for a public repository. Before enabling it, configure an npm trusted publisher for the exact GitHub owner/repository, workflow filename `publish.yml`, and environment `npm`. Configure the repository's `npm` environment with required reviewers and an appropriate tag deployment rule. npm trusted publishing requires npm 11.5.1+; the workflow checks the runner version and requests an OIDC identity. It uses no long-lived npm token.

The workflow must run **at the reviewed version tag**, with its `tag` input equal to that ref. For example, after explicitly deciding to publish a reviewed draft:

```sh
gh workflow run publish.yml --ref v0.0.1 -f tag=v0.0.1 -f dist-tag=next
```

The default `next` channel publishes an npm candidate. Choose `latest` explicitly for a stable release; prerelease versions are rejected on `latest`. Publishing to `next` still makes a package version publicly downloadable. The job verifies every downloaded SHA-256, the single archive's version and its source commit, then publishes that same file with provenance. Package versions are immutable: a changed candidate needs a new version/tag.

For a new npm package, an npm owner may need to create the package and register its trusted publisher first. Repository/environment permissions, npm ownership and trusted publisher setup are external prerequisites; this repository cannot establish them by generating a draft. No npm publication occurs from a tag push alone. Making the GitHub draft public remains a separate release-owner action.
