# Releasing Capsule

For a new stable version, run **[Start Capsule release](../.github/workflows/version.yml)** on `main`. It commits the version for npm and Git-installed plugins together. Use **Prepare Capsule release** on `dev` for previews or on `main` with `current` to retry a draft after the version PR has merged.

## Prepare a draft from `main` or `dev`

Open **Actions → [Prepare Capsule release](../.github/workflows/release.yml) → Run workflow**. Under **Use workflow from**, select `main` for a stable draft or `dev` for a pre-release draft. GitHub loads the workflow and builds the selected branch at the dispatched commit. Pushing commits to either branch does not start a release.

| Input | Effect |
| --- | --- |
| `bump` | `current` uses the selected branch's `package.json` version. `patch`, `minor` and `major` increment one component and reset lower components to zero. |
| `increments` | Optional positive number of increments, defaulting to one. Leave blank for `current`. |
| `iteration` | Leave blank on `main`. On `dev`, set a positive N for `-dev.N` or leave blank to use one above the highest number for that version across Git tags, GitHub drafts, releases and npm. A new series starts at 1. |
| `expected_sha` | Leave blank for manual preparation. **Start Capsule release** supplies its merge commit here. |

These examples assume both branches have `1.3.1` in `package.json`. Blank cells use the defaults.

| Branch | Bump | Increments | Iteration | Draft tag |
| --- | --- | --- | --- | --- |
| `main` | `patch` | | | `v1.3.2` |
| `main` | `patch` | 2 | | `v1.3.3` |
| `dev` | `minor` | | 1 | `v1.4.0-dev.1` |
| `dev` | `minor` | | 2 | `v1.4.0-dev.2` |
| `main` | `minor` | | | `v1.4.0` |

Prepare leaves the source branch and Git-installed plugins unchanged. The CLI and packaged manifest use the draft version. When that version differs from the source commit, both packaged READMEs link to the exact npm version in place of the source badge.

Repeating the same stable bump from an unchanged branch produces the same version. The workflow rejects versions already in use. Choose another increment or review the existing draft.

After the archive passes checks and install tests on Linux and macOS, review the **Capsule v…** draft, its target commit, compatibility matrix and assets. **Publish release** creates the Git tag at the tested commit and makes the release public. npm still requires a separate manual run.

Release builds and macOS install tests use `macos-26-intel` to avoid the ARM runner capacity bottleneck. The build checks both `x86_64` and `arm64` slices of the macOS workspace observer, including the load commands for their content-derived UUIDs, and runs the Intel observer from the unpacked release archive on a synthetic workspace. The install test runs on Intel macOS and does not execute the ARM slice. The macOS sandbox uses Seatbelt and does not need a Homebrew ripgrep installation.

[Verify Capsule release on Apple Silicon](../.github/workflows/release-arm64.yml) runs independently after a successful draft workflow from `main` or `dev`. On Ubuntu it checks the candidate archive and fingerprints the native sources, observer integration, build and packaging configuration, installation dependencies and scripts, actual universal binary, and executing verifier workflow. A matching successful verification from this workflow lets it skip the Apple Silicon job. New inputs, a different binary, or the absence of a valid successful verification (including failed or expired verifications) trigger a new job on `macos-26`.

The Apple Silicon job installs the original candidate archive, checks the executable's checksum and both architectures, and runs the ARM64 observer on a synthetic workspace before and after a file change. It records a successful verification as a workflow artifact for up to 90 days. The draft and npm publishing do not depend on this separate workflow. Its result is visible in Actions, and you can rerun a failed verification while the original candidate artifact is available (three days).

## Check a candidate before creating the draft

The read-only Linux `golden` job checks the downloaded archive checksums, version and source commit. It uses fixtures from that commit to test a fresh installation and upgrades from three earlier npm versions. Stable releases use the latest lower stable versions. Previews prefer earlier previews and fill any gaps with lower stable versions. A lookup failure or fewer than three baselines stops the draft.

For a local run, install the development dependencies with `bun install --frozen-lockfile`. Use Python 3, Node.js 24, npm and Bun 1.4.5 on Linux. Set `CANDIDATE` to a trusted release tarball and run these commands from the repository root.

```sh
python3 -m unittest discover -s scripts/release-golden
python3 scripts/release-golden/verify.py "$CANDIDATE"
```

Each upgrade runs in its own temporary home and npm prefix. The test substitutes the unpublished version response and tarball path for `cap update`. npm performs the installation. Checks cover consent, version drift, repeat setup, protected DSH profiles, launcher versions, browser files and a saved image restored to Pi.

On a fresh install, the candidate CLI passes two synthetic conversations through Codex → Claude Code → DSH → Pi → Pi Roam → T3 Code → Codex. Each step appends a fixture turn before saving again. The test reads the restored records, checks tool history up to the text-only boundary and verifies that a text share omits project files. It runs the packaged Roam inbox with a simulated host and uses an isolated Codex session and a synthetic T3 database. Live app registration, model requests and real account data are outside this test.

## Update the version on `main` through a PR

Run **Actions → [Start Capsule release](../.github/workflows/version.yml) → Run workflow** on `main`. Choose `patch`, `minor` or `major`. After npm updates `package.json`, [the version script](../scripts/sync-version.mjs) updates the shared README badge, the [developer guide’s archive example](README.md#build-from-source), the Agent Capsule entry in the Claude Code marketplace, and the Claude Code and Antigravity plugin manifests. Pi and DeepSeek Harness use the npm package version.

Leave version numbers alone in ordinary PRs. The installation prompts and the `@latest` and `@next` commands stay the same across releases.

The workflow dispatches [Check Capsule](../.github/workflows/ci.yml) and squash-merges the checked commit. It then calls **Prepare Capsule release** on `main` with the merge SHA and the default bump `current`, so the version increments only once.

## Publish an existing release to npm

Open **Actions → [Publish Capsule to npm](../.github/workflows/publish.yml) → Run workflow**. **Use workflow from** selects the workflow branch and fixes the npm channel. **Release tag** selects the published GitHub release whose archive will be uploaded. The workflow never rebuilds from the branch tip.

| Use workflow from | Release tag example | GitHub release | npm channel |
| --- | --- | --- | --- |
| `main` | `v1.4.0` | Stable | `latest` |
| `dev` | `v1.4.0-dev.1` | Pre-release | `next` |

Enter the tag in **Release tag** every time. This workflow rejects dispatches from tags, other branches, mismatched release types and unpublished drafts. It checks the package version against the tag, `gitHead` against the tag's commit, and the archive against the release checksums. The tag's commit may differ from the commit running the workflow. npm provenance identifies the workflow commit.

GitHub applies the protection rules on the `npm` environment before the publish job downloads and verifies the same archive again.

Install a preview with `npm install -g agent-capsule@next`. To return to the stable release, run `npm install -g agent-capsule@latest`.

## Updating the compatibility matrix

Before preparing a draft, check each client's latest release. Use the npm `latest` tag for Pi, DeepSeek Harness, Codex and Claude Code, and the official CLI release manifest for Antigravity. Record the exact version and what you tested under that client's `checks` in [compatibility.json](../compatibility.json). Identify the platform, native client or fixture, and any limits on the result.

Set `baseline` to that version and keep the previous entries in `checks`. The [release notes](../.github/release-notes.ts) list the other versions newest first and include the scope of each check below the table. The draft uses the release commit's data, so the same commit always renders the same versions. The Antigravity SDK version comes from its recorded probe. The runtime readers and `cap doctor` keep their own version references.

## Repository setup

- For **Start Capsule release**, enable **Allow GitHub Actions to create and approve pull requests** under **Settings → Actions → General** and allow squash merging under **Settings → General**. The workflow uses `GITHUB_TOKEN` and never approves a PR or bypasses branch rules. If a rule requires human review, complete it on the PR.
- For npm publishing, configure the npm trusted publisher for GitHub Actions with repository `agentcapsule/agent-capsule`, workflow `publish.yml`, **Environment name** `npm` and permission to publish. The publish job uses this environment for OIDC. If deployment branches are restricted, allow `main` for stable releases and `dev` for previews.

## Retry the failed stage

- If GitHub could not allocate a runner, the affected job did not start. A package-job allocation failure means no package was built. After merging a runner or workflow change into the selected branch, start a new **Prepare Capsule release** run. Re-running the old job uses its original workflow and runner label.

- If the PR is still open, resolve any failed checks or outstanding reviews. A manual merge needs a manual draft run.
- If the version is already on `main`, check for an existing draft and verify the current commit. Run **Prepare Capsule release** on `main` with `current` and the optional fields blank. The workflow expects the version tag to be unused. Starting a new bump here would increment the version again.
- If the GitHub release is public but npm publishing failed, check that the version is still unpublished on npm. Enter the original release tag in a new run from `main` for stable releases or `dev` for previews. Re-running a failed job keeps the original workflow revision.
