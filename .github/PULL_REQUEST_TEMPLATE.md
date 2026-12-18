## Summary

<!-- Describe the change, its motivation and any user-visible impact. Link related issues, if any. -->

## Type of change

- [ ] Bug fix
- [ ] New feature or enhancement
- [ ] Harness support or compatibility
- [ ] Documentation
- [ ] Tests or regression fixtures
- [ ] Build, CI or maintenance

## Verification

<!-- List the commands run, their results, and relevant OS/harness versions. Describe any checks you could not run. -->

## Checklist

- [ ] My branch is based on `upstream/dev` and the PR targets `dev`.
- [ ] I rebuilt the generated `lib/` locally where applicable with `bun run build` (optionally using `CAPSULE_DEV_SETUP_SKIP_DEPS=1`).
- [ ] `bun run check` passes, including the public-path audit with zero findings (`bun scripts/check-public-paths.ts`).
- [ ] I ran the relevant sandboxed tests. All committed fixtures, transcripts, example capsules and test data are entirely synthetic, independent of real sessions and credentials.
- [ ] I reviewed the diff and attachments for machine-specific absolute paths, secrets, API keys, tokens and private data, and removed any such information.
- [ ] I updated the affected documentation, session-format specifications and harness capability claims where applicable.
- [ ] Any included synthetic capsule archives pass `cap audit-share`.

<!-- Leave unchecked items visible and explain any that are inapplicable or still pending. -->
