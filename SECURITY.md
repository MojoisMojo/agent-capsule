# Security policy

## Reporting a vulnerability

Please report suspected security vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/agentcapsule/agent-capsule/security/advisories/new). You can also find the reporting entry point under the repository's [Security tab](https://github.com/agentcapsule/agent-capsule/security).

Include the affected Agent Capsule and harness versions, operating system, impact, steps to reproduce using synthetic data, and any suggested mitigation. Examples include credential disclosure, access outside an intended workspace, unsafe archive handling and unintended publication of private session data.

Keep vulnerability details and proof-of-concept material private while maintainers investigate and coordinate disclosure. Share only the minimum information needed to reproduce the issue. Never include live credentials or another person's private data, even in a private report.

## Privacy and redaction boundaries

Capsule can capture conversation history, historical tool calls and results, project files, resources and Git state. Captures and diagnostic output can contain sensitive information.

Capsule excludes protected credential files and redacts recognized credential patterns in supported data streams. These safeguards and the share audit have a limited detection scope. Private chat text, personal information, repository and author details, proprietary source, unrecognized secrets, binary content and committed Git history may still be present. Workspace exclusions do not rewrite existing commits.

Before publishing an issue, pull request, log, example or capsule archive:

- Remove machine-specific absolute paths, user and host names, private URLs, credentials and sensitive conversation or project content. `cap doctor --json` can include executable, integration and store paths. Review its output before posting.
- Keep real session databases, transcripts, stores and private capsule archives out of public reports and contributions. Provide a minimal synthetic reproduction instead.
- For capsule sharing, review the selected turns, resources and workspace content and run `cap audit-share ./example.capsule`. The audit can detect known sensitive patterns and user-supplied deny terms. A zero-finding result still requires manual review before sharing.
- Restore or attach only capsules from sources you trust. See the [workspace policy](docs/WORKSPACE-POLICY.md) and [sharing guide](docs/WORKFLOW-SHARING.md) for details about the retained data and sharing workflow.

If a credential has already been exposed, revoke or rotate it immediately.
