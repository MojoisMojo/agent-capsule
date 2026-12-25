## Summary

<!-- Describe what changed, why, and any user-visible impact. Link related issues if any. -->

## Type of change

- [ ] Bug fix
- [ ] New feature or enhancement
- [ ] Harness support or compatibility
- [ ] Documentation
- [ ] Tests or regression fixtures
- [ ] Build, CI or maintenance

## Verification

<!-- List commands run, exact pass/skip counts, and relevant OS/harness versions. Note any checks not run. -->

## Checklist

- [ ] The base and target match the change (`next/1.4` for 1.4 work or `dev` for 1.3 maintenance).
- [ ] Rebuilt `lib/` locally where applicable (`bun run build` or `CAPSULE_DEV_SETUP_SKIP_DEPS=1 bun run build`).
- [ ] `bun run check` passes with zero findings from `bun scripts/check-public-paths.ts`.
- [ ] Relevant sandboxed tests pass using strictly synthetic data; diff and any `.capsule` fixtures contain no absolute paths, credentials, or real sessions (and pass `cap audit`).
- [ ] Affected docs (`README.md`, `README.zh-CN.md`, `INSTALL.md`, session-format specs) are updated where applicable.
