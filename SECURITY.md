# Security policy

## Reporting a vulnerability

Please report suspected security or privacy vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/agentcapsule/agent-capsule/security/advisories/new) (also available under the repository's [Security tab](https://github.com/agentcapsule/agent-capsule/security)).

Include:
- Affected Agent Capsule and harness versions, plus operating system
- Impact and scope (for example, credential exposure, out-of-workspace file access, unsafe archive handling, or unintended disclosure of private session data)
- Minimal reproduction steps using synthetic data, and any suggested mitigation

Please keep details and proof-of-concept material private while maintainers investigate and coordinate disclosure. Never include live credentials or real private data, even in a private report.

## Privacy and redaction boundaries

Capsule captures conversation history, tool calls and results, selected workspace files, resources, and Git state.

- **What Capsule safeguards by default**: Excludes protected credential files and redacts recognized credential patterns in supported streams.
- **What can still remain**: Automatic redaction and `cap audit-share` have finite detection coverage. Private chat prose, personal details, Git author/commit metadata, proprietary source, unrecognized secrets, and binary payloads may still be present; workspace exclusions do not rewrite existing Git history.

Before posting an issue, pull request, log, or capsule archive:

- Strip machine-specific absolute paths, user/host names, private URLs, and credentials (review `cap doctor --json` output carefully before pasting, as it can include local executable and store paths).
- Use minimal synthetic reproductions instead of real session databases, transcripts, or private stores.
- Run `cap audit-share ./example.capsule` and manually inspect selected turns, resources, and workspace files before sharing any archive.
- Load or attach `.capsule` archives only from sources you trust. See the [workspace policy](docs/WORKSPACE-POLICY.md) and [sharing guide](docs/WORKFLOW-SHARING.md) for details.

If a real credential has been exposed, revoke or rotate it immediately.
