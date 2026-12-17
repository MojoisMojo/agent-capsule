# Releasing Capsule

1. In the upstream repository, open **Actions → Start Capsule release → Run workflow** on `main`. Choose `patch` for fixes, `minor` for backward-compatible features or `major` for breaking changes. From `1.2.0`, these produce `1.2.1`, `1.3.0` and `2.0.0` respectively.
2. Follow the draft workflow link in the run summary. Review the **Capsule vX.Y.Z** draft, its compatibility matrix, changes and assets. Click **Publish release** when ready.
3. Publishing a GitHub release leaves npm unchanged. To publish the package separately, open **Actions → Publish Capsule to npm → Run workflow**. Select the published tag and choose `latest` for a stable release or `next` for a prerelease. The default is `next`. Confirm the tag and channel before starting the run. The workflow publishes as soon as the release and archive checks pass, without a separate approval.

The [version workflow](../.github/workflows/version.yml) updates the package, badge and both README examples in a PR. It explicitly dispatches [Check Capsule](../.github/workflows/ci.yml) because a bot-created PR can leave the usual PR workflow waiting for approval. It squash-merges only its own checked commit and passes the merge SHA to [Prepare Capsule release](../.github/workflows/release.yml). Ordinary PRs keep their existing review process.

## Updating the compatibility matrix

Add one exact version under the client ID in [compatibility.json](../compatibility.json). Describe what you tested, including whether you used a native client or a fixture. For example, `"0.177.3": "CLI import, listing and resume on Linux"` records just those operations. Use `{}` for a client with no additional checks.

The [release notes](../.github/release-notes.ts) read that file from the release commit. Baseline versions and native import support still come from the adapters and their reference data. These entries only describe test coverage and leave runtime compatibility decisions unchanged.

## Repository setup

- Enable **Allow GitHub Actions to create and approve pull requests** under **Settings → Actions → General** and allow squash merging under **Settings → General**. The workflow uses `GITHUB_TOKEN` and never approves a PR or bypasses branch rules. If a rule requires human review, complete it on the PR.
- For npm publishing, configure the npm trusted publisher for GitHub Actions with repository `agentcapsule/agent-capsule`, workflow `publish.yml` and permission to publish. Leave **Environment name** blank. If the existing configuration specifies `npm`, remove that restriction to match the workflow.

## Retry the failed stage

- If the PR is still open, resolve any failed checks or outstanding reviews. A manual merge needs a manual draft run.
- If the version is already on `main`, check for an existing draft and verify the current commit. Run **Prepare Capsule release** on `main` with the optional commit field blank. The workflow expects the version tag to be unused. Starting a new bump here would increment the version again.
- If the GitHub release is already public, run [Publish Capsule to npm](../.github/workflows/publish.yml) on the published tag and choose the channel. GitHub uses the workflow from that tag. Older tags may still require the `npm` environment and its reviewers.
