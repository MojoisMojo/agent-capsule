# Releasing Capsule

## Stable releases from `main`

1. In the upstream repository, open **Actions → Start Capsule release → Run workflow** on `main`. Choose `patch` for fixes, `minor` for backward-compatible features or `major` for breaking changes. From `1.2.0`, these produce `1.2.1`, `1.3.0` and `2.0.0` respectively.
2. Follow the draft workflow link in the run summary. Review the **Capsule vX.Y.Z** draft, its compatibility matrix, changes and assets. Click **Publish release** when ready.
3. Publishing the stable GitHub release leaves npm unchanged. To publish the package separately, open **Actions → Publish Capsule to npm → Run workflow**. Keep **Use workflow from** on `main` and enter the published tag (for example, `v1.2.2`) in **Release tag**. Choose `latest` for the default stable version or `next` for a prerelease. The default channel is `next`. Confirm both values before starting the run.

The [version workflow](../.github/workflows/version.yml) updates the package, badge and both README examples in a PR. It explicitly dispatches [Check Capsule](../.github/workflows/ci.yml) because a bot-created PR can leave the usual PR workflow waiting for approval. It squash-merges only its own checked commit and passes the merge SHA to [Prepare Capsule release](../.github/workflows/release.yml). Ordinary PRs keep their existing review process.

Pushing to `dev` does not create a GitHub release or publish to npm.

## Publishing an existing release

Running [Publish Capsule to npm](../.github/workflows/publish.yml) from `main` uses the current workflow and the original release archive. The workflow checks the package version against the requested tag, `gitHead` against the tag's commit, and the archive against the release checksums. GitHub applies any protection rules on the `npm` environment before the publish job downloads and verifies the same archive again.

For a run from `main`, npm provenance references the `main` commit that ran the workflow. The archive retains the original release commit in `gitHead`.

You can also select a tag under **Use workflow from** and leave **Release tag** blank. That runs the workflow stored in the tag, which may predate fixes on `main`. If you specify both tags, they must match.

## Updating the compatibility matrix

Add one exact version under the client ID in [compatibility.json](../compatibility.json). Describe what you tested, including whether you used a native client or a fixture. For example, `"0.177.3": "CLI import, listing and resume on Linux"` records just those operations. Use `{}` for a client with no additional checks.

The [release notes](../.github/release-notes.ts) read that file from the release commit. Baseline versions and native import support still come from the adapters and their reference data. These entries only describe test coverage and leave runtime compatibility decisions unchanged.

## Repository setup

- Enable **Allow GitHub Actions to create and approve pull requests** under **Settings → Actions → General** and allow squash merging under **Settings → General**. The workflow uses `GITHUB_TOKEN` and never approves a PR or bypasses branch rules. If a rule requires human review, complete it on the PR.
- For npm publishing, configure the npm trusted publisher for GitHub Actions with repository `agentcapsule/agent-capsule`, workflow `publish.yml`, **Environment name** `npm` and permission to publish. The publish job uses this environment for OIDC. Allow `main` or the selected release tag if you restrict deployment branches or tags.

## Retry the failed stage

- If the PR is still open, resolve any failed checks or outstanding reviews. A manual merge needs a manual draft run.
- If the version is already on `main`, check for an existing draft and verify the current commit. Run **Prepare Capsule release** on `main` with the optional commit field blank. The workflow expects the version tag to be unused. Starting a new bump here would increment the version again.
- If the GitHub release is public but npm publishing failed, check that the version is still unpublished on npm. Start a new run from `main` with the original release tag and the intended channel. Re-running a failed job keeps the original workflow revision.
