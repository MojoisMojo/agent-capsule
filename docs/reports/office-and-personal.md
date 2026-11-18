# Continuing document review and personal reminders

Agent Go carries the current work and its conversation to the receiving harness. In a document review, the object that changes hands is an editable Word or Excel package. For a scheduled reminder, the authoritative transaction stays at the service. The image carries the conversation, account scope and capabilities the recipient needs to continue it.

## Word review and Excel budget

The reproducible document profile uses actual .docx and .xlsx packages. At the checkpoint, the reviewer's Word comment is anchored to the Evidence heading. The workbook contains Rates, Entries and Review sheets, a VLOOKUP for the editing price and a SUM referencing Entries. Pi reads the project skill and runs its document edit using the native shell. After a full transfer to DSH, the restored packages match their source bytes. A second experiment distills the workflow and attaches it to a student's already populated directory. The student's original packages survive the attachment byte for byte.

DSH discovers the project skill, reads it and runs its final review operation. In the Word file, the new Decision heading, reviewer-attributed tracked insertion and second table row are checked alongside the original comment and its matching start, end and reference IDs. In the spreadsheet, the probe checks the exact formulas, cell display formats and cross-sheet totals. A separate calculation engine changes a unit price from 11 to 19 and recomputes the totals to check that the dependencies still work.

| Recipient | Original total | After proof costs | After the unit price changes |
| --- | ---: | ---: | ---: |
| Full copy of the mentor's review | 22 | 43 | 59 |
| Student's own documents with the attached workflow | 44 | 65 | 97 |

The document editors use python-docx 1.2.0 and openpyxl 3.1.5. Word and workbook XML are parsed inside their OPC ZIP containers. HyperFormula 3.1.0 independently evaluates the workbook read back from disk. The native tool calls in this profile use a scripted HTTP provider and real subprocesses inside srt.

## Receiver-authorized external services

A project can declare the dependencies for its workflow in a workspace file called `.agentgo-services.json`.

```json
{
  "version": 1,
  "services": [{
    "id": "agenda",
    "accountScope": "team-demo",
    "scopes": ["calendar.read", "preferences.read", "reminders.write"],
    "timeZone": "Asia/Shanghai"
  }]
}
```

Save captures these declarations. Load includes them in `recovery.json`. The user chooses the service address and supplies their own account token on the receiving machine. Keep the bindings file outside the workspace. For example, a local test service bound to port 8788 can use this `receiver-bindings.json`.

```json
{
  "version": 1,
  "bindings": {
    "agenda": {"url": "http://127.0.0.1:8788", "tokenEnv": "AGENDA_ACCESS"}
  }
}
```

With `AGENDA_ACCESS` set through the recipient's credential manager, run the following command.

```sh
agent-go preflight-external agenda --store ./received-images --bindings ./receiver-bindings.json
```

Preflight makes an authenticated GET to `.well-known/agent-go-capabilities` under the receiver's chosen base URL. HTTPS is required for remote services and loopback addresses also accept HTTP. Redirects are rejected. A service returns a JSON document such as the one below after authorizing the receiver.

```json
{
  "version": 1, "id": "agenda", "accountScope": "team-demo",
  "scopes": ["calendar.read", "preferences.read", "reminders.write"],
  "timeZone": "America/Los_Angeles"
}
```

Preflight verifies the account identity and every requested scope, then reports the source and receiver time zones. Only the explicit preflight operation contacts the selected endpoint. Service-specific reads and writes run through the workflow's own tools.

The Personal AI experiment uses a loopback calendar, a preference store and a scheduled reminder queue. DSH reads the user's preferences and appointment, then creates one pending reminder with `idempotency_key=briefing-17`. The test deliberately records a synthetic source credential in history. It scans every transferred object and the bundle for that value, revokes the source token, observes HTTP 401, and verifies the receiver's authorization. Pi replays the pending operation with the same idempotency key and completes it. The recipient also tries a valid credential from a different account and sees a scope mismatch. The calendar, long-term preference and deduplication records survive closing and reopening the external SQLite database during the handoff. The service records one creation and one completion. Advancing its clock past the reminder time finds an empty delivery queue.

## Reproducing the three scenarios

Prepare the fixed Pi and DSH source checkouts including their dependencies, a Python interpreter with the versions in `benchmark/domains/requirements.txt`, and a separate installation of `hyperformula@3.1.0`. Pass their absolute paths to the coordinator. `OUTPUT` is a private directory outside the source checkout.

```sh
bun benchmark/domains/run.ts "$OUTPUT" "$PI_SOURCE" "$DSH_SOURCE" "$PYTHON" \
  "$FORMULA_PREFIX/node_modules/hyperformula/commonjs/index.js"
```

The worker runs inside srt with access to its own disposable state and loopback HTTP. The output directory retains individual native requests, stderr, packages, stores and every attempt. Raw records can include synthetic credential traces. The public evidence contains digests, measured outcomes and the sandbox policy fingerprint. [Domain evidence](../../benchmark/capabilities/domain-workflows.json)
