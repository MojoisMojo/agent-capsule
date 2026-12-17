# Releasing Capsule

## Prepare a draft from `main` or `dev`

Open **Actions → [Prepare Capsule release](../.github/workflows/release.yml) → Run workflow**. Select `main` or `dev` under **Use workflow from**. GitHub loads the workflow and source from that branch. Pushing commits to either branch does not start a release.

| Input | Effect |
| --- | --- |
| `channel` | `latest` prepares a stable draft. `next` marks the draft as a pre-release and appends `-dev.N`. |
| `bump` | `current` uses the selected branch's `package.json` version. `patch`, `minor` and `major` increment one component and reset lower components to zero. |
| `increments` | Optional positive number of increments, defaulting to one. Leave blank for `current`. |
| `iteration` | Optional positive preview number N for `next`. Leave blank to use one above the highest number for that version across Git tags, GitHub drafts, releases and npm. A new series starts at 1. |
| `expected_sha` | Leave blank for manual preparation. **Start Capsule release** supplies its merge commit here. |

For a branch at `1.2.2`, the following choices work on either branch. Blank cells use the defaults.

| Channel | Bump | Increments | Iteration | Draft tag |
| --- | --- | --- | --- | --- |
| `latest` | `patch` | | | `v1.2.3` |
| `latest` | `patch` | 2 | | `v1.2.4` |
| `next` | `minor` | | 1 | `v1.3.0-dev.1` |
| `next` | `minor` | | 2 | `v1.3.0-dev.2` |
| `latest` | `minor` | | | `v1.3.0` |

Prepare changes the version only in the build and the packaged manifest. It leaves the source branch unchanged and opens no PR. Repeating the same stable bump from an unchanged branch produces the same version. The workflow rejects versions already in use. Choose another increment or review the existing draft.

After the archive passes checks and install tests on Linux and macOS, review the **Capsule v…** draft, its target commit, compatibility matrix and assets. **Publish release** creates the Git tag at the tested commit and makes the release public. npm still requires a separate manual run.

## Update the version on `main` through a PR

To commit a stable version change, run **Actions → [Start Capsule release](../.github/workflows/version.yml) → Run workflow** on `main`. Choose `patch`, `minor` or `major`. This updates the package, badge and README examples in a PR, dispatches [Check Capsule](../.github/workflows/ci.yml) and squash-merges the checked commit. It then calls **Prepare Capsule release** with the merge SHA and the defaults `latest` and `current`, so the version increments only once.

## Publish an existing release to npm

Open **Actions → [Publish Capsule to npm](../.github/workflows/publish.yml) → Run workflow**. Keep **Use workflow from** on `main`, even for a draft built from `dev`. Enter the published GitHub tag in **Release tag** and choose `next` (default) for previews or `latest` for a stable release. The workflow rejects drafts and prevents prereleases from going to `latest`.

The workflow checks the package version against the requested tag, `gitHead` against the tag's commit, and the archive against the release checksums. GitHub applies any protection rules on the `npm` environment before the publish job downloads and verifies the same archive again. npm provenance references the `main` commit that ran the workflow. The archive retains the original release commit in `gitHead`.

You can also select a tag under **Use workflow from** and leave **Release tag** blank. That runs the workflow stored in the tag, which may predate fixes on `main`. If you specify both tags, they must match.

Install a preview with `npm install -g agent-capsule@next`. To return to the stable release, run `npm install -g agent-capsule@latest`.

## Updating the compatibility matrix

Add one exact version under the client ID in [compatibility.json](../compatibility.json). Describe what you tested, including whether you used a native client or a fixture. For example, `"0.177.3": "CLI import, listing and resume on Linux"` records just those operations. Use `{}` for a client with no additional checks.

The [release notes](../.github/release-notes.ts) read that file from the release commit. Baseline versions and native import support still come from the adapters and their reference data. These entries only describe test coverage and leave runtime compatibility decisions unchanged.

## Repository setup

- For **Start Capsule release**, enable **Allow GitHub Actions to create and approve pull requests** under **Settings → Actions → General** and allow squash merging under **Settings → General**. The workflow uses `GITHUB_TOKEN` and never approves a PR or bypasses branch rules. If a rule requires human review, complete it on the PR.
- For npm publishing, configure the npm trusted publisher for GitHub Actions with repository `agentcapsule/agent-capsule`, workflow `publish.yml`, **Environment name** `npm` and permission to publish. The publish job uses this environment for OIDC. Allow `main` or the selected release tag if you restrict deployment branches or tags.

## Retry the failed stage

- If the PR is still open, resolve any failed checks or outstanding reviews. A manual merge needs a manual draft run.
- If the version is already on `main`, check for an existing draft and verify the current commit. Run **Prepare Capsule release** on `main` with `latest`, `current` and the optional fields blank. The workflow expects the version tag to be unused. Starting a new bump here would increment the version again.
- If the GitHub release is public but npm publishing failed, check that the version is still unpublished on npm. Start a new run from `main` with the original release tag and the intended channel. Re-running a failed job keeps the original workflow revision.
