# Architecture and specifications

| Question | Reference |
| --- | --- |
| What are the current migration priorities and sync boundaries? | [Four-harness migration priorities](MIGRATION-PRIORITIES.md) |
| What bytes and objects make up a portable `.capsule`? | [Capsule image format v1](CAPSULE-IMAGE-V1.md) |
| What does each harness store, and which parts reach the next request? | [Session formats and image fidelity](session-formats/README.md) |
| How are historical calls rewritten for a different receiver? | [Built-in tool dialects](BUILTIN-TOOL-DIALECTS.md) |
| How are the workspace, resources and conversation captured? | [Streaming engine](STREAMING-ENGINE.md) and [workspace policy](WORKSPACE-POLICY.md) |
| How do images travel between stores? | [Registry protocol v1](REGISTRY-PROTOCOL-V1.md) |
| Which handoffs have been measured? | [Migration matrix](MIGRATION-MATRIX.md) |
| How do I implement a new source or receiver? | [Adding a harness](ADDING-A-HARNESS.md) |
