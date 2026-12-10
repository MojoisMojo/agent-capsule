#!/bin/sh
':' //; if command -v node >/dev/null 2>&1; then   version=$(node --version 2>/dev/null); major=${version#v}; major=${major%%.*};   if [ "$major" -ge 22 ] 2>/dev/null; then exec node "$0" "$@"; fi; fi; if command -v bun >/dev/null 2>&1; then exec bun "$0" "$@"; fi; echo 'Capsule requires Node >=22 or Bun >=1.4' >&2; exit 127
// npm's Windows shims cannot start the POSIX launcher. Surface the remedy
// during installation as well as on direct invocation of the JavaScript CLI.
if (process.platform === 'win32') {
  console.error('Agent Capsule runs inside WSL2 on Windows. Open a WSL2 Linux terminal and install it there. Windows 用户请在 WSL2 的 Linux 终端中安装并运行 Capsule。');
  process.exit(1);
}

// @bun
var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};

// lib/projection-pi.js
var exports_projection_pi = {};
__export(exports_projection_pi, {
  convertToLlm: () => convertToLlm,
  getCurrentSystemMessage: () => getCurrentSystemMessage,
  getSystemMessageText: () => getSystemMessageText,
  harnessVersion: () => harnessVersion,
  projectContextEntry: () => projectContextEntry
});

// src/harnesses/catalog.ts
var harnessCatalog = {
  pi: { displayName: "Pi", homeVariable: "PI_CODING_AGENT_DIR", defaultHome: ".pi/agent", binaryNames: ["pi"], appNames: [], setup: "plugin", canReceive: true },
  dsh: { displayName: "DeepSeek Harness", homeVariable: "DSH_HOME", defaultHome: ".dsh", binaryNames: ["dsh"], appNames: ["DeepSeek Harness.app"], setup: "plugin", canReceive: true },
  codex: { displayName: "Codex", homeVariable: "CODEX_HOME", defaultHome: ".codex", binaryNames: ["codex"], appNames: ["Codex.app"], setup: "skill", canReceive: true },
  claude: { displayName: "Claude Code", homeVariable: "CLAUDE_CONFIG_DIR", defaultHome: ".claude", binaryNames: ["claude"], appNames: [], setup: "skill", canReceive: true },
  antigravity: { displayName: "Antigravity", homeVariable: "CAPSULE_ANTIGRAVITY_HOME", defaultHome: ".gemini/antigravity", binaryNames: ["agy", "antigravity"], appNames: ["Antigravity.app", "Antigravity IDE.app"], alternateStateDirs: [".gemini/antigravity-cli", ".gemini/antigravity-ide"], setup: "skill", canReceive: false }
};
var registeredHarnesses = Object.freeze(Object.keys(harnessCatalog));
var restorableHarnesses = Object.freeze(registeredHarnesses.filter((id) => harnessCatalog[id].canReceive));
function isHarness(value) {
  return typeof value === "string" && Object.hasOwn(harnessCatalog, value);
}
function requireReceiver(value) {
  if (!isHarness(value))
    throw new Error("Unknown target harness");
  if (!harnessCatalog[value].canReceive)
    throw new Error("CAPSULE_RECEIVER_UNVERIFIED: " + harnessCatalog[value].displayName + " native session import and resume have not been verified. Choose " + restorableHarnesses.join(", ") + ".");
}

// src/harnesses/catalog.ts
import { homedir } from "node:os";
import { join, resolve } from "node:path";
var harnessCatalog2 = {
  pi: { displayName: "Pi", homeVariable: "PI_CODING_AGENT_DIR", defaultHome: ".pi/agent", binaryNames: ["pi"], appNames: [], setup: "plugin", canReceive: true },
  dsh: { displayName: "DeepSeek Harness", homeVariable: "DSH_HOME", defaultHome: ".dsh", binaryNames: ["dsh"], appNames: ["DeepSeek Harness.app"], setup: "plugin", canReceive: true },
  codex: { displayName: "Codex", homeVariable: "CODEX_HOME", defaultHome: ".codex", binaryNames: ["codex"], appNames: ["Codex.app"], setup: "skill", canReceive: true },
  claude: { displayName: "Claude Code", homeVariable: "CLAUDE_CONFIG_DIR", defaultHome: ".claude", binaryNames: ["claude"], appNames: [], setup: "skill", canReceive: true },
  antigravity: { displayName: "Antigravity", homeVariable: "CAPSULE_ANTIGRAVITY_HOME", defaultHome: ".gemini/antigravity", binaryNames: ["agy", "antigravity"], appNames: ["Antigravity.app", "Antigravity IDE.app"], alternateStateDirs: [".gemini/antigravity-cli", ".gemini/antigravity-ide"], setup: "skill", canReceive: false }
};
var registeredHarnesses2 = Object.freeze(Object.keys(harnessCatalog2));
var restorableHarnesses2 = Object.freeze(registeredHarnesses2.filter((id) => harnessCatalog2[id].canReceive));
function isHarness2(value) {
  return typeof value === "string" && Object.hasOwn(harnessCatalog2, value);
}
function requireReceiver2(value) {
  if (!isHarness2(value))
    throw new Error("Unknown target harness");
  if (!harnessCatalog2[value].canReceive)
    throw new Error("CAPSULE_RECEIVER_UNVERIFIED: " + harnessCatalog2[value].displayName + " native session import and resume have not been verified. Choose " + restorableHarnesses2.join(", ") + ".");
}
function harnessHome(host, env = process.env, home = env.HOME || homedir()) {
  const spec = harnessCatalog2[host], configured = env[spec.homeVariable]?.trim();
  if (!configured)
    return join(home, spec.defaultHome);
  if (configured === "~")
    return home;
  return configured.startsWith("~/") ? join(home, configured.slice(2)) : resolve(configured);
}
function usesMultipleStateDirs(host) {
  const spec = harnessCatalog2[host];
  return !!spec.alternateStateDirs?.length;
}
function harnessHomes(host, env, home) {
  const spec = harnessCatalog2[host];
  const primary = harnessHome(host, env, home);
  return env[spec.homeVariable]?.trim() ? [primary] : [primary, ...(spec.alternateStateDirs ?? []).map((dir) => join(home, dir))];
}

// src/desktop-text.ts
var ambient = new Set([
  "environment_context",
  "external_browser_tabs",
  "in-app-browser-context",
  "permissions instructions",
  "INSTRUCTIONS",
  "collaboration_mode",
  "codex_apps_client_time_context",
  "app-context",
  "codex_internal_context",
  "codex_apps_open_page_instructions",
  "model_instructions",
  "multi_agent_mode",
  "multi_agent_role",
  "skills_instructions",
  "recommended_plugins",
  "task-notification",
  "system-reminder",
  "ide_opened_file",
  "ide_selection",
  "image_resize_notice",
  "lifeos-ascent-delta",
  "lifeos-memory-delta",
  "lifeos-memory-health",
  "lifeos-system-delta"
]);
function* segments(text, role = "input") {
  if (role === "input" && /^# AGENTS\.md instructions for [^\r\n]+$/u.test(text.trim())) {
    yield { kind: "ui", text };
    return;
  }
  const starts = /(?:^|(?<=>)) {0,3}(?:(`{3,}|~{3,})|(# AGENTS\.md instructions for [^\n]*\r?\n\s*)?<(permissions instructions|[\w.-]+)(?=[\s>])[^>\n]*>)/gm;
  const lineEnd = /[ \t]*(?:\r?\n|$)/y;
  const nextPacket = / {0,3}<(permissions instructions|[\w.-]+)(?=[\s>])/y;
  const reserved = (name) => name.startsWith("external_codex_apps_") || (role === "assistant" ? name === "oai-mem-citation" : ambient.has(name) || name === "send_user_message_question_reply");
  let at = 0, fence = "";
  for (let match;match = starts.exec(text); ) {
    if (match.index !== at && match.index > 0 && text[match.index - 1] === ">")
      continue;
    if (match[1]) {
      lineEnd.lastIndex = starts.lastIndex;
      if (!fence)
        fence = match[1];
      else if (match[1].startsWith(fence) && lineEnd.test(text))
        fence = "";
      continue;
    }
    const name = match[3];
    if (fence || !reserved(name))
      continue;
    if (match[2] && name !== "INSTRUCTIONS")
      continue;
    const close = "</" + name + ">", end = text.indexOf(close, starts.lastIndex);
    if (end < 0)
      continue;
    const after = end + close.length;
    lineEnd.lastIndex = nextPacket.lastIndex = after;
    if (!lineEnd.test(text) && !reserved(nextPacket.exec(text)?.[1] ?? ""))
      continue;
    let replacement = "";
    if (name === "send_user_message_question_reply") {
      try {
        const replies = JSON.parse(text.slice(starts.lastIndex, end));
        if (!Array.isArray(replies) || !replies.every((reply) => typeof reply?.answer === "string"))
          continue;
        replacement = replies.map((reply) => reply.answer).join(`
`);
      } catch {
        continue;
      }
    }
    if (match.index > at)
      yield { kind: "text", text: text.slice(at, match.index) };
    yield { kind: "ui", text: text.slice(match.index, after) };
    if (replacement)
      yield { kind: "text", text: replacement };
    starts.lastIndex = at = after;
  }
  if (at < text.length)
    yield { kind: "text", text: text.slice(at) };
}
function* humanTextParts(value) {
  for (const part of Array.isArray(value) ? value : [value]) {
    const text = typeof part === "string" ? part : part && ["text", "input_text"].includes(part.type) ? part.text : undefined;
    if (typeof text === "string") {
      const spoken = [...segments(text)].filter((piece) => piece.kind === "text").map((piece) => piece.text).join("").trim();
      if (spoken)
        yield spoken;
    }
  }
}
function mentionPreview(text) {
  const header = /^\s*# Files mentioned by the user:[ \t]*/i.exec(text);
  if (!header)
    return { body: text };
  let rest = text.slice(header[0].length).trimStart();
  let file;
  while (rest.startsWith("## ")) {
    const entry = /^##[ \t]+([^\r\n]+?)[ \t]+\(/.exec(rest);
    if (!entry) {
      const line = /^##[ \t]+([^\r\n]+?):[ \t]+(?:\/|~\/|[A-Za-z]:[\\/])[^\r\n]*(?:\r?\n|$)/.exec(rest);
      if (!line)
        break;
      file ??= line[1].trim().split(/[\\/]/).pop();
      rest = rest.slice(line[0].length).trimStart();
      continue;
    }
    let end = entry[0].length, depth = 1;
    while (end < rest.length && depth) {
      const c = rest[end++];
      if (c === `
` || c === "\r")
        return { body: text };
      if (c === "(")
        depth++;
      if (c === ")")
        depth--;
    }
    if (depth)
      return { body: text };
    file ??= entry[1].trim().split(/[\\/]/).pop();
    rest = rest.slice(end).trimStart();
  }
  if (!file)
    return { body: text };
  return { body: rest.replace(/^#{1,2} My request for Codex:[ \t]*/i, "").trimStart(), file };
}
function humanPreview(value) {
  let attachment;
  for (const text of humanTextParts(value)) {
    const { body, file } = mentionPreview(text);
    if (body.trim())
      return body;
    attachment ??= file;
  }
  return attachment ? "@" + attachment : "";
}
function humanInput(value) {
  for (const text of humanTextParts(value))
    return text;
  return "";
}
function sessionTitle(value) {
  return Array.from(humanPreview(value).trim().slice(0, 400).replace(/\s+/gu, " ")).slice(0, 80).join("");
}
function* desktopMessages(rows) {
  for (const row of rows) {
    if (!["user", "assistant", "system"].includes(String(row.role))) {
      yield row;
      continue;
    }
    const stringContent = typeof row.content === "string";
    const parts = stringContent ? [{ type: "text", text: row.content }] : row.content;
    if (!Array.isArray(parts)) {
      yield row;
      continue;
    }
    if (!parts.length && row.role !== "system")
      continue;
    const content = [];
    let changed = false;
    for (const part of parts) {
      if (!part || typeof part !== "object" || Array.isArray(part) || part.type !== "text" || typeof part.text !== "string") {
        content.push(part);
        continue;
      }
      let text = part.text;
      if (row.role === "assistant") {
        if (/^(?:\[Capsule environment handoff\]\nSession|\[Agent Go environment handoff generated by the local restore engine\]\nThe conversation) moved from (?:pi|dsh|codex|claude) to (?:pi|dsh|codex|claude)\.\n/.test(text)) {
          changed = true;
          continue;
        }
        if (!text.includes("<external_codex_apps_") && !text.includes("<oai-mem-citation>")) {
          content.push(part);
          continue;
        }
      }
      const pieces = [...segments(text, row.role === "assistant" ? "assistant" : "input")];
      if (pieces.some((piece) => piece.kind === "ui"))
        text = pieces.filter((piece) => piece.kind === "text").map((piece) => piece.text).join("").trim();
      if (row.role === "user") {
        const { body, file } = mentionPreview(text);
        text = body.trim() ? body : file ? "@" + file : body;
      }
      if (text !== part.text || !text.trim())
        changed = true;
      if (text.trim())
        content.push(text === part.text ? part : { ...part, text });
    }
    if (!changed)
      yield row;
    else if (content.length)
      yield { ...row, content: stringContent ? content[0].text : content };
  }
}

// src/chat-pull.ts
import { existsSync as existsSync18, mkdirSync as mkdirSync18, realpathSync as realpathSync22, statSync as statSync13 } from "node:fs";
import { homedir as homedir9 } from "node:os";
import { basename as basename15, join as join55, resolve as resolve24 } from "node:path";

// src/share-audit.ts
import { StringDecoder as StringDecoder2 } from "node:string_decoder";
import { readFileSync as readFileSync3 } from "node:fs";

// src/harnesses/antigravity/adapter.ts
import { realpathSync as realpathSync8 } from "node:fs";

// src/harnesses/antigravity/caller.ts
import { closeSync as closeSync13, ftruncateSync as ftruncateSync2, openSync as openSync13 } from "node:fs";
import { dirname as dirname9, join as join21, resolve as resolve10 } from "node:path";

// src/caller-checkpoint.ts
import { createHash as createHash10 } from "node:crypto";
import { closeSync as closeSync10, fstatSync as fstatSync7, ftruncateSync, openSync as openSync10, readSync as readSync7, statSync as statSync5 } from "node:fs";
import { join as join16 } from "node:path";

// src/session-io.ts
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync, statSync, writeSync } from "node:fs";
import { StringDecoder } from "node:string_decoder";
var MAX_SESSION_RECORD_BYTES = 64 * 1024 * 1024;
function stamp(path) {
  const state = statSync(path, { bigint: true });
  return {
    dev: String(state.dev),
    ino: String(state.ino),
    size: String(state.size),
    mtimeNs: String(state.mtimeNs),
    ctimeNs: String(state.ctimeNs)
  };
}
function assertStamp(path, expected) {
  if (JSON.stringify(stamp(path)) !== JSON.stringify(expected))
    throw new Error("Session changed during capture, retry after flush");
}
function* fileBuffers(path) {
  const fd = openSync(path, "r");
  try {
    const before = fstatSync(fd, { bigint: true });
    const bytes = Buffer.allocUnsafe(64 * 1024);
    let length;
    while ((length = readSync(fd, bytes, 0, bytes.length, null)) > 0)
      yield bytes.subarray(0, length);
    const after = fstatSync(fd, { bigint: true });
    const current = statSync(path, { bigint: true });
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || before.dev !== current.dev || before.ino !== current.ino || before.size !== current.size || before.mtimeNs !== current.mtimeNs || before.ctimeNs !== current.ctimeNs) {
      throw new Error("Session changed during capture, retry after flush");
    }
  } finally {
    closeSync(fd);
  }
}
function* jsonLines(chunks, maxRecordBytes = MAX_SESSION_RECORD_BYTES) {
  const decoder = new StringDecoder("utf8");
  let parts = [];
  let bytes = 0;
  const append = (text) => {
    bytes += Buffer.byteLength(text);
    if (bytes > maxRecordBytes)
      throw new Error("Session record exceeds 64 MiB streaming record bound");
    parts.push(text);
  };
  for (const chunk of chunks) {
    const text = decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    let offset = 0;
    let newline;
    while ((newline = text.indexOf(`
`, offset)) >= 0) {
      append(text.slice(offset, newline));
      const line = parts.join("");
      parts = [];
      offset = newline + 1;
      bytes = 0;
      if (line.trim())
        yield JSON.parse(line);
    }
    if (offset < text.length)
      append(text.slice(offset));
  }
  append(decoder.end());
  if (parts.join("").trim())
    throw new Error("Session has an incomplete trailing record, flush before capture");
}
function boundedJson(value, subject) {
  const text = JSON.stringify(value);
  if (text === undefined)
    throw new Error(`${subject} must be JSON`);
  if (Buffer.byteLength(text) > MAX_SESSION_RECORD_BYTES)
    throw new Error(`${subject} exceeds 64 MiB streaming value bound`);
  return text;
}
function rowsFromFile(path) {
  return jsonLines(fileBuffers(path));
}
function writeAll(fd, bytes) {
  const value = typeof bytes === "string" ? Buffer.from(bytes) : bytes;
  let offset = 0;
  while (offset < value.length)
    offset += writeSync(fd, value, offset, value.length - offset);
}
function writeJsonRows(path, rows) {
  const fd = openSync(path, "wx", 384);
  try {
    for (const row of rows)
      writeAll(fd, JSON.stringify(row) + `
`);
  } finally {
    closeSync(fd);
  }
}
function* stringRows(value) {
  let offset = 0;
  while (offset < value.length) {
    const newline = value.indexOf(`
`, offset);
    const end = newline < 0 ? value.length : newline;
    const line = value.slice(offset, end);
    if (line.trim())
      yield JSON.parse(line);
    offset = end + 1;
  }
}
function* verifiedObjectBuffers(path, id) {
  const hash = createHash("sha256");
  for (const bytes of fileBuffers(path)) {
    hash.update(bytes);
    yield bytes;
  }
  if (hash.digest("hex") !== id)
    throw new Error(`Corrupt object ${id}`);
}

// src/codex-builtins.ts
var codexBuiltinNames = [
  "exec_command",
  "shell",
  "shell_command",
  "apply_patch",
  "exec",
  "write_stdin",
  "view_image",
  "update_plan",
  "get_goal",
  "create_goal",
  "update_goal",
  "request_user_input",
  "request_user_input_async",
  "tool_search",
  "web_search",
  "js",
  "js_repl",
  "js_reset",
  "list_agents",
  "spawn_agent",
  "followup_task",
  "send_message",
  "wait",
  "wait_agent",
  "sleep"
];
var builtins = new Set(codexBuiltinNames);
function codexBuiltinName(name) {
  if (builtins.has(name))
    return name;
  const match = /^(functions|collaboration|clock|mcp__node_repl|mcp__cua_repl)\.([a-z_]+)$/.exec(name);
  return match && builtins.has(match[2]) ? match[2] : undefined;
}

// src/codex-calls.ts
import { closeSync as closeSync2, mkdtempSync, openSync as openSync2, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as join2 } from "node:path";
function* groupCodexCalls(rows) {
  let head, content = [];
  const outstanding = new Set;
  let directory, fd;
  const close = () => {
    if (fd !== undefined) {
      closeSync2(fd);
      fd = undefined;
    }
  };
  try {
    for (const row of rows) {
      const blocks = Array.isArray(row.content) ? row.content : [];
      if (row.role === "assistant" && (head || blocks.some((b) => b.type === "toolCall"))) {
        head ??= row;
        for (const block of blocks) {
          if (block.type === "toolCall") {
            const id = String(block.id);
            if (outstanding.has(id))
              throw new Error("CODEX_DUPLICATE_CALL " + id);
            outstanding.add(id);
          }
          content.push(block);
        }
      } else if (head && row.role === "toolResult") {
        if (!outstanding.delete(String(row.toolCallId)))
          throw new Error("CODEX_UNPAIRED_OUTPUT " + row.toolCallId);
        if (outstanding.size) {
          directory ??= mkdtempSync(join2(tmpdir(), "agent-go-parallel-"));
          fd ??= openSync2(join2(directory, "results.jsonl"), "w", 384);
          writeAll(fd, JSON.stringify(row) + `
`);
        } else {
          yield { ...head, content, stopReason: "toolUse" };
          if (fd !== undefined) {
            close();
            yield* rowsFromFile(join2(directory, "results.jsonl"));
          }
          yield row;
          head = undefined;
          content = [];
        }
      } else {
        if (head)
          throw new Error("CODEX_UNFLUSHED_TURN unexpected message during parallel calls");
        yield row;
      }
    }
    if (head)
      throw new Error("CODEX_UNFLUSHED_TURN pending parallel calls");
  } finally {
    close();
    if (directory)
      rmSync(directory, { recursive: true, force: true });
  }
}

// src/codex-rollout.ts
import { closeSync as closeSync4, existsSync, fstatSync as fstatSync2, readSync as readSync2, realpathSync as realpathSync2, unlinkSync, openSync as openSync4, writeFileSync } from "node:fs";
import { createHash as createHash2 } from "node:crypto";
import { basename, dirname as dirname2, isAbsolute as isAbsolute2, join as join5, resolve as resolve3 } from "node:path";
import { homedir as homedir2 } from "node:os";

// src/paths.ts
import { isAbsolute, relative, resolve as resolve2, sep, dirname, join as join3 } from "node:path";
import { lstatSync, readlinkSync, realpathSync } from "node:fs";

// src/pem-markers.ts
function quotedPemMarker(text, start, length, final = true) {
  const quote = text[start - 1];
  if (!['"', "'", "`"].includes(quote))
    return;
  let opening = start - 1;
  while (opening > 0 && text[opening - 1] === "\\")
    opening--;
  const escapes = start - 1 - opening;
  if (escapes > 32)
    return;
  const before = text.slice(Math.max(0, opening - 128), opening);
  if (!/(?:[=(:,\[]|\breturn|\bcase)\s*$/.test(before))
    return;
  const after = start + length;
  const closing = /^(\\*)(["'`])/.exec(text.slice(after, after + 34));
  if (!closing)
    return !final && after + 34 > text.length ? "pending" : undefined;
  if (closing[1].length !== escapes || closing[2] !== quote)
    return;
  const end = after + closing[0].length;
  const tail = text.slice(end, end + 512).replace(/\\+[rn]/g, `
`);
  if (!/^\s*(?:[;,\])}]|$)/.test(tail))
    return;
  const newline = tail.indexOf(`
`);
  if (newline >= 0) {
    const next = tail.slice(newline + 1).split(`
`).map((line) => line.trim()).find(Boolean);
    if (next && /^(?:[A-Za-z0-9+/=]{4,}["'`}\],;]*$|Proc-Type:|DEK-Info:)/.test(next))
      return;
    if (!next && text.length > end + 512)
      return;
    if (!next && !final)
      return "pending";
  } else if (!final && tail.trim().length < 8)
    return "pending";
  return { opening: start - 1, closing: end - 1 };
}

// src/paths.ts
function inside(root, path) {
  const tail = relative(resolve2(root), resolve2(path));
  return tail === "" || !tail.startsWith(`..${sep}`) && tail !== ".." && !isAbsolute(tail);
}
function absoluteLinkTail(boundary, root, target) {
  for (const spelling of [boundary, resolve2(root)]) {
    if (target === spelling)
      return "";
    const prefix = spelling.endsWith(sep) ? spelling : spelling + sep;
    if (target.startsWith(prefix))
      return target.slice(prefix.length);
  }
}
function portableLinkTarget(root, path, target) {
  if (!isAbsolute(target))
    return target;
  const tail = absoluteLinkTail(realpathSync(root), root, target);
  if (tail === undefined)
    return;
  return [relative(dirname(path), root), tail].filter(Boolean).join(sep) || ".";
}
function containedLink(root, path, target) {
  const boundary = realpathSync(root);
  let current = join3(boundary, relative(resolve2(root), dirname(path)));
  let pending = target.split(sep);
  if (isAbsolute(target)) {
    const tail = absoluteLinkTail(boundary, root, target);
    if (tail === undefined)
      return false;
    current = boundary;
    pending = tail.split(sep);
  }
  let expansions = 0;
  while (pending.length) {
    const component = pending.shift();
    if (!component || component === ".")
      continue;
    if (component === "..") {
      current = dirname(current);
    } else {
      const next = join3(current, component);
      let symbolic = false;
      try {
        symbolic = lstatSync(next).isSymbolicLink();
      } catch (error) {
        if (error.code !== "ENOENT")
          throw error;
      }
      if (symbolic) {
        if (++expansions > 40)
          throw new Error("Cyclic symbolic link");
        const nested = readlinkSync(next);
        if (isAbsolute(nested)) {
          const tail = absoluteLinkTail(boundary, root, nested);
          if (tail === undefined)
            return false;
          current = boundary;
          pending = [...tail.split(sep), ...pending];
        } else
          pending = [...nested.split(sep), ...pending];
      } else
        current = next;
    }
    if (!inside(boundary, current))
      return false;
  }
  return true;
}
function isExternalConfigLink(root, path) {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true && !containedLink(root, path, readlinkSync(path));
}
function assertContainedLink(root, path, target) {
  if (!containedLink(root, path, target))
    throw new Error("Symbolic link escapes destination");
}
function relocateText(text, mappings) {
  const ordered = [...mappings].sort((a, b) => b[0].length - a[0].length);
  if (!ordered.length)
    return text;
  const pattern = ordered.map(([from]) => from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return text.replace(new RegExp(pattern, "g"), (match, offset) => {
    const next = text[offset + match.length];
    if (next && !/[/\\\s"'`)\]},:;<]/.test(next))
      return match;
    return ordered.find(([from]) => from === match)[1];
  });
}
function relocate(value, mappings) {
  if (typeof value === "string")
    return relocateText(value, mappings);
  if (Array.isArray(value))
    return value.map((item) => relocate(item, mappings));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (key === "arguments" && typeof item === "string") {
        try {
          const parsed = JSON.parse(item);
          const mapped = relocate(parsed, mappings);
          if (JSON.stringify(parsed) !== JSON.stringify(mapped))
            return [key, JSON.stringify(mapped)];
        } catch {}
      }
      return [key, relocate(item, mappings)];
    }));
  }
  return value;
}
function scrubText(text) {
  const start = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi;
  const ending = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/gi;
  let count = 0, cursor = 0, clean = "";
  for (let match = start.exec(text);match; match = start.exec(text)) {
    let end = match.index + match[0].length;
    if (match[0].startsWith("-----")) {
      if (quotedPemMarker(text, match.index, match[0].length))
        continue;
      ending.lastIndex = end;
      const last = ending.exec(text);
      if (!last)
        throw new Error("Unterminated private key cannot be safely captured");
      end = last.index + last[0].length;
    }
    clean += text.slice(cursor, match.index) + "[REDACTED]";
    count++;
    cursor = end;
    start.lastIndex = end;
  }
  return { text: clean + text.slice(cursor), count };
}
function scrubJson(value) {
  if (typeof value === "string") {
    const result = scrubText(value);
    return { value: result.text, count: result.count };
  }
  if (value === null || typeof value !== "object")
    return { value, count: 0 };
  let count = 0;
  const entries = Object.entries(value).map(([key, item]) => {
    if (/^(api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|secret)$/i.test(key) && typeof item === "string" && item.length > 0) {
      count++;
      return [key, "[REDACTED]"];
    }
    const result = scrubJson(item);
    count += result.count;
    return [key, result.value];
  });
  return { value: Array.isArray(value) ? entries.map(([, item]) => item) : Object.fromEntries(entries), count };
}

// src/session-spool.ts
import { closeSync as closeSync3, openSync as openSync3 } from "node:fs";
import { join as join4 } from "node:path";
function openMessageOutput(spool) {
  const output = openSync3(spool.messagesPath, "wx", 384);
  let positions;
  let index = 0;
  return {
    emit(message, disposition) {
      if (message.content === undefined)
        throw new Error("Projected message lacks content");
      if (disposition?.capsuleHostContext || disposition?.capsuleCompactionContext) {
        if (message.role !== "user")
          throw new Error("A conversation display disposition requires a user-role provider message");
        if (positions === undefined) {
          spool.messagePositionsPath = join4(spool.directory, "message-positions.jsonl");
          positions = openSync3(spool.messagePositionsPath, "wx", 384);
        }
        const coordinate = [index, disposition.capsuleCompactionContext ? "summary" : "hidden"];
        writeAll(positions, JSON.stringify(coordinate) + `
`);
      }
      writeAll(output, JSON.stringify(message) + `
`);
      index++;
    },
    close() {
      try {
        closeSync3(output);
      } finally {
        if (positions !== undefined)
          closeSync3(positions);
      }
    }
  };
}
function* applyMessagePositions(messages, positions) {
  const cursor = positions[Symbol.iterator]();
  try {
    let next = cursor.next();
    let index = 0;
    for (const message of messages) {
      if (!next.done && next.value[0] === index) {
        const kind = next.value[1];
        if (!message || typeof message !== "object" || Array.isArray(message) || message.role !== "user" || kind !== "summary" && kind !== "hidden")
          throw new Error("Invalid captured message position");
        yield { ...message, ...kind === "summary" ? { capsuleCompactionContext: true } : { capsuleHostContext: true } };
        next = cursor.next();
      } else
        yield message;
      index++;
    }
    if (!next.done)
      throw new Error("Invalid captured message position");
  } finally {
    cursor.return?.();
  }
}

// src/harness-compatibility.ts
var verifiedVersions = { pi: "1.5.2", dsh: "0.2.2-rc.3", codex: "0.135.0", claude: "2.1.332" };
function versionTier(harness, version) {
  if (!Object.hasOwn(verifiedVersions, harness))
    return "unsupported";
  const baseline = verifiedVersions[harness];
  if (version === baseline)
    return "verified-exact";
  if (typeof version !== "string")
    return "unsupported";
  const identifier = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  return version.length <= 128 && identifier.test(version) ? "compatible-structural" : "unsupported";
}
var nativeExtensions = ["message-metadata", "tool-annotations", "telemetry-event", "ignorable-event"];
function recordExtension(target, feature) {
  const features = target.nativeExtensions ??= [];
  if (!features.includes(feature))
    features.push(feature);
}
var semanticFields = new Set(("role message messages content text input_text output_text encrypted_content thinking reasoning " + "call_id tool_call_id tool_use_id arguments input output result results tool_calls tool_use tool_result " + "replacement_history history history_base items item num_turns operations delta ops patch " + "parent_id parent_uuid logical_parent_uuid request_ref api_block_index is_compact_summary compact_metadata " + "schema_version rollout_version command commands prompt tool tool_name tools calls args invocation " + "payload_bytes ciphertext frame surface_op body user_body agent_body blob binary encoded bytes " + "cmd argv shell script executable code stdin stdout stderr instruction instructions turns conversation").split(" "));
function normalized(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[-.]/g, "_").toLowerCase();
}
function semanticKind(value) {
  return /(?:^|[^a-z0-9])(?:user|assistant|developer|invocation|mutation|surface|prompt|message|messages|reasoning|history|compaction|compact|compacted|checkpoint|barrier|rollback|rolled_back|rewind|truncate|replace|replacement|delete|reset|call|result|output|turn|step|task|tool_use|tool_call|session_meta)(?:[^a-z0-9]|$)/.test(normalized(value));
}
var labels = new Set(("type kind subtype event operation action op status state level theme label peer server source effort " + "created_at updated_at timestamp unit category color channel mode version").split(" "));
function peripheralMetadata(kind, fields) {
  if (typeof kind !== "string" || !/^[a-zA-Z][a-zA-Z0-9_.:-]{0,127}$/.test(kind) || semanticKind(kind))
    return false;
  function inspect(value, depth, key) {
    if (typeof value === "string")
      return !!key && labels.has(key) && /^[a-zA-Z0-9_.:+-]{1,128}$/.test(value);
    if (!value || typeof value !== "object")
      return true;
    if (depth > 32)
      return false;
    if (Array.isArray(value))
      return value.every((v) => inspect(v, depth + 1));
    return Object.entries(value).every(([key, child]) => {
      const field = normalized(key);
      if (semanticFields.has(field))
        return false;
      if (["type", "kind", "subtype", "event", "operation", "action", "op"].includes(field) && typeof child === "string" && semanticKind(child))
        return false;
      return inspect(child, depth + 1, field);
    });
  }
  return inspect(fields, 0);
}

class PeripheralEventLog {
  count = 0;
  kinds = new Set;
  record(kind) {
    this.count++;
    if (this.kinds.size < 8)
      this.kinds.add(kind);
  }
  get present() {
    return this.count > 0;
  }
  notes() {
    return this.count ? [`Retained ${this.count} peripheral record(s) in the native archive. Prompt view omits metadata such as ${[...this.kinds].join(", ")}.`] : [];
  }
}

// src/codex-rollout.ts
var CODEX_VERSION = verifiedVersions.codex;
var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function codexId(id) {
  if (uuid.test(id))
    return id;
  const hex = createHash2("sha256").update("agent-go/codex/session/" + id).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}
function isolatedCodexDestination(destination, host = "Codex") {
  let path = resolve3(destination);
  const suffix = [];
  while (!existsSync(path)) {
    suffix.unshift(basename(path));
    path = dirname2(path);
  }
  const target = join5(realpathSync2(path), ...suffix);
  const roots = host === "Codex" ? [join5(homedir2(), ".codex"), process.env.CODEX_HOME] : [join5(homedir2(), ".claude"), process.env.CLAUDE_CONFIG_DIR];
  for (const root of roots.filter((s) => !!s && isAbsolute2(s))) {
    if (inside(existsSync(root) ? realpathSync2(root) : root, target))
      throw new Error("Choose an isolated destination outside the active " + host + " home");
  }
}
function codexSessionPath(id, timestamp) {
  const instant = new Date(typeof timestamp === "string" || typeof timestamp === "number" ? timestamp : 0);
  const iso = Number.isNaN(+instant) ? codexTimestamp : instant.toISOString();
  return join5("state", "codex", "sessions", iso.slice(0, 4), iso.slice(5, 7), iso.slice(8, 10), "rollout-" + iso.slice(0, 19).replaceAll(":", "-") + "-" + id + ".jsonl");
}

class CodexRolloutError extends Error {
  code;
  constructor(code, detail) {
    super(code + " " + detail);
    this.code = code;
    this.name = "CodexRolloutError";
  }
}
function reject(code, detail) {
  throw new CodexRolloutError(code, detail);
}
function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function field(row, key) {
  const value = row[key];
  if (typeof value !== "string")
    reject("CODEX_INVALID_FIELD", key);
  return value;
}
function validateCodexRow(row, first) {
  if (!record(row) || typeof row.timestamp !== "string" || !Number.isFinite(Date.parse(row.timestamp)) || !record(row.payload))
    reject("CODEX_INVALID_ENVELOPE", "timestamp and payload required");
  const p = row.payload;
  if (first) {
    if (row.type !== "session_meta" || !uuid.test(field(p, "id")) || !field(p, "cwd") || !field(p, "originator") || !field(p, "timestamp"))
      reject("CODEX_INVALID_HEADER", "expected rollout session_meta");
    if (p.history_base != null)
      reject("CODEX_EXTERNAL_HISTORY_BASE", "rollout depends on an inherited prefix in another file; choose a self-contained checkpoint");
    if (p.schema_version !== undefined || p.rollout_version !== undefined)
      reject("CODEX_UNKNOWN_FORMAT", "unrecognized explicit rollout format");
    if (versionTier("codex", p.cli_version) === "unsupported")
      reject("CODEX_UNSUPPORTED_VERSION", String(p.cli_version));
  } else if (row.type === "session_meta")
    reject("CODEX_INVALID_HEADER", "duplicate session metadata");
  else if (!["response_item", "compacted", "turn_context", "event_msg", "world_state", "inter_agent_communication_metadata", "token_usage_record"].includes(String(row.type)) && !peripheralMetadata(row.type, p))
    reject("CODEX_UNKNOWN_ROLLOUT_ITEM", String(row.type));
  if (row.type === "event_msg" && !observedEvents.has(String(p.type)) && !rawResponseCompleted(p) && !metricEvent(p) && !declarativeItem(p))
    reject("CODEX_UNSUPPORTED_EVENT", String(p.type));
  if (row.type === "response_item" && !declarativeItem(p) && !["message", "agent_message", "compaction", "reasoning", "function_call", "custom_tool_call", "function_call_output", "custom_tool_call_output"].includes(String(p.type)))
    reject("CODEX_UNSUPPORTED_RESPONSE_ITEM", String(p.type));
  return p;
}
var observedEvents = new Set("task_started turn_started task_complete turn_complete token_count agent_message user_message agent_reasoning agent_reasoning_raw_content context_compacted exec_command_begin exec_command_end exec_command_output_delta terminal_interaction patch_apply_begin patch_apply_end turn_diff item_started item_completed plan_update warning error stream_error turn_aborted web_search_begin web_search_end mcp_tool_call_begin mcp_tool_call_end view_image_tool_call agent_reasoning_section_break agent_message_delta model_reroute thread_name_updated thread_goal_updated thread_settings_applied".split(" "));
function rawResponseCompleted(p) {
  if (p.type !== "raw_response_completed" || typeof p.response_id !== "string" || !Object.keys(p).every((key) => ["type", "response_id", "token_usage", "usage_metadata", "guardian"].includes(key)))
    return false;
  if (p.token_usage != null) {
    const required = ["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens", "total_tokens"];
    if (!record(p.token_usage) || !required.every((key) => Number.isSafeInteger(p.token_usage[key])) || !Object.entries(p.token_usage).every(([key, value]) => [...required, "cache_write_input_tokens"].includes(key) && Number.isSafeInteger(value)))
      return false;
  }
  if (p.usage_metadata != null && (!record(p.usage_metadata) || !Object.keys(p.usage_metadata).every((key) => ["amount", "metadata"].includes(key)) || p.usage_metadata.amount != null && typeof p.usage_metadata.amount !== "string"))
    return false;
  return p.guardian == null || record(p.guardian) && typeof p.guardian.parent_turn_id === "string" && typeof p.guardian.model === "string" && (p.guardian.incomplete_error === undefined || typeof p.guardian.incomplete_error === "boolean") && Object.keys(p.guardian).every((key) => ["parent_turn_id", "model", "incomplete_error"].includes(key));
}
function metricEvent(p) {
  return typeof p.type === "string" && /^telemetry[._][a-z][a-z0-9_]{0,63}$/.test(p.type) && Object.keys(p).every((key) => key === "type" || key === "metrics") && record(p.metrics) && Object.values(p.metrics).every((value) => typeof value === "number" && Number.isFinite(value));
}
function customToolFormat(value) {
  if (!record(value))
    return false;
  if (value.type === "text")
    return Object.keys(value).every((key) => key === "type");
  return value.type === "grammar" && ["lark", "regex"].includes(String(value.syntax)) && typeof value.definition === "string" && Object.keys(value).every((key) => ["type", "syntax", "definition"].includes(key));
}
function toolDeclaration(value, depth = 0) {
  if (depth > 32)
    return false;
  if (typeof value === "string")
    return /^[a-zA-Z_][a-zA-Z0-9_.-]{0,127}$/.test(value);
  if (!record(value))
    return false;
  if (value.type === "namespace")
    return typeof value.name === "string" && !!value.name && (value.description === undefined || typeof value.description === "string") && Array.isArray(value.tools) && value.tools.every((tool) => toolDeclaration(tool, depth + 1)) && Object.keys(value).every((key) => ["type", "name", "description", "tools"].includes(key));
  const { name, type, description, parameters, input_schema, strict, defer_loading, namespace, format, ...rest } = value;
  if (type === "function" && name === undefined && record(rest.function) && Object.keys(value).every((k) => k === "type" || k === "function"))
    return toolDeclaration(rest.function, depth + 1);
  return typeof name === "string" && !!name && (type === undefined || ["function", "custom"].includes(String(type))) && (description === undefined || typeof description === "string") && (parameters === undefined || record(parameters)) && (input_schema === undefined || record(input_schema)) && (strict === undefined || typeof strict === "boolean") && (defer_loading === undefined || typeof defer_loading === "boolean") && (format === undefined || type === "custom" && customToolFormat(format)) && (namespace === undefined || typeof namespace === "string") && peripheralMetadata("declaration", rest);
}
function declarativeItem(p) {
  if (["call_id", "replacement_history", "num_turns", "content", "arguments", "output"].some((k) => (k in p)))
    return false;
  const { type, tools, role, reasoning, ...fields } = p;
  if (type === "additional_tools" && (role === undefined || role === "developer") && (tools === undefined || Array.isArray(tools) && tools.every((tool) => toolDeclaration(tool)))) {
    const { id, ...metadata } = fields;
    return (id === undefined || typeof id === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(id)) && peripheralMetadata(type, metadata);
  }
  if (type === "configuration_update" && role === undefined && (reasoning === undefined || record(reasoning)))
    return peripheralMetadata(type, { ...fields, settings: reasoning });
  return peripheralMetadata(type, p);
}
function projectCodexItem(p, pending, emit, covered = false) {
  const time = 0;
  if (declarativeItem(p))
    return;
  if (p.type === "compaction" && typeof p.encrypted_content === "string" && !("replacement_history" in p))
    return;
  if (p.type === "compaction")
    reject("CODEX_INVALID_COMPACTION", "expected provider compaction token; cannot infer replacement history");
  if (p.type === "agent_message") {
    if (!Array.isArray(p.content))
      reject("CODEX_INVALID_MESSAGE", "expected agent_message content");
    return;
  }
  if (p.type === "message") {
    const role = field(p, "role");
    if (!["user", "assistant", "developer", "system"].includes(role) || !Array.isArray(p.content))
      reject("CODEX_INVALID_MESSAGE", role);
    const content = p.content.map((item) => {
      if (!record(item))
        reject("CODEX_INVALID_CONTENT", "expected object");
      if (["input_text", "output_text"].includes(String(item.type)))
        return { type: "text", text: field(item, "text") };
      if (item.type === "input_image")
        return item;
      return reject("CODEX_UNKNOWN_CONTENT", String(item.type));
    });
    for (const message of desktopMessages([{ role: role === "developer" ? "system" : role, content, timestamp: time, ...role === "user" && p.capsuleCompactionContext === true ? { capsuleCompactionContext: true } : {}, ...role === "assistant" ? { stopReason: "stop" } : {} }]))
      emit(message);
  } else if (p.type === "reasoning") {
    const parts = Array.isArray(p.summary) && p.summary.length ? p.summary : p.content ?? p.summary ?? [];
    if (!Array.isArray(parts))
      reject("CODEX_INVALID_REASONING", "expected text blocks");
    const summary = parts.map((item) => record(item) ? field(item, "text") : reject("CODEX_INVALID_REASONING", "summary text")).join(`
`);
    emit({ role: "assistant", content: [{ type: "thinking", thinking: summary, codexReasoning: p }], timestamp: time, stopReason: "stop" });
  } else if (p.type === "function_call" || p.type === "custom_tool_call") {
    const id = field(p, "call_id"), name = field(p, "name");
    if (!id || !name)
      reject("CODEX_INVALID_FIELD", "tool name and call_id must be nonempty");
    if (!covered && pending.has(id))
      reject("CODEX_DUPLICATE_CALL", id);
    let args;
    if (p.type === "custom_tool_call")
      args = { input: field(p, "input") };
    else
      try {
        args = JSON.parse(field(p, "arguments"));
      } catch {
        reject("CODEX_MALFORMED_ARGUMENTS", name);
      }
    if (!record(args))
      reject("CODEX_MALFORMED_ARGUMENTS", name);
    const qualified = typeof p.namespace === "string" ? p.namespace + "." + name : name;
    const toolName = codexBuiltinName(qualified) ?? qualified;
    if (!covered)
      pending.set(id, toolName);
    emit({ role: "assistant", content: [{ type: "toolCall", id, name: toolName, arguments: args }], timestamp: time, stopReason: "toolUse" });
  } else if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
    if (covered && p.type === "function_call_output" && p.call_id == null) {
      const metadata = p.internal_chat_message_metadata_passthrough;
      if (typeof p.name !== "string" || !p.name || typeof p.output !== "string" || ["id", "namespace"].some((key) => p[key] != null && (typeof p[key] !== "string" || !p[key])) || !Object.keys(p).every((key) => ["type", "id", "call_id", "name", "namespace", "output", "internal_chat_message_metadata_passthrough"].includes(key)) || metadata != null && (!record(metadata) || !Object.keys(metadata).every((key) => ["turn_id", "create_time"].includes(key)) || metadata.turn_id != null && typeof metadata.turn_id !== "string" || metadata.create_time != null && (typeof metadata.create_time !== "number" || !Number.isFinite(metadata.create_time))))
        reject("CODEX_INVALID_OUTPUT", "invalid covered named observation");
      return;
    }
    const id = field(p, "call_id"), name = pending.get(id);
    if (!name && !covered)
      reject("CODEX_UNPAIRED_OUTPUT", id);
    if (!covered)
      pending.delete(id);
    const result = p.output;
    const content = typeof result === "string" ? [{ type: "text", text: result }] : Array.isArray(result) ? result.map((block) => record(block) && ["input_text", "output_text"].includes(String(block.type)) ? { type: "text", text: field(block, "text") } : block) : reject("CODEX_INVALID_OUTPUT", id);
    const isError = typeof result === "string" && (/(?:Process exited with code |^Exit code: )(?!0\b)-?\d+/m.test(result) || /^apply_patch verification failed/.test(result));
    emit({ role: "toolResult", toolName: name ?? "", toolCallId: id, content, isError, timestamp: time });
  } else
    reject("CODEX_UNSUPPORTED_RESPONSE_ITEM", String(p.type));
}
function replacementItems(p) {
  if (Array.isArray(p.replacement_history) && p.replacement_history.every(record))
    return p.replacement_history;
  if (p.replacement_history == null && typeof p.message === "string" && p.message.trim())
    return [{ type: "message", role: "user", capsuleCompactionContext: true, content: [{ type: "input_text", text: p.message }] }];
  return reject("CODEX_LEGACY_COMPACTION", "cannot reconstruct compacted context: missing readable summary or valid replacement history");
}
function latestCodexCompaction(path) {
  const fd = openSync4(path, "r");
  try {
    let position = fstatSync2(fd).size;
    const size = position;
    let parts = [], length = 0;
    while (position > 0) {
      const amount = Math.min(64 * 1024, position), bytes = Buffer.allocUnsafe(amount), end = position;
      position -= amount;
      if (readSync2(fd, bytes, 0, amount, position) !== amount)
        return;
      if (end === size && bytes[amount - 1] !== 10)
        return;
      for (let right = amount;right > 0; ) {
        const newline = bytes.lastIndexOf(10, right - 1), part = bytes.subarray(newline + 1, right);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES)
          return;
        if (part.length)
          parts.push(part);
        if (newline < 0)
          break;
        const line = parts.length === 1 ? parts[0].toString("utf8") : Buffer.concat(parts.reverse(), length).toString("utf8");
        parts = [];
        length = 0;
        right = newline;
        if (!line.trim())
          continue;
        let row;
        try {
          row = JSON.parse(line);
        } catch {
          return;
        }
        if (row?.type === "compacted")
          return record(row.payload) ? { offset: position + newline + 1, payload: row.payload } : undefined;
      }
    }
  } finally {
    closeSync4(fd);
  }
}
function completeCodexCompaction(p, historyMode) {
  if (!Array.isArray(p.replacement_history) || !p.replacement_history.every(record) || !Number.isSafeInteger(p.window_number) || Number(p.window_number) < 0 || !record(p.resume_metadata) && historyMode !== "paginated")
    return false;
  const allowed = [
    "message",
    "replacement_history",
    "replacement_history_metadata",
    "guardian_history",
    "retained_context",
    "mcp_resource_origins",
    "window_number",
    "first_window_id",
    "previous_window_id",
    "window_id",
    "compaction_response_id",
    "latest_token_usage_record",
    "resume_metadata"
  ];
  if (!Object.keys(p).every((key) => allowed.includes(key)) || p.replacement_history_metadata != null && (!Array.isArray(p.replacement_history_metadata) || p.replacement_history_metadata.length !== p.replacement_history.length || !p.replacement_history_metadata.every(record)) || p.guardian_history != null && !Array.isArray(p.guardian_history) || ["retained_context", "mcp_resource_origins", "latest_token_usage_record", "resume_metadata"].some((key) => p[key] != null && !record(p[key])))
    reject("CODEX_INVALID_COMPACTION", "invalid checkpoint companion metadata");
  return true;
}
function* codexProjectionRows(path) {
  const checkpoint = latestCodexCompaction(path);
  let position = 0, boundary, first = true;
  function* chunks() {
    for (const bytes of fileBuffers(path))
      for (let start = 0;start < bytes.length; ) {
        const newline = bytes.indexOf(10, start), end = newline < 0 ? bytes.length : newline + 1;
        position += end - start;
        yield bytes.subarray(start, end);
        start = end;
      }
  }
  for (const row of jsonLines(chunks())) {
    if (first) {
      first = false;
      yield { row, covered: false };
      if (checkpoint && completeCodexCompaction(checkpoint.payload, row?.payload?.history_mode))
        boundary = checkpoint.offset;
      continue;
    }
    yield { row, covered: boundary !== undefined && position <= boundary };
  }
}
function dynamicToolNames(value, prefix = "") {
  if (!Array.isArray(value))
    return [];
  return value.filter(record).flatMap((tool) => typeof tool.name !== "string" ? [] : tool.type === "namespace" ? dynamicToolNames(tool.tools, prefix + tool.name + ".") : [prefix + tool.name]);
}
function captureCodexSpool(session, directory, originalSession = session) {
  const sourceStamp = stamp(session), nativePath = join5(directory, "native.jsonl"), messagesPath = join5(directory, "messages.jsonl");
  const headerPath = join5(directory, "header.json"), modelPath = join5(directory, "model.json");
  const native = openSync4(nativePath, "wx", 384);
  const ungroupedPath = join5(directory, "source-messages.jsonl");
  let messages = openSync4(ungroupedPath, "wx", 384);
  const pending = new Map;
  const extensions = {};
  const notes = [];
  const peripheral = new PeripheralEventLog;
  let sourceVersion = CODEX_VERSION;
  let header, model = {}, openTurn = false;
  const emit = (row) => writeAll(messages, JSON.stringify(row) + `
`);
  try {
    for (const { row, covered } of codexProjectionRows(session)) {
      const p = validateCodexRow(row, !header);
      writeAll(native, JSON.stringify(row) + `
`);
      if (row.type === "session_meta") {
        sourceVersion = field(p, "cli_version");
        notes.push("Official Codex " + sourceVersion + " rollout. Receiver supplies executable tools and authorization.");
        if (Array.isArray(p.dynamic_tools) && p.dynamic_tools.some((tool) => record(tool) && (tool.annotations !== undefined || tool.annotation !== undefined)))
          recordExtension(extensions, "tool-annotations");
        const dynamic = dynamicToolNames(p.dynamic_tools);
        const base = record(p.base_instructions) ? field(p.base_instructions, "text") : "";
        const sessions = dirname2(dirname2(dirname2(dirname2(resolve3(originalSession)))));
        header = { systemPrompt: base, ...sessions.endsWith("/sessions") ? { agentGoCodexHome: dirname2(sessions) } : {}, agentGoToolDialect: { version: 1, harness: "codex", provenance: "pinned-rollout", builtins: [...codexBuiltinNames], custom: dynamic } };
        model = { provider: p.model_provider ?? "openai", api: "openai-responses" };
      } else if (row.type === "turn_context") {
        model = { ...model, ...typeof p.model === "string" ? { modelId: p.model } : {}, ...p.effort ? { effort: p.effort } : {} };
      } else if (row.type === "response_item") {
        if (declarativeItem(p) || p.type === "compaction") {
          recordExtension(extensions, "ignorable-event");
          if (!["additional_tools", "configuration_update", "compaction"].includes(String(p.type)))
            peripheral.record(String(p.type));
        }
        projectCodexItem(p, pending, covered ? () => {} : emit, covered);
      } else if (row.type === "compacted") {
        if (covered)
          continue;
        const replacement = replacementItems(p);
        if (!Array.isArray(p.replacement_history)) {
          const note = "Legacy compaction provided a readable summary without a replacement list. The cross-harness view resumes from that summary.";
          if (!notes.includes(note))
            notes.push(note);
        }
        closeSync4(messages);
        messages = openSync4(ungroupedPath, "w", 384);
        pending.clear();
        for (const item of replacement)
          projectCodexItem(item, pending, emit);
        if (record(p.resume_metadata)) {
          const settings = p.resume_metadata.previous_turn_settings;
          if (record(settings))
            model = { ...model, ...typeof settings.model === "string" ? { modelId: settings.model } : {}, ...settings.effort ? { effort: settings.effort } : {} };
          const dynamic = p.resume_metadata.dynamic_tools;
          if (header && record(dynamic) && Array.isArray(dynamic.tools) && record(header.agentGoToolDialect))
            header.agentGoToolDialect = { ...header.agentGoToolDialect, custom: dynamicToolNames(dynamic.tools) };
        }
      } else if (row.type === "event_msg") {
        const kind = field(p, "type");
        if (metricEvent(p) || rawResponseCompleted(p))
          recordExtension(extensions, "telemetry-event");
        else if (!observedEvents.has(kind)) {
          recordExtension(extensions, "ignorable-event");
          peripheral.record(kind);
        }
        if (kind === "task_started" || kind === "turn_started")
          openTurn = true;
        if (["task_complete", "turn_complete", "turn_aborted"].includes(kind))
          openTurn = false;
      } else {
        recordExtension(extensions, "ignorable-event");
        if (!["world_state", "inter_agent_communication_metadata", "token_usage_record"].includes(String(row.type)))
          peripheral.record(String(row.type));
      }
    }
    notes.push(...peripheral.notes());
    if (!header)
      reject("CODEX_INVALID_HEADER", "empty rollout");
    if (openTurn || pending.size)
      reject("CODEX_UNFLUSHED_TURN", "complete or cancel the active turn before saving");
    assertStamp(session, sourceStamp);
    writeFileSync(headerPath, JSON.stringify(header), { mode: 384 });
    writeFileSync(modelPath, JSON.stringify(model), { mode: 384 });
  } finally {
    closeSync4(native);
    closeSync4(messages);
  }
  const spool = {
    version: 1,
    harness: "codex",
    harnessVersion: sourceVersion,
    ...extensions,
    directory,
    nativePath,
    messagesPath,
    headerPath,
    modelPath,
    notes,
    sourceStamp,
    memory: { payload: "bounded-records", recordLimitBytes: MAX_SESSION_RECORD_BYTES, index: "disk-backed", metadata: "surface positions, validator coordinates and v1 object identifiers" }
  };
  const output = openMessageOutput(spool);
  try {
    for (const row of groupCodexCalls(rowsFromFile(ungroupedPath))) {
      if (row.role === "user" && row.capsuleCompactionContext === true) {
        const { capsuleCompactionContext, ...message } = row;
        output.emit(message, { capsuleCompactionContext: true });
      } else
        output.emit(row);
    }
  } finally {
    output.close();
  }
  unlinkSync(ungroupedPath);
  return spool;
}
function codexSubmittedUser(event) {
  if (event.type === "user_message")
    return {
      text: field(event, "message"),
      media: [event.images, event.local_images, event.file_ids].some((items) => Array.isArray(items) && items.length > 0)
    };
  const item = event.item;
  if (event.type !== "item_completed" || !record(item) || item.type !== "UserMessage" || !Array.isArray(item.content))
    return;
  return {
    text: item.content.filter((part) => record(part) && part.type === "text").map((part) => String(part.text ?? "")).join(`
`),
    media: item.content.some((part) => !record(part) || part.type !== "text")
  };
}
function* codexTeachingMessages(rows) {
  let first = true, active = false;
  let submitted;
  const pending = new Map;
  function* flushUser() {
    if (!submitted)
      return;
    yield { role: "user", content: [{ type: "text", text: submitted.text }], timestamp: 0, ...submitted.media ? { teachingMedia: true } : {} };
    submitted = undefined;
  }
  for (const row of rows) {
    const item = validateCodexRow(row, first);
    first = false;
    const user = row.type === "event_msg" ? codexSubmittedUser(item) : undefined;
    if (user && !user.media && !humanInput(user.text))
      continue;
    if (user) {
      if (pending.size)
        reject("CODEX_UNFLUSHED_TURN", "new teaching turn with outstanding tools");
      if (submitted && submitted.event !== item.type && submitted.text === user.text) {
        submitted.media ||= user.media;
      } else {
        yield* flushUser();
        submitted = { ...user, event: item.type };
      }
      active = true;
    } else if (row.type === "event_msg" && ["task_complete", "turn_complete", "task_started", "turn_started", "turn_aborted"].includes(String(item.type))) {
      yield* flushUser();
      if (pending.size)
        reject("CODEX_UNFLUSHED_TURN", "incomplete teaching tool lifecycle");
      if (active && item.type === "turn_aborted")
        yield { role: "abortedCodexTurn", content: [] };
      active = false;
    } else if (active && row.type === "response_item") {
      if (item.type === "agent_message" || item.type === "reasoning" || item.type === "message" && item.role !== "assistant")
        continue;
      const emitted = [];
      projectCodexItem(item, pending, (message) => emitted.push(message));
      if (emitted.length) {
        yield* flushUser();
        yield* emitted;
      }
    }
  }
  yield* flushUser();
  if (pending.size)
    reject("CODEX_UNFLUSHED_TURN", "incomplete teaching tool lifecycle");
}
var codexTimestamp = "2000-01-01T00:00:00.000Z";
function* codexFromView(messages, cwd, sessionId, changes, desktopTime) {
  const row = (type, payload) => ({ timestamp: desktopTime ?? codexTimestamp, type, payload });
  yield row("session_meta", { id: codexId(sessionId), timestamp: desktopTime ?? codexTimestamp, cwd, originator: desktopTime ? "agent-capsule" : "codex_exec", cli_version: CODEX_VERSION, source: desktopTime ? "cli" : "exec" });
  let turn, ordinal = 0;
  const pending = new Map;
  for (const message of messages) {
    const role = String(message.role);
    const content = typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;
    if (!Array.isArray(content))
      reject("CODEX_INVALID_MESSAGE", role);
    const summary = role === "user" && message.capsuleCompactionContext === true;
    const submitted = role === "user" && !summary ? humanInput(content) : "";
    if (desktopTime && submitted) {
      if (turn)
        yield row("event_msg", { type: "task_complete", turn_id: turn, last_agent_message: null });
      turn = codexId(sessionId + "-turn-" + ++ordinal);
      yield row("event_msg", { type: "task_started", turn_id: turn });
    }
    if (role === "toolResult") {
      const id = field(message, "toolCallId"), kind = pending.get(id);
      if (!kind)
        reject("CODEX_UNPAIRED_OUTPUT", id);
      pending.delete(id);
      const output = content.map((block) => record(block) && block.type === "text" ? String(block.text) : JSON.stringify(block)).join(`
`);
      yield row("response_item", { type: kind + "_output", call_id: id, output });
      continue;
    }
    let texts = [];
    function* flush() {
      if (texts.length) {
        yield row("response_item", { type: "message", role: role === "system" ? "developer" : role, content: texts, ...summary ? { capsuleCompactionContext: true } : {} });
        texts = [];
      }
    }
    for (const block of content) {
      if (!record(block))
        reject("CODEX_INVALID_CONTENT", "expected object");
      if (block.type === "text")
        texts.push({ type: role === "assistant" ? "output_text" : "input_text", text: field(block, "text") });
      else if (block.type === "toolCall") {
        yield* flush();
        const name = field(block, "name"), id = field(block, "id"), args = block.arguments;
        const kind = name === "apply_patch" ? "custom_tool_call" : "function_call";
        pending.set(id, kind);
        yield row("response_item", { type: kind, name, call_id: id, ...kind === "custom_tool_call" && record(args) ? { input: field(args, "input") } : { arguments: JSON.stringify(args) } });
      } else if (block.type === "thinking") {
        yield* flush();
        if (record(block.codexReasoning))
          yield row("response_item", block.codexReasoning);
        else {
          const summary = typeof block.thinking === "string" ? block.thinking : "";
          if (summary)
            yield row("response_item", { type: "reasoning", summary: [{ type: "summary_text", text: summary }] });
          changes.push("Original provider reasoning metadata stays in source-native.jsonl. Readable summary retained.");
        }
        if (desktopTime && typeof block.thinking === "string" && block.thinking.trim())
          yield row("event_msg", { type: "agent_reasoning", text: block.thinking });
      } else
        reject("CODEX_UNKNOWN_CONTENT", String(block.type));
    }
    yield* flush();
    if (desktopTime && role === "assistant") {
      const text = content.filter((part) => record(part) && part.type === "text").map((part) => part.text).join(`
`);
      if (text)
        yield row("event_msg", { type: "agent_message", message: text });
    }
    if (submitted)
      yield row("event_msg", { type: "user_message", message: content.flatMap((part) => record(part) && part.type === "text" ? [humanInput(part.text)].filter(Boolean) : []).join(`
`), local_images: [], text_elements: [] });
  }
  if (turn)
    yield row("event_msg", { type: "task_complete", turn_id: turn, last_agent_message: null });
  if (pending.size)
    reject("CODEX_UNFLUSHED_TURN", "unresolved imported call");
}

// src/claude-checkpoint.ts
import { closeSync as closeSync9, mkdtempSync as mkdtempSync3, openSync as openSync9, rmSync as rmSync5, writeFileSync as writeFileSync6 } from "node:fs";
import { createHash as createHash8 } from "node:crypto";
import { tmpdir as tmpdir3 } from "node:os";
import { basename as basename2, dirname as dirname6, isAbsolute as isAbsolute3, join as join12 } from "node:path";

// src/sqlite.ts
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
var native;
var emitWarning = process.emitWarning;
try {
  process.emitWarning = function(message, ...args) {
    if (message === "SQLite is an experimental feature and might change at any time" && args[0] === "ExperimentalWarning")
      return;
    Reflect.apply(emitWarning, process, [message, ...args]);
  };
  native = require2("node:sqlite");
} catch (error) {
  if (error.code !== "ERR_UNKNOWN_BUILTIN_MODULE")
    throw error;
} finally {
  process.emitWarning = emitWarning;
}
var sqliteBackend = typeof native?.StatementSync?.prototype.iterate === "function" ? "node:sqlite" : "libsql-prebuilt";
var DatabaseSync = sqliteBackend === "node:sqlite" ? native.DatabaseSync : require2("libsql");
function sqliteBlob(value) {
  if (value instanceof Uint8Array)
    return value;
  if (value instanceof ArrayBuffer)
    return new Uint8Array(value);
  throw new TypeError("Expected a SQLite BLOB");
}

// src/claude-transcript.ts
import { createHash as createHash7 } from "node:crypto";
import { mkdtempSync as mkdtempSync2, rmSync as rmSync4 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { join as join11 } from "node:path";

// src/graph-seal.ts
import { createHash as createHash5, randomUUID as randomUUID2 } from "node:crypto";
import {
  chmodSync,
  closeSync as closeSync7,
  constants as constants2,
  fstatSync as fstatSync5,
  fsyncSync as fsyncSync3,
  linkSync,
  mkdirSync as mkdirSync2,
  openSync as openSync7,
  readdirSync,
  readSync as readSync5,
  renameSync as renameSync2,
  rmSync as rmSync3,
  statSync as statSync3,
  writeFileSync as writeFileSync4,
  writeSync as writeSync3
} from "node:fs";
import { dirname as dirname4, join as join8 } from "node:path";

// src/graph-journal.ts
import { createHash as createHash4, randomBytes } from "node:crypto";
import { closeSync as closeSync6, constants, fdatasyncSync, fstatSync as fstatSync4, fsyncSync as fsyncSync2, openSync as openSync6, readSync as readSync4, writeFileSync as writeFileSync3, writeSync as writeSync2 } from "node:fs";
import { join as join7 } from "node:path";

// src/graph-tail.ts
import { createHash as createHash3, randomUUID } from "node:crypto";
import { closeSync as closeSync5, fsyncSync, fstatSync as fstatSync3, mkdirSync, openSync as openSync5, readSync as readSync3, renameSync, rmSync as rmSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname3, join as join6 } from "node:path";
var tailName = ".graph-v1.tail";
var limit = 1024 * 1024;
var maxGraphs = 16;
var hash = (bytes) => createHash3("sha256").update(bytes).digest("hex");
function readSizedFile(path, size) {
  const fd = openSync5(path, "r");
  try {
    const bytes = Buffer.allocUnsafe(size);
    let at = 0;
    while (at < size) {
      const n = readSync3(fd, bytes, at, size - at, null);
      if (!n)
        throw new Error("File changed during sealed read");
      at += n;
    }
    if (fstatSync3(fd).size !== size)
      throw new Error("File changed during sealed read");
    return bytes;
  } finally {
    closeSync5(fd);
  }
}
function loadTail(path, baseStamp, expectedDigest) {
  const size = statSync2(path).size;
  if (size > limit)
    throw new Error("Invalid graph tail length");
  const encoded = readSizedFile(path, size);
  if (encoded[64] !== 10 || encoded.toString("ascii", 0, 64) !== expectedDigest || expectedDigest !== hash(encoded.subarray(65)))
    throw new Error("Graph tail checksum mismatch");
  return parseTail(encoded.subarray(65), baseStamp);
}
function parseTail(body, baseStamp) {
  const data = JSON.parse(body.toString("utf8"));
  if (data.baseStamp !== baseStamp)
    throw new Error("Graph tail base stamp mismatch");
  if (!Array.isArray(data.graphs) || !data.graphs.length || data.graphs.length > maxGraphs || !Array.isArray(data.objects))
    throw new Error("Invalid graph tail");
  return data;
}
function encodeTail(baseStamp, prior, delta, source, stamp, hasCopy) {
  if (!delta.base || delta.added.size > 128 || (prior?.graphs.length ?? 0) >= maxGraphs)
    return;
  const roles = [];
  let metadataBytes = 0;
  for (const [kind, group] of delta.roles) {
    for (const [id, value] of group) {
      metadataBytes += Buffer.byteLength(value) + id.length + kind.length + 12;
      if (metadataBytes > limit)
        return;
    }
    roles.push([kind, [...group]]);
  }
  const graph = { root: delta.root, base: delta.base, size: delta.size, added: [...delta.added], roles };
  const data = { baseStamp, graphs: [...prior?.graphs ?? [], graph], objects: [...prior?.objects ?? []] };
  let length = Buffer.byteLength(JSON.stringify(data)) + 65;
  if (length > limit)
    return;
  for (const id of delta.added) {
    if (hasCopy(id))
      continue;
    const path = source(id), before = stamp(path);
    const size = statSync2(path).size;
    length += Math.ceil(size / 3) * 4 + id.length + before.length + 64;
    if (length > limit)
      return;
    const bytes = readSizedFile(path, size);
    if (stamp(path) !== before || hash(bytes) !== id)
      throw new Error("Corrupt object " + id);
    data.objects.push({ id, stamp: before, data: bytes.toString("base64") });
  }
  const body = Buffer.from(JSON.stringify(data));
  if (body.length + 65 > limit)
    return;
  return body;
}
function writeTail(root, body) {
  const digest = hash(body);
  const final = join6(root, tailName + "." + digest), temp = final + "." + randomUUID() + ".tmp";
  const fd = openSync5(temp, "wx", 384);
  try {
    writeFileSync2(fd, digest + `
`);
    writeFileSync2(fd, body);
    fsyncSync(fd);
  } catch (error) {
    rmSync2(temp, { force: true });
    throw error;
  } finally {
    closeSync5(fd);
  }
  try {
    renameSync(temp, final);
  } finally {
    rmSync2(temp, { force: true });
  }
  return digest;
}

class TailReader {
  base;
  tail;
  digest;
  stamp;
  graphs = new Map;
  copies = new Map;
  constructor(base, tail, digest, stamp) {
    this.base = base;
    this.tail = tail;
    this.digest = digest;
    this.stamp = stamp;
    for (const entry of tail.objects)
      this.copies.set(entry.id, entry);
    for (const g of tail.graphs) {
      const roles = new Map(g.roles.map(([kind, rows]) => [kind, new Map(rows)]));
      this.graphs.set(g.root, { parent: g.base, size: g.size, added: new Set(g.added), roles });
    }
  }
  hasCopy(id) {
    return this.copies.has(id) || this.base.hasCopy(id);
  }
  fileVerified(id) {
    for (const g of this.graphs.values())
      if (g.roles.get("file")?.has(id))
        return true;
    return this.base.fileVerified(id);
  }
  filesVerified(ids) {
    const remaining = new Set(ids), found = new Set;
    for (const graph of this.graphs.values())
      for (const id of graph.roles.get("file")?.keys() ?? [])
        if (remaining.delete(id))
          found.add(id);
    for (const id of this.base.filesVerified(remaining))
      found.add(id);
    return found;
  }
  role(root, kind, id) {
    let local;
    while (root && (local = this.graphs.get(root))) {
      const value = local.roles.get(kind)?.get(id);
      if (value !== undefined)
        return value;
      root = local.parent;
    }
    return this.base.role(root, kind, id);
  }
  inheritedRoleIds(root, kind, ids) {
    const remaining = new Set(ids), found = new Set;
    let local;
    while (local = this.graphs.get(root)) {
      for (const id of local.roles.get(kind)?.keys() ?? [])
        if (remaining.delete(id))
          found.add(id);
      root = local.parent;
    }
    for (const id of this.base.inheritedRoleIds(root, kind, [...remaining]))
      found.add(id);
    return found;
  }
  graph(root) {
    const overlay = this, entry = this.graphs.get(root);
    if (!entry) {
      const graph = this.base.graph(root);
      if (!graph)
        return;
      return { ...graph, *ids(base) {
        if (!base || !overlay.graphs.has(base)) {
          yield* graph.ids(base);
          return;
        }
        const excluded = overlay.graph(base);
        for (const id of graph.ids())
          if (!excluded.has(id))
            yield id;
      } };
    }
    const parent = this.graph(entry.parent);
    if (!parent)
      throw new Error("Graph tail base is unavailable");
    return {
      root,
      size: entry.size,
      has(id) {
        return entry.added.has(id) || parent.has(id);
      },
      *ids(base) {
        if (base === root)
          return;
        const excluded = base ? overlay.graph(base) : undefined;
        for (const id of entry.added)
          if (!excluded?.has(id))
            yield id;
        yield* parent.ids(base);
      }
    };
  }
  path(id, loose) {
    const obj = this.copies.get(id);
    if (!obj)
      return this.base.path(id, loose);
    return restoreSmallCopy(obj, loose, this.stamp);
  }
  audit() {
    const result = this.base.audit();
    for (const [id, obj] of this.copies) {
      if (hash(Buffer.from(obj.data, "base64")) !== id)
        result.errors.push("Corrupt sealed object " + id);
      result.objects++;
    }
    return result;
  }
}
function restoreSmallCopy(copy, loose, fileStamp) {
  try {
    if (fileStamp(loose) === copy.stamp)
      return loose;
  } catch (e) {
    if (e.code !== "ENOENT")
      throw e;
  }
  const bytes = Buffer.from(copy.data, "base64");
  if (hash(bytes) !== copy.id)
    throw new Error("Corrupt sealed object " + copy.id);
  try {
    if (statSync2(loose).size === bytes.length && readSizedFile(loose, bytes.length).equals(bytes))
      return loose;
  } catch (e) {
    if (e.code !== "ENOENT")
      throw e;
  }
  mkdirSync(dirname3(loose), { recursive: true });
  const temp = loose + "." + randomUUID() + ".tmp";
  try {
    writeFileSync2(temp, bytes, { flag: "wx", mode: 384 });
    renameSync(temp, loose);
  } finally {
    rmSync2(temp, { force: true });
  }
  return loose;
}

// src/graph-journal.ts
var capacity = 2 * 1024 * 1024;
var headerBytes = 68;
var empty = Buffer.alloc(headerBytes);
var sha = (bytes) => createHash4("sha256").update(bytes).digest();
var journalPath = (root, epoch) => join7(root, ".graph-v1.journal." + epoch);
function createJournal(root) {
  const epoch = randomBytes(16).toString("hex");
  const fd = openSync6(journalPath(root, epoch), "wx", 384);
  try {
    writeFileSync3(fd, Buffer.alloc(capacity));
    fsyncSync2(fd);
  } finally {
    closeSync6(fd);
  }
  return epoch;
}
function checksum(epoch, offset, prefix) {
  return createHash4("sha256").update(epoch + "/" + offset + "/").update(prefix).digest();
}
function readAt(fd, bytes, offset) {
  for (let at = 0;at < bytes.length; ) {
    const n = readSync4(fd, bytes, at, bytes.length - at, offset + at);
    if (!n)
      throw new Error("Invalid graph tail journal length");
    at += n;
  }
}
function writeAt(fd, bytes, offset) {
  for (let at = 0;at < bytes.length; ) {
    const n = writeSync2(fd, bytes, at, bytes.length - at, offset + at);
    if (!n)
      throw new Error("Incomplete graph journal write");
    at += n;
  }
}
function journalStillEndsAt(root, journal) {
  if (journal.damaged)
    return false;
  const fd = openSync6(journalPath(root, journal.epoch), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const header = Buffer.allocUnsafe(headerBytes);
    readAt(fd, header, journal.end);
    return header.equals(empty);
  } finally {
    closeSync6(fd);
  }
}
function readJournal(root, epoch, baseStamp) {
  const fd = openSync6(journalPath(root, epoch), constants.O_RDONLY | constants.O_NOFOLLOW);
  const state = { epoch, end: 0 };
  try {
    if (fstatSync4(fd).size !== capacity)
      throw new Error("Invalid graph tail journal length");
    const header = Buffer.alloc(headerBytes);
    let last;
    while (state.end + headerBytes <= capacity) {
      readAt(fd, header, state.end);
      if (header.equals(empty))
        break;
      const size = header.readUInt32LE(), digest = header.subarray(4, 36);
      if (!size || size > 1024 * 1024 || state.end + 2 * headerBytes + size > capacity || !checksum(epoch, state.end, header.subarray(0, 36)).equals(header.subarray(36))) {
        state.damaged = true;
        break;
      }
      const body = Buffer.allocUnsafe(size);
      readAt(fd, body, state.end + headerBytes);
      if (!sha(body).equals(digest)) {
        state.damaged = true;
        break;
      }
      last = body;
      state.digest = digest.toString("hex");
      state.end += headerBytes + size;
    }
    if (last)
      state.tail = parseTail(last, baseStamp);
    return state;
  } finally {
    closeSync6(fd);
  }
}
function flushJournal(root, epoch) {
  const fd = openSync6(journalPath(root, epoch), constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    fdatasyncSync(fd);
  } finally {
    closeSync6(fd);
  }
}
function appendJournal(root, journal, body) {
  const start = journal.end, next = start + headerBytes + body.length;
  if (journal.damaged || next + headerBytes > capacity)
    return false;
  const header = Buffer.alloc(headerBytes);
  header.writeUInt32LE(body.length);
  sha(body).copy(header, 4);
  checksum(journal.epoch, start, header.subarray(0, 36)).copy(header, 36);
  const fd = openSync6(journalPath(root, journal.epoch), constants.O_RDWR | constants.O_NOFOLLOW);
  try {
    if (fstatSync4(fd).size !== capacity)
      throw new Error("Invalid graph tail journal length");
    writeAt(fd, empty, next);
    writeAt(fd, body, start + headerBytes);
    writeAt(fd, header, start);
    fdatasyncSync(fd);
  } finally {
    closeSync6(fd);
  }
  return true;
}

// src/graph-seal.ts
function fileStamp(path) {
  const s = statSync3(path, { bigint: true });
  return [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs, s.mode].join("/");
}
var database = (root) => join8(root, ".graph-v1.sqlite");
var marker = (root) => join8(root, ".graph-v1.stamp");
var connections = new Map;
var localFlushes = new Map;
function rememberFlush(root, epoch, digest) {
  if (localFlushes.size >= 16)
    localFlushes.delete(localFlushes.keys().next().value);
  localFlushes.set(root, { epoch, digest });
}
var hierarchy = "WITH RECURSIVE chain(id) AS (SELECT ? UNION ALL SELECT g.base FROM roots g JOIN chain c ON c.id=g.id WHERE g.base IS NOT NULL)";
function forget(root) {
  const existing = connections.get(root);
  if (existing)
    connections.delete(root);
}
function tailFiles(root) {
  try {
    return readdirSync(root).filter((name) => /^\.graph-v1\.tail\.[a-f0-9]{64}(?:\.[a-f0-9-]{36}\.tmp)?$/.test(name) || /^\.graph-v1\.journal\.[a-f0-9]{32}$/.test(name));
  } catch (error) {
    if (error.code === "ENOENT")
      return [];
    throw error;
  }
}
function graphSealBytes(root) {
  let size = 0;
  for (const path of [database(root), ...tailFiles(root).map((file) => join8(root, file))]) {
    try {
      size += statSync3(path).size;
    } catch (error) {
      if (error.code !== "ENOENT")
        throw error;
    }
  }
  return size;
}
function discardGraphSeal(root) {
  forget(root);
  localFlushes.delete(root);
  rmSync3(marker(root), { force: true });
  for (const file of tailFiles(root))
    rmSync3(join8(root, file), { force: true });
  for (const suffix of ["", "-journal", "-shm", "-wal"])
    rmSync3(database(root) + suffix, { force: true });
}

class SqlSealReader {
  db;
  size;
  member;
  roleIn;
  page;
  lineage;
  ancestor;
  file;
  blob;
  parts;
  constructor(db) {
    this.db = db;
    this.size = db.prepare("SELECT count FROM roots WHERE id=?");
    this.member = db.prepare(hierarchy + " SELECT 1 FROM members m JOIN chain c ON c.id=m.root WHERE m.id=? LIMIT 1");
    this.roleIn = db.prepare(hierarchy + " SELECT value FROM roles r JOIN chain c ON c.id=r.root WHERE r.role=? AND r.id=? LIMIT 1");
    this.ancestor = db.prepare(hierarchy + " SELECT 1 FROM chain WHERE id=? LIMIT 1");
    this.page = db.prepare("SELECT id FROM members WHERE root=? AND id>? ORDER BY id LIMIT 256");
    this.lineage = db.prepare("SELECT base FROM roots WHERE id=?");
    this.file = db.prepare("SELECT 1 FROM roles WHERE role='file' AND id=? LIMIT 1");
    this.blob = db.prepare("SELECT stamp FROM blobs WHERE id=?");
    this.parts = db.prepare("SELECT data FROM bytes WHERE id=? ORDER BY n");
  }
  hasCopy(id) {
    return !!this.blob.get(id);
  }
  fileVerified(id) {
    return !!this.file.get(id);
  }
  filesVerified(ids) {
    const result = new Set, page = [];
    const query = () => {
      if (!page.length)
        return;
      const statement = this.db.prepare("SELECT DISTINCT id FROM roles WHERE role='file' AND id IN (" + page.map(() => "?").join(",") + ")");
      for (const row of statement.all(...page))
        result.add(String(row.id));
      page.length = 0;
    };
    for (const id of ids) {
      page.push(id);
      if (page.length === 512)
        query();
    }
    query();
    return result;
  }
  role(base, kind, id) {
    return base ? this.roleIn.get(base, kind, id)?.value : undefined;
  }
  inheritedRoleIds(base, kind, ids) {
    const result = new Set;
    if (ids.length > 512)
      throw new Error("Graph role lookup exceeds page size");
    if (!ids.length)
      return result;
    const placeholders = ids.map(() => "?").join(",");
    const query = this.db.prepare(hierarchy + " SELECT r.id FROM chain c JOIN roles r ON r.root=c.id" + " WHERE r.role=? AND r.id IN (" + placeholders + ")");
    for (const row of query.all(base, kind, ...ids))
      result.add(String(row.id));
    return result;
  }
  graph(root) {
    const result = this.size.get(root);
    if (!result)
      return;
    const reader = this;
    return {
      root,
      size: Number(result.count),
      has(id) {
        return !!reader.member.get(root, id);
      },
      *ids(base) {
        if (base === root)
          return;
        const inherited = base && reader.ancestor.get(root, base);
        const other = !inherited && base ? reader.graph(base) : undefined;
        let current = root;
        while (current && current !== base) {
          let cursor = "";
          while (true) {
            const page = reader.page.all(current, cursor);
            if (!page.length)
              break;
            for (const row of page) {
              cursor = String(row.id);
              if (!other?.has(cursor))
                yield cursor;
            }
            if (page.length < 256)
              break;
          }
          current = reader.lineage.get(current)?.base;
        }
      }
    };
  }
  audit() {
    const errors = [];
    let objects = 0;
    for (const obj of this.db.prepare("SELECT id FROM blobs").iterate()) {
      const id = String(obj.id), hash = createHash5("sha256");
      for (const row of this.parts.iterate(id))
        hash.update(sqliteBlob(row.data));
      if (hash.digest("hex") !== id)
        errors.push("Corrupt sealed object " + id);
      objects++;
    }
    return { objects, errors };
  }
  path(id, loose) {
    const blob = this.blob.get(id);
    if (!blob)
      return;
    let current;
    try {
      current = fileStamp(loose);
    } catch (e) {
      if (e.code !== "ENOENT")
        throw e;
    }
    if (current === blob.stamp)
      return loose;
    if (current && hashFile(loose) === id)
      return loose;
    mkdirSync2(dirname4(loose), { recursive: true });
    const temp = loose + "." + randomUUID2() + ".tmp";
    const fd = openSync7(temp, "wx", 384);
    try {
      const digest = createHash5("sha256");
      for (const row of this.parts.iterate(id)) {
        const data = sqliteBlob(row.data);
        digest.update(data);
        let at = 0;
        while (at < data.length)
          at += writeSync3(fd, data, at, data.length - at);
      }
      if (digest.digest("hex") !== id)
        throw new Error("Corrupt sealed object " + id);
      renameSync2(temp, loose);
    } finally {
      closeSync7(fd);
      rmSync3(temp, { force: true });
    }
    return loose;
  }
}
function stream(path, consume) {
  const fd = openSync7(path, "r");
  try {
    const before = fstatSync5(fd, { bigint: true });
    const buffer = Buffer.allocUnsafe(256 * 1024);
    for (let n;(n = readSync5(fd, buffer, 0, buffer.length, null)) !== 0; )
      consume(buffer.subarray(0, n));
    const after = statSync3(path, { bigint: true });
    if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeNs !== after.ctimeNs || before.size !== after.size)
      throw new Error("CAS object changed during sealing");
  } finally {
    closeSync7(fd);
  }
}
function hashFile(path) {
  const sum = createHash5("sha256");
  stream(path, (part) => {
    sum.update(part);
  });
  return sum.digest("hex");
}
function readSeal(root) {
  try {
    const stamp = fileStamp(database(root));
    let digest, epoch;
    const fd = openSync7(marker(root), constants2.O_RDONLY | (constants2.O_NOFOLLOW ?? 0));
    try {
      const st = fstatSync5(fd, { bigint: true });
      if (!st.isFile())
        return;
      const linked = st.size > 256n;
      const prefix = Buffer.alloc(linked ? 65 : Number(st.size));
      let at = 0;
      while (at < prefix.length) {
        const count = readSync5(fd, prefix, at, prefix.length - at, null);
        if (!count)
          return;
        at += count;
      }
      if (linked) {
        digest = prefix.toString("ascii", 0, 64);
        if (prefix[64] !== 10 || !/^[a-f0-9]{64}$/.test(digest))
          return;
        const alias = statSync3(join8(root, tailName + "." + digest), { bigint: true });
        if (alias.dev !== st.dev || alias.ino !== st.ino)
          return;
      } else {
        const [expected, legacyDigest, extra] = prefix.toString("utf8").split(`
`);
        if (expected !== stamp || extra !== undefined)
          return;
        if (legacyDigest?.startsWith("journal1/")) {
          epoch = legacyDigest.slice(9);
          if (!/^[a-f0-9]{32}$/.test(epoch))
            return;
        } else {
          if (legacyDigest !== undefined && !/^[a-f0-9]{64}$/.test(legacyDigest))
            return;
          digest = legacyDigest;
        }
      }
    } finally {
      closeSync7(fd);
    }
    const file = epoch ? journalPath(root, epoch) : digest ? join8(root, tailName + "." + digest) : undefined;
    const key = stamp + "/" + (epoch ?? digest) + "/";
    const revision = file ? key + fileStamp(file) : stamp;
    const cached = connections.get(root);
    if (cached?.revision === revision && (!cached.journal || journalStillEndsAt(root, cached.journal)))
      return cached.view;
    const journal = epoch ? readJournal(root, epoch, stamp) : undefined;
    const tail = journal ? journal.tail : file ? loadTail(file, stamp, digest) : undefined;
    if (file && revision !== key + fileStamp(file))
      return;
    let sql = cached?.stamp === stamp ? cached.sql : undefined;
    if (!sql) {
      const db = new DatabaseSync(database(root));
      try {
        db.exec("PRAGMA busy_timeout=30000; PRAGMA query_only=ON");
        sql = new SqlSealReader(db);
      } catch (error) {
        db.close();
        throw error;
      }
    }
    const view = tail ? new TailReader(sql, tail, journal?.digest ?? digest, fileStamp) : sql;
    if (!cached && connections.size >= 16)
      forget(connections.keys().next().value);
    connections.set(root, { stamp, revision, sql, view, journal });
    return view;
  } catch (error) {
    if (error.code === "ENOENT" || error instanceof Error && /^(Graph tail|Invalid graph tail)/.test(error.message))
      return;
    throw error;
  }
}
function confirmJournalRef(root, image) {
  const proof = readSeal(root);
  const state = connections.get(root)?.journal;
  if (!(proof instanceof TailReader) || !state?.tail || !state.digest || !state.tail.graphs.some((graph) => graph.root === image))
    return;
  const local = localFlushes.get(root);
  if (local?.epoch === state.epoch && local.digest === state.digest)
    return;
  flushJournal(root, state.epoch);
  rememberFlush(root, state.epoch, state.digest);
}
function inspectGraphSeal(root) {
  try {
    statSync3(database(root));
    const bytes = graphSealBytes(root);
    const proof = readSeal(root);
    if (!proof)
      return { status: "changed", bytes, objects: 0, errors: ["Verified graph seal changed; revalidate the store"] };
    const result = proof.audit();
    if (connections.get(root)?.journal?.damaged)
      result.errors.push("Damaged graph journal frame");
    return { status: result.errors.length ? "corrupt" : "verified", bytes, ...result };
  } catch (error) {
    if (error.code === "ENOENT")
      return { status: "absent", bytes: 0, objects: 0, errors: [] };
    return { status: "invalid", bytes: 0, objects: 0, errors: [String(error)] };
  }
}
var schema = `
  CREATE TABLE IF NOT EXISTS roots(id TEXT PRIMARY KEY,base TEXT,count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS members(root TEXT,id TEXT,PRIMARY KEY(root,id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS roles(root TEXT,role TEXT,id TEXT,value TEXT,PRIMARY KEY(root,role,id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS role_id ON roles(role,id);
  CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY,stamp TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS bytes(id TEXT,n INTEGER,data BLOB NOT NULL,PRIMARY KEY(id,n));`;
function publishStamp(root, value, durable, tailFile) {
  const temp = marker(root) + "." + randomUUID2() + ".tmp";
  try {
    if (tailFile) {
      linkSync(tailFile, temp);
    } else {
      const fd = openSync7(temp, "wx", 384);
      try {
        writeFileSync4(fd, value);
        if (durable)
          fsyncSync3(fd);
      } finally {
        closeSync7(fd);
      }
    }
    renameSync2(temp, marker(root));
    if (durable) {
      const dir = openSync7(root, "r");
      try {
        fsyncSync3(dir);
      } finally {
        closeSync7(dir);
      }
    }
  } finally {
    rmSync3(temp, { force: true });
  }
}
function consolidate(db, tail) {
  const root = db.prepare("INSERT INTO roots VALUES(?,?,?)"), member = db.prepare("INSERT INTO members VALUES(?,?)");
  const role = db.prepare("INSERT INTO roles VALUES(?,?,?,?)"), blob = db.prepare("INSERT INTO blobs VALUES(?,?)");
  const part = db.prepare("INSERT INTO bytes VALUES(?,0,?)");
  for (const obj of tail.objects) {
    const bytes = Buffer.from(obj.data, "base64");
    if (createHash5("sha256").update(bytes).digest("hex") !== obj.id)
      throw new Error("Corrupt sealed object " + obj.id);
    blob.run(obj.id, obj.stamp);
    if (bytes.length)
      part.run(obj.id, bytes);
  }
  for (const g of tail.graphs) {
    root.run(g.root, g.base, g.size);
    for (const id of g.added)
      member.run(g.root, id);
    for (const [kind, entries] of g.roles)
      for (const [id, value] of entries)
        role.run(g.root, kind, id, value);
  }
}
function sealDelta(root, delta, source) {
  mkdirSync2(root, { recursive: true, mode: 448 });
  const guard = new DatabaseSync(join8(root, ".graph-guard.sqlite"));
  try {
    guard.exec("PRAGMA busy_timeout=30000; BEGIN IMMEDIATE");
    const valid = readSeal(root);
    if (valid?.graph(delta.root))
      return;
    if (delta.base && !valid?.graph(delta.base))
      throw new Error("Verified graph base changed, retry the operation");
    const tail = valid instanceof TailReader ? valid.tail : undefined;
    const journal = valid ? connections.get(root)?.journal : undefined;
    const previous = !journal && valid instanceof TailReader ? valid.digest : undefined;
    if (valid && delta.base) {
      const stamp = fileStamp(database(root));
      const body = encodeTail(stamp, tail, delta, source, fileStamp, (id) => valid.hasCopy(id));
      if (body && journal && appendJournal(root, journal, body)) {
        rememberFlush(root, journal.epoch, createHash5("sha256").update(body).digest("hex"));
        return;
      }
      if (body && !journal) {
        const digest = writeTail(root, body);
        publishStamp(root, stamp, true, join8(root, tailName + "." + digest));
        if (previous && previous !== digest)
          rmSync3(join8(root, tailName + "." + previous), { force: true });
        return;
      }
    }
    if (!valid)
      discardGraphSeal(root);
    const db = new DatabaseSync(database(root));
    try {
      if (!valid)
        chmodSync(database(root), 384);
      db.exec("PRAGMA busy_timeout=30000; PRAGMA cache_size=-4096; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;" + schema);
      if (tail)
        consolidate(db, tail);
      const member = db.prepare("INSERT INTO members VALUES(?,?)");
      const add = db.prepare("INSERT INTO blobs VALUES(?,?)"), exists = db.prepare("SELECT 1 FROM blobs WHERE id=?");
      const part = db.prepare("INSERT INTO bytes VALUES(?,?,?)");
      const role = db.prepare("INSERT INTO roles VALUES(?,?,?,?)");
      for (const id of delta.added) {
        member.run(delta.root, id);
        if (exists.get(id))
          continue;
        const path = source(id), digest = createHash5("sha256");
        let n = 0;
        const stamp = fileStamp(path);
        stream(path, (bytes) => {
          digest.update(bytes);
          part.run(id, n++, bytes);
        });
        if (digest.digest("hex") !== id || stamp !== fileStamp(path))
          throw new Error("Corrupt object " + id);
        add.run(id, stamp);
      }
      for (const [kind, values] of delta.roles)
        for (const [id, value] of values)
          role.run(delta.root, kind, id, value);
      db.prepare("INSERT INTO roots VALUES(?,?,?)").run(delta.root, delta.base ?? null, delta.size);
      db.exec("COMMIT");
    } finally {
      db.close();
    }
    const stamp = fileStamp(database(root));
    const epoch = statSync3(database(root)).size >= 32 * 1024 * 1024 ? createJournal(root) : undefined;
    publishStamp(root, epoch ? stamp + `
journal1/` + epoch : stamp, !!(epoch || tail || journal));
    if (journal)
      rmSync3(journalPath(root, journal.epoch), { force: true });
    if (previous)
      rmSync3(join8(root, tailName + "." + previous), { force: true });
  } finally {
    guard.close();
  }
}

// src/store-activity.ts
import { mkdirSync as mkdirSync3 } from "node:fs";
import { join as join9, resolve as resolve4 } from "node:path";
var readers = new Map;
function open(root) {
  mkdirSync3(root, { recursive: true, mode: 448 });
  return new DatabaseSync(join9(root, ".gc-guard.sqlite"));
}
function withStoreActivity(root, operation) {
  root = resolve4(root);
  let state = readers.get(root);
  if (!state) {
    const db = open(root);
    try {
      db.exec("PRAGMA busy_timeout=30000; BEGIN");
      db.prepare("SELECT count(*) FROM sqlite_schema").get();
    } catch (error) {
      db.close();
      throw error;
    }
    state = { db, users: 0 };
    readers.set(root, state);
  }
  state.users++;
  const release = () => {
    if (--state.users === 0) {
      readers.delete(root);
      state.db.close();
    }
  };
  try {
    const value = operation();
    if (value instanceof Promise)
      return value.finally(release);
    release();
    return value;
  } catch (error) {
    release();
    throw error;
  }
}
function withExclusiveMaintenance(root, operation) {
  if (readers.has(resolve4(root)))
    throw new Error("Store is active; retry collection when the current operation finishes");
  const db = open(root);
  try {
    try {
      db.exec("PRAGMA busy_timeout=0; BEGIN EXCLUSIVE");
    } catch (error) {
      throw new Error("Could not acquire exclusive store maintenance lock", { cause: error });
    }
    return operation();
  } finally {
    db.close();
  }
}

// src/store.ts
import { createHash as createHash6, randomUUID as randomUUID3 } from "node:crypto";
import { existsSync as existsSync2, mkdirSync as mkdirSync4, readFileSync, writeFileSync as writeFileSync5, linkSync as linkSync2, unlinkSync as unlinkSync2, renameSync as renameSync3, openSync as openSync8, closeSync as closeSync8, readSync as readSync6, writeSync as writeSync4, fstatSync as fstatSync6, statSync as statSync4, readdirSync as readdirSync2 } from "node:fs";
import { dirname as dirname5, join as join10, resolve as resolve5 } from "node:path";
import { execFileSync } from "node:child_process";

// src/types.ts
function validateHiddenUserRows(view) {
  const assigned = new Set;
  for (const rows of [view.hiddenUserRows, view.summaryRows]) {
    if (rows === undefined)
      continue;
    if (!Array.isArray(rows))
      throw new Error("Invalid view positions");
    let previous = -1;
    for (const index of rows) {
      if (!Number.isSafeInteger(index) || index <= previous || index >= view.messages.length || assigned.has(index))
        throw new Error("Invalid view positions");
      previous = index;
      assigned.add(index);
    }
  }
}

// src/store.ts
function canonical(value) {
  if (Array.isArray(value))
    return `[${Array.from(value, canonical).join(",")}]`;
  if (typeof value === "number" && !Number.isFinite(value))
    throw new Error("Object contains a non-finite number");
  if (value !== null && typeof value === "object") {
    const object = value;
    return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`).join(",")}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined)
    throw new Error("Object contains a non-JSON value");
  return result;
}
function assertHash(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
    throw new Error("Invalid object id");
}
function assertName(name) {
  if (typeof name !== "string" || !name || name === "." || name === ".." || /[/\\\x00-\x1f]/.test(name)) {
    throw new Error("Invalid path component");
  }
}
function processStart(pid) {
  try {
    return execFileSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C" } }).trim() || undefined;
  } catch {
    return;
  }
}
var ownProcessStart;
function lockOwner(path) {
  let owner;
  try {
    owner = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return { state: "unknown" };
  }
  if (owner?.kind !== "agent-go-ref-lock" || !Number.isSafeInteger(owner.pid) || owner.pid < 1)
    return { state: "unknown" };
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    return { state: error.code === "ESRCH" ? "stale" : "active", owner };
  }
  const start = processStart(owner.pid);
  return { state: start && owner.processStart && start !== owner.processStart ? "stale" : "active", owner };
}

class Store {
  root;
  constructor(root) {
    this.root = resolve5(root);
  }
  objectPath(id) {
    assertHash(id);
    return join10(this.root, "objects", id.slice(0, 2), id.slice(2));
  }
  verifiedFilesForCapture(ids) {
    const proof = readSeal(this.root);
    if (!proof)
      return () => false;
    if (ids) {
      const verified = proof.filesVerified(ids);
      return (id) => verified.has(id);
    }
    return (id) => proof.fileVerified(id);
  }
  verifiedFile(id) {
    return this.verifiedFilesForCapture()(id);
  }
  verifiedPath(id) {
    const loose = this.objectPath(id);
    const verified = readSeal(this.root)?.path(id, loose);
    if (verified)
      return verified;
    this.verify(id);
    return loose;
  }
  validateReachable(id) {
    if (hasVerifiedGraph(this, id))
      return;
    try {
      verifiedGraph(this, id);
    } catch (error) {
      if (error.code)
        throw error;
      this.reachable(id);
    }
  }
  put(bytes) {
    return withStoreActivity(this.root, () => this.putActive(bytes));
  }
  putActive(bytes) {
    const id = createHash6("sha256").update(bytes).digest("hex");
    const path = this.objectPath(id);
    if (existsSync2(path)) {
      this.get(id);
      return id;
    }
    mkdirSync4(dirname5(path), { recursive: true });
    const temp = `${path}.${randomUUID3()}.tmp`;
    writeFileSync5(temp, bytes, { mode: 384, flag: "wx" });
    try {
      try {
        linkSync2(temp, path);
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
        this.get(id);
      }
    } finally {
      unlinkSync2(temp);
    }
    return id;
  }
  putJson(value) {
    return this.put(Buffer.from(canonical(value)));
  }
  putFile(source, expectedHash) {
    return withStoreActivity(this.root, () => this.putFileActive(source, expectedHash));
  }
  putFileActive(source, expectedHash) {
    const directory = join10(this.root, "tmp");
    mkdirSync4(directory, { recursive: true });
    const temp = join10(directory, `${randomUUID3()}.tmp`);
    const input = openSync8(source, "r");
    let output;
    try {
      const before = fstatSync6(input, { bigint: true });
      output = openSync8(temp, "wx", 384);
      const hash = createHash6("sha256");
      const buffer = Buffer.allocUnsafe(128 * 1024);
      let length;
      while ((length = readSync6(input, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, length));
        let written = 0;
        while (written < length)
          written += writeSync4(output, buffer, written, length - written);
      }
      const after = fstatSync6(input, { bigint: true });
      const current = statSync4(source, { bigint: true });
      for (const key of ["size", "mtimeNs", "ctimeNs", "ino", "dev"])
        if (before[key] !== after[key] || after[key] !== current[key])
          throw new Error("Object source changed during import");
      const id = hash.digest("hex");
      if (expectedHash && id !== expectedHash)
        throw new Error(`Corrupt object ${expectedHash}`);
      closeSync8(output);
      output = undefined;
      const target = this.objectPath(id);
      mkdirSync4(dirname5(target), { recursive: true });
      try {
        linkSync2(temp, target);
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
        this.verify(id);
      }
      return id;
    } finally {
      closeSync8(input);
      if (output !== undefined)
        closeSync8(output);
      if (existsSync2(temp))
        unlinkSync2(temp);
    }
  }
  verify(id) {
    const descriptor = openSync8(this.objectPath(id), "r");
    try {
      const hash = createHash6("sha256");
      const buffer = Buffer.allocUnsafe(128 * 1024);
      let size = 0, length;
      while ((length = readSync6(descriptor, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, length));
        size += length;
      }
      if (hash.digest("hex") !== id)
        throw new Error(`Corrupt object ${id}`);
      return size;
    } finally {
      closeSync8(descriptor);
    }
  }
  refTransaction(operation) {
    const directory = join10(this.root, "refs");
    mkdirSync4(directory, { recursive: true });
    const db = new DatabaseSync(join10(this.root, ".ref-guard.sqlite"));
    try {
      db.exec("PRAGMA busy_timeout=30000; CREATE TABLE IF NOT EXISTS guard (id INTEGER PRIMARY KEY); BEGIN IMMEDIATE");
      try {
        const result = operation();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.close();
    }
  }
  get(id) {
    const bytes = readFileSync(this.objectPath(id));
    const actual = createHash6("sha256").update(bytes).digest("hex");
    if (id !== actual)
      throw new Error(`Corrupt object ${id}`);
    return bytes;
  }
  json(id) {
    return JSON.parse(this.get(id).toString("utf8"));
  }
  resolve(imageOrRef) {
    if (/^[a-f0-9]{64}$/.test(imageOrRef))
      return imageOrRef;
    assertName(imageOrRef);
    const id = readFileSync(join10(this.root, "refs", imageOrRef), "utf8").trim();
    assertHash(id);
    return id;
  }
  readRef(name) {
    assertName(name);
    if (!existsSync2(join10(this.root, "refs", name)))
      return null;
    return this.resolve(name);
  }
  publish(name, id, expected) {
    return withStoreActivity(this.root, () => this.publishActive(name, id, expected));
  }
  publishActive(name, id, expected) {
    assertName(name);
    this.validateReachable(id);
    if (id === expected && !existsSync2(join10(this.root, "refs", name + ".lock")) && this.readRef(name) === id)
      return;
    this.commitGraph(id, name, expected, () => {});
  }
  commitGraph(id, name, expected, insert) {
    return withStoreActivity(this.root, () => this.commitGraphActive(id, name, expected, insert));
  }
  commitGraphActive(id, name, expected, insert) {
    assertHash(id);
    if (name !== undefined)
      assertName(name);
    this.refTransaction(() => {
      if (name === undefined) {
        insert();
        return;
      }
      const directory = join10(this.root, "refs");
      const lock = join10(directory, `${name}.lock`);
      if (expected === id && !existsSync2(lock) && this.readRef(name) === id) {
        insert();
        return;
      }
      writeFileSync5(lock, JSON.stringify({
        kind: "agent-go-ref-lock",
        version: 1,
        pid: process.pid,
        processStart: ownProcessStart ??= processStart(process.pid),
        createdAt: new Date().toISOString(),
        owner: randomUUID3()
      }), { flag: "wx", mode: 384 });
      const temp = join10(directory, `${name}.${randomUUID3()}.tmp`);
      try {
        if (expected !== undefined && this.readRef(name) !== expected)
          throw new Error("Ref changed concurrently");
        writeFileSync5(temp, `${id}
`, { flag: "wx", mode: 384 });
        insert();
        confirmJournalRef(this.root, id);
        renameSync3(temp, join10(directory, name));
      } finally {
        if (existsSync2(temp))
          unlinkSync2(temp);
        unlinkSync2(lock);
      }
    });
  }
  unlock(name, forceUnknown = false) {
    assertName(name);
    return this.refTransaction(() => {
      const path = join10(this.root, "refs", `${name}.lock`);
      if (!existsSync2(path))
        return { name, removed: false, state: "absent" };
      if (/^[a-f0-9]{64}$/.test(readFileSync(path, "utf8").trim()))
        return { name, removed: false, state: "named-ref" };
      const status = lockOwner(path);
      if (status.state === "active")
        throw new Error("Ref lock owner is still active");
      if (status.state === "unknown" && !forceUnknown)
        throw new Error("Unknown legacy lock owner; inspect and use --force-unknown explicitly");
      unlinkSync2(path);
      return { name, removed: true, state: status.state };
    });
  }
  fsck() {
    return withStoreActivity(this.root, () => this.fsckActive());
  }
  fsckActive() {
    const errors = [];
    const locks = [];
    const refs = {};
    const temporaryRefs = [];
    const reachable = new Set;
    const refDirectory = join10(this.root, "refs");
    if (existsSync2(refDirectory))
      for (const name of readdirSync2(refDirectory)) {
        if (name.startsWith(".maintenance.sqlite"))
          continue;
        if (/\.[a-f0-9-]{36}\.tmp$/.test(name)) {
          temporaryRefs.push(name);
          continue;
        }
        const path = join10(refDirectory, name);
        if (!statSync4(path).isFile())
          continue;
        const value = readFileSync(path, "utf8").trim();
        if (name.endsWith(".lock") && !/^[a-f0-9]{64}$/.test(value)) {
          locks.push({ name: name.slice(0, -5), ...lockOwner(path) });
          continue;
        }
        try {
          const id = this.resolve(name);
          refs[name] = id;
          for (const object of this.reachable(id))
            reachable.add(object);
        } catch (error) {
          errors.push(`${name}: ${String(error)}`);
        }
      }
    let objects = 0, unreferenced = 0;
    const directory = join10(this.root, "objects");
    if (existsSync2(directory))
      for (const prefix of readdirSync2(directory)) {
        if (!/^[a-f0-9]{2}$/.test(prefix)) {
          errors.push(`Invalid object prefix ${prefix}`);
          continue;
        }
        for (const tail of readdirSync2(join10(directory, prefix))) {
          const id = prefix + tail;
          if (tail.endsWith(".tmp"))
            continue;
          try {
            assertHash(id);
            this.verify(id);
            objects++;
            if (!reachable.has(id))
              unreferenced++;
          } catch (error) {
            errors.push(String(error));
          }
        }
      }
    const seal = inspectGraphSeal(this.root);
    errors.push(...seal.errors);
    return { valid: errors.length === 0, refs, objects, unreferenced, locks, temporaryRefs, seal, errors };
  }
  image(id) {
    const image = this.json(id);
    if (image.kind !== "image" || image.version !== 1 || !isHarness2(image.harness) || typeof image.cwd !== "string" || !Array.isArray(image.native) || !image.view || !Array.isArray(image.view.messages))
      throw new Error("Unsupported image format");
    validateHiddenUserRows(image.view);
    return image;
  }
  reachable(root) {
    const seen = new Set;
    const visit = (id, type, ancestry) => {
      assertHash(id);
      if (ancestry.has(id))
        throw new Error("Cyclic image graph");
      if (seen.has(`${type}:${id}`))
        return;
      const next = new Set(ancestry).add(id);
      this.verify(id);
      seen.add(`${type}:${id}`);
      if (type === "image") {
        const image = this.image(id);
        visit(image.workspace, "tree", next);
        if (image.artifacts)
          visit(image.artifacts, "tree", next);
        if (image.resources)
          visit(image.resources, "tree", next);
        if (image.git)
          visit(image.git, "tree", next);
        if (image.policy)
          visit(image.policy, "blob", next);
        for (const chunk of image.native)
          visit(chunk, "blob", next);
        visit(image.view.header, "blob", next);
        visit(image.view.model, "blob", next);
        for (const message of image.view.messages)
          visit(message, "blob", next);
        if (image.parent)
          visit(image.parent, "image", next);
      } else if (type === "tree") {
        const tree = this.json(id);
        if (tree.kind !== "tree" || !Array.isArray(tree.entries))
          throw new Error("Invalid tree");
        const names = new Set;
        for (const entry of tree.entries) {
          assertName(entry.name);
          if (names.has(entry.name))
            throw new Error("Duplicate tree entry");
          names.add(entry.name);
          if (entry.kind === "link") {
            if (typeof entry.target !== "string")
              throw new Error("Invalid symbolic link");
          } else if (entry.kind === "file" || entry.kind === "tree") {
            if (!entry.id)
              throw new Error("Missing tree object");
            visit(entry.id, entry.kind, next);
          } else
            throw new Error("Unknown tree entry kind");
        }
      } else if (type === "file") {
        const file = this.json(id);
        if (file.kind !== "file" || !Array.isArray(file.chunks) || !Number.isInteger(file.mode) || file.mode < 0 || file.mode > 511)
          throw new Error("Invalid file");
        for (const chunk of file.chunks)
          visit(chunk, "blob", next);
      }
    };
    visit(root, "image", new Set);
    return new Set([...seen].map((value) => value.slice(value.indexOf(":") + 1)));
  }
}
function sync(source, target, imageOrRef, ref) {
  return withStoreActivity(source.root, () => withStoreActivity(target.root, () => syncActive(source, target, imageOrRef, ref)));
}
function syncActive(source, target, imageOrRef, ref) {
  const expected = ref ? target.readRef(ref) : undefined;
  const id = source.resolve(imageOrRef);
  let graph;
  try {
    graph = verifiedGraph(source, id);
  } catch (error) {
    if (error.code)
      throw error;
    const all = source.reachable(id);
    let transferredObjects = 0, transferredBytes = 0;
    for (const object of all) {
      if (existsSync2(target.objectPath(object))) {
        target.verify(object);
        continue;
      }
      const path = source.objectPath(object);
      target.putFile(path, object);
      transferredObjects++;
      transferredBytes += statSync4(path).size;
    }
    target.reachable(id);
    if (ref)
      target.publish(ref, id, expected);
    return { image: id, transferredObjects, transferredBytes, reachableObjects: all.size };
  }
  const base = expected && hasVerifiedGraph(target, expected) && hasVerifiedGraph(source, expected) ? expected : undefined;
  let transferredObjects = 0, transferredBytes = 0;
  for (const object of graph.ids(base)) {
    if (existsSync2(target.objectPath(object))) {
      target.verify(object);
      continue;
    }
    const path = source.verifiedPath(object);
    target.putFile(path, object);
    transferredObjects++;
    transferredBytes += statSync4(path).size;
  }
  const admitted = verifiedGraph(target, id);
  if (ref)
    target.commitGraph(id, ref, expected, () => {
      if (!hasVerifiedGraph(target, id))
        throw new Error("Verified graph changed before publication");
    });
  return { image: id, transferredObjects, transferredBytes, reachableObjects: admitted.size };
}

// src/claude-transcript.ts
function claudeProjectDirectory(cwd) {
  const key = cwd.replace(/[^a-zA-Z0-9]/g, "-");
  if (key.length <= 200)
    return key;
  let hash = 0;
  for (let i = 0;i < cwd.length; i++)
    hash = Math.imul(hash, 31) + cwd.charCodeAt(i) | 0;
  return key.slice(0, 200) + "-" + Math.abs(hash).toString(36);
}
function object(value) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid Claude transcript object");
  return value;
}
function hash2(value) {
  return createHash7("sha256").update(canonical(value)).digest("hex");
}
function invalid(kind) {
  throw new Error("Invalid or unsupported Claude request archive: " + kind);
}
function offset(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function controls(row) {
  const result = new Map;
  if (!Array.isArray(row.cacheControl))
    invalid("cache controls");
  for (const entry of row.cacheControl) {
    const { path, value } = object(entry);
    if (!Array.isArray(path) || !offset(path[1]))
      invalid("cache control index");
    if (!(path.length === 2 && (path[0] === "system" || path[0] === "tools") || path.length === 4 && path[0] === "messages" && path[2] === "content" && offset(path[3])))
      invalid("cache control path");
    const key = path.join("/");
    if (result.has(key))
      invalid("duplicate cache control");
    result.set(key, object(value));
  }
  return result;
}
function decorate(blocks, key, patches) {
  if (!Array.isArray(blocks))
    return blocks;
  return blocks.map((block, i) => {
    const path = key + "/" + i;
    const value = patches.get(path);
    if (!value)
      return block;
    patches.delete(path);
    return { ...object(block), cache_control: value };
  });
}
function requestDigest(params, shape, row, messages) {
  const digest = createHash7("sha256").update("{");
  const patches = controls(row);
  const body = { ...params, ...shape, messages: [] };
  const keys = Object.keys(body).filter((k) => !["metadata", "stream", "thread", "diagnostics", "safeguards", "data_flow"].includes(k)).sort();
  for (const [i, key] of keys.entries()) {
    digest.update((i ? "," : "") + JSON.stringify(key) + ":");
    if (key === "messages") {
      digest.update("[");
      let index = 0;
      for (const raw of messages) {
        const message = object(JSON.parse(raw));
        message.content = decorate(message.content, "messages/" + index + "/content", patches);
        digest.update((index++ ? "," : "") + canonical(message));
      }
      digest.update("]");
    } else {
      const value = body[key];
      digest.update(canonical(key === "system" || key === "tools" ? decorate(value, key, patches) : value));
    }
  }
  if (patches.size)
    invalid("cache control points outside request");
  return digest.update("}").digest("hex");
}
function checkSignedContent(source, target) {
  if (!source || typeof source !== "object")
    return;
  if (Array.isArray(source)) {
    source.forEach((item, i) => checkSignedContent(item, Array.isArray(target) ? target[i] : undefined));
    return;
  }
  if (source.type === "thinking" && typeof source.signature === "string" || source.type === "redacted_thinking") {
    if (JSON.stringify(target) !== JSON.stringify(source))
      invalid("signed thinking changed during transformation");
    return;
  }
  const after = target && typeof target === "object" && !Array.isArray(target) ? target : {};
  for (const [key, value] of Object.entries(source))
    checkSignedContent(value, after[key]);
}
function* rewriteClaudeArchive(rows, transform, projection) {
  const directory = mkdtempSync2(join11(tmpdir2(), "agent-go-claude-"));
  let db;
  try {
    let remember = function(source, target, expected) {
      const id = hash2(source), mapped = hash2(target);
      if (expected !== undefined && expected !== id)
        invalid("content hash mismatch");
      put.run(id, mapped, JSON.stringify(source), JSON.stringify(target));
      return mapped;
    }, flushAssistant = function() {
      if (group)
        remember({ role: "assistant", content: group.source }, { role: "assistant", content: group.target });
      group = undefined;
    };
    db = new DatabaseSync(join11(directory, "archive.sqlite"));
    db.exec(`CREATE TABLE bodies (id TEXT PRIMARY KEY, mapped TEXT, source TEXT, target TEXT);
      CREATE TABLE requests (id TEXT PRIMARY KEY, base TEXT, kept INTEGER, length INTEGER);
      CREATE TABLE suffix (request TEXT, pos INTEGER, body TEXT, PRIMARY KEY(request,pos));
      BEGIN;`);
    const put = db.prepare("INSERT OR IGNORE INTO bodies VALUES (?,?,?,?)");
    const body = db.prepare("SELECT * FROM bodies WHERE id=?");
    const request = db.prepare("SELECT length FROM requests WHERE id=?");
    const putRequest = db.prepare("INSERT INTO requests VALUES (?,?,?,?)");
    const putSuffix = db.prepare("INSERT INTO suffix VALUES (?,?,?)");
    const chain = db.prepare(`WITH RECURSIVE chain(id,base,kept,lim) AS (
      SELECT id,base,kept,length FROM requests WHERE id=?
      UNION ALL SELECT r.id,r.base,r.kept,min(chain.lim,chain.kept)
        FROM requests r JOIN chain ON r.id=chain.base WHERE chain.kept>0 AND chain.lim>0)
      SELECT bodies.source,bodies.target FROM chain JOIN suffix ON suffix.request=chain.id AND suffix.pos<chain.lim
      JOIN bodies ON bodies.id=suffix.body ORDER BY suffix.pos`);
    let group;
    for (const row of rows) {
      const out = transform(structuredClone(row));
      checkSignedContent(row, out);
      if (row.type === "api-request")
        flushAssistant();
      if (row.type === "api-request-shape") {
        if (typeof row.shapeHash !== "string")
          invalid("missing shape hash");
        out.shapeHash = remember(object(row.shape), object(out.shape), row.shapeHash);
      } else if (row.type === "api-request-blob") {
        if (typeof row.hash !== "string")
          invalid("missing blob hash");
        out.hash = remember(object(row.message), object(out.message), row.hash);
      } else if (row.type === "assistant" || row.type === "user") {
        const source = object(row.message), target = object(out.message);
        const wire = (m) => ({ role: m.role, content: typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content });
        remember(wire(source), wire(target));
        if (row.type === "assistant" && typeof source.id === "string" && typeof row.apiBlockIndex === "number") {
          const id = JSON.stringify([row.requestRef, source.id]);
          if (group?.id !== id)
            flushAssistant();
          group ??= { id, source: [], target: [], next: 0, bytes: 0 };
          if (row.apiBlockIndex !== group.next || !Array.isArray(source.content) || !Array.isArray(target.content))
            invalid("assistant block order");
          group.next += source.content.length;
          group.bytes += Buffer.byteLength(JSON.stringify(source.content)) + Buffer.byteLength(JSON.stringify(target.content));
          if (group.bytes > 2 * MAX_SESSION_RECORD_BYTES)
            invalid("assembled assistant exceeds record bound");
          for (const block of source.content)
            group.source.push(block);
          for (const block of target.content)
            group.target.push(block);
        }
      } else if (row.type === "api-request") {
        if (row.cut || row.withheld || !Array.isArray(row.tail) || !offset(row.keep) || typeof row.id !== "string" || typeof row.shapeHash !== "string" || typeof row.requestDigest !== "string")
          invalid("request header");
        const shape = body.get(row.shapeHash);
        if (!shape)
          invalid("missing shape");
        const base = typeof row.base === "string" ? row.base : null;
        if (row.keep && (!base || Number(request.get(base)?.length ?? -1) < row.keep))
          invalid("missing base request");
        putRequest.run(row.id, row.keep ? base : null, row.keep, row.keep + row.tail.length);
        out.shapeHash = String(shape.mapped);
        out.tail = row.tail.map((id, i) => {
          if (typeof id !== "string")
            invalid("message reference");
          const found = body.get(id);
          if (!found)
            invalid("missing message " + id);
          putSuffix.run(row.id, row.keep + i, id);
          return String(found.mapped);
        });
        const id = row.id;
        function* messages(field) {
          for (const item of chain.iterate(id))
            yield String(item[field]);
        }
        if (requestDigest(object(row.params), JSON.parse(String(shape.source)), row, messages("source")) !== row.requestDigest)
          invalid("request digest mismatch");
        const targetShape = object(JSON.parse(String(shape.target)));
        out.requestDigest = requestDigest(object(out.params), targetShape, out, messages("target"));
        if (projection?.requestId === id) {
          function* wireMessages() {
            for (const raw of messages("target"))
              yield object(JSON.parse(raw));
          }
          projection.accept(targetShape, object(out.params), wireMessages());
        }
      }
      yield out;
    }
  } finally {
    try {
      db?.close();
    } finally {
      rmSync4(directory, { recursive: true, force: true });
    }
  }
}

// src/claude-checkpoint.ts
var uuid2 = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
var auxiliary = new Set([
  "queue-operation",
  "atis-latch",
  "cost-state",
  "mode",
  "tools-used",
  "last-prompt",
  "custom-title",
  "api-request-blob",
  "api-request-shape",
  "api-request"
]);
function record2(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function fail(reason) {
  throw new Error("Invalid or unsupported Claude checkpoint: " + reason);
}
function claudePeripheralKind(row) {
  if (row.type === "api-request-route") {
    const known = row.provider === "unrecorded" && row.credential === "unrecorded" || row.provider === "customEndpoint" && row.credential === "token";
    return known && Object.keys(row).every((key) => ["type", "sessionId", "provider", "credential"].includes(key)) ? row.type : undefined;
  }
  if (auxiliary.has(String(row.type)) || ["user", "assistant", "attachment"].includes(String(row.type)))
    return;
  const kind = row.type === "system" ? row.subtype : row.type;
  if (row.cwd !== undefined && (typeof row.cwd !== "string" || !isAbsolute3(row.cwd)))
    return;
  const { type, subtype, uuid, parentUuid, sessionId, cwd, ...fields } = row;
  if (typeof kind === "string" && peripheralMetadata(kind, { ...fields, subtype }))
    return kind;
}
function validateClaudeRow(row) {
  if (!record2(row) || typeof row.type !== "string" || typeof row.sessionId !== "string" || !uuid2.test(row.sessionId))
    fail("session envelope");
  if (auxiliary.has(row.type))
    return;
  const peripheral = claudePeripheralKind(row);
  if (peripheral && row.uuid === undefined && row.parentUuid === undefined)
    return;
  const compact = row.type === "system" && row.subtype === "compact_boundary";
  if (compact && (row.parentUuid !== null || typeof row.logicalParentUuid !== "string" || !uuid2.test(row.logicalParentUuid) || !record2(row.compactMetadata) || !["manual", "auto"].includes(String(row.compactMetadata.trigger)))) {
    fail("invalid compaction boundary");
  }
  if (!compact && !peripheral && !["user", "assistant", "attachment"].includes(row.type))
    fail("unrecognized history boundary " + row.type);
  if (typeof row.uuid !== "string" || !uuid2.test(row.uuid) || row.parentUuid !== null && (typeof row.parentUuid !== "string" || !uuid2.test(row.parentUuid)) || typeof row.cwd !== "string" || !isAbsolute3(row.cwd) || typeof row.version !== "string" || versionTier("claude", row.version) === "unsupported")
    fail("message identity, workspace or producer version");
  if (!compact && !peripheral && row.type !== "attachment" && (!record2(row.message) || row.message.role !== row.type))
    fail("message role");
}

class ClaudeRateLimitBoundary {
  phase = "idle";
  parent;
  text;
  archive;
  previousText;
  accepted;
  archiveDeclared = false;
  closed(row) {
    if (row.type !== "assistant" || !record2(row.message))
      return false;
    if (this.accepted && this.accepted.leaf === row.uuid)
      return true;
    return !row.isApiErrorMessage && row.message.stop_reason === "end_turn" && (typeof row.requestRef === "string" || !this.archiveDeclared);
  }
  observe(row) {
    if (row.isSidechain)
      return;
    if (row.requestRef !== undefined || ["api-request", "api-request-blob", "api-request-shape"].includes(String(row.type)))
      this.archiveDeclared = true;
    if (row.type === "api-request" && this.phase === "user") {
      if (this.archive || typeof row.id !== "string" || !record2(row.thread) || row.thread.type !== "none")
        this.phase = "idle";
      else
        this.archive = row.id;
      return;
    }
    if (!["assistant", "user", "attachment"].includes(String(row.type)))
      return;
    this.accepted = undefined;
    if (row.parentUuid !== this.parent)
      this.phase = "idle";
    this.parent = String(row.uuid);
    if (row.type === "attachment")
      return;
    const msg = row.message;
    if (!record2(msg)) {
      this.phase = "idle";
      return;
    }
    if (row.type === "user" && row.isMeta !== true && row.isCompactSummary !== true && this.phase === "completed" && typeof msg.content === "string" && msg.content.length) {
      this.phase = "user";
      this.text = msg.content;
      this.archive = undefined;
      return;
    }
    if (row.type === "assistant" && this.phase === "user" && this.text && this.archive && this.previousText && row.isApiErrorMessage === true && row.apiErrorStatus === 429 && row.error === "rate_limit" && row.apiErrorType === "rate_limit_error" && row.failedResponseHadNoToolCall === true && !row.requestRef && msg.stop_reason === "stop_sequence" && Array.isArray(msg.content) && msg.content.every((block) => record2(block) && block.type === "text")) {
      this.accepted = { leaf: this.parent, requestId: this.archive, userText: this.text, previousText: this.previousText };
    }
    this.phase = row.type === "assistant" && !row.isApiErrorMessage && msg.stop_reason === "end_turn" && typeof row.requestRef === "string" ? "completed" : "idle";
    const blocks = Array.isArray(msg.content) ? msg.content : [];
    const finalBlock = blocks.at(-1);
    this.previousText = this.phase === "completed" && record2(finalBlock) && finalBlock.type === "text" && typeof finalBlock.text === "string" ? finalBlock.text : undefined;
    this.text = undefined;
    this.archive = undefined;
  }
}
function projectClaudeMessage(wire, pending, emit) {
  const role = wire.role;
  if (role === "system") {
    const parts = typeof wire.content === "string" ? [{ type: "text", text: wire.content }] : wire.content;
    if (Object.keys(wire).some((key) => !["role", "content"].includes(key)) || !Array.isArray(parts) || parts.some((block) => !record2(block) || block.type !== "text" || typeof block.text !== "string" || Object.keys(block).some((key) => !["type", "text"].includes(key))))
      fail("system wire context must contain only text");
    emit({ role: "system", content: parts, timestamp: 0 });
    return;
  }
  if (role !== "user" && role !== "assistant")
    fail("wire role");
  const parts = typeof wire.content === "string" ? [{ type: "text", text: wire.content }] : wire.content;
  if (!Array.isArray(parts))
    fail("message content");
  let content = [];
  function flush() {
    if (!content.length)
      return;
    emit({ role, content, timestamp: 0, ...role === "assistant" ? { stopReason: content.some((b) => b.type === "toolCall") ? "toolUse" : "stop" } : {} });
    content = [];
  }
  for (const item of parts) {
    const block = item;
    if (!record2(block))
      fail("message block");
    if (block.type === "text" && typeof block.text === "string")
      content.push({ type: "text", text: block.text });
    else if (role === "assistant" && block.type === "thinking" && typeof block.thinking === "string")
      content.push({ type: "thinking", thinking: block.thinking, ...typeof block.signature === "string" ? { thinkingSignature: block.signature } : {} });
    else if (role === "assistant" && block.type === "redacted_thinking" && typeof block.data === "string")
      content.push({ type: "thinking", thinking: "", redacted: true, thinkingSignature: block.data });
    else if (role === "assistant" && block.type === "tool_use" && typeof block.name === "string" && typeof block.id === "string" && block.id && record2(block.input)) {
      if (pending.has(block.id))
        fail("duplicate open tool id");
      pending.set(block.id, block.name);
      content.push({ type: "toolCall", id: block.id, name: block.name, arguments: block.input });
    } else if (role === "user" && block.type === "tool_result" && typeof block.tool_use_id === "string") {
      const name = pending.get(block.tool_use_id);
      if (!name)
        fail("orphan tool result");
      flush();
      pending.delete(block.tool_use_id);
      const result = typeof block.content === "string" ? [{ type: "text", text: block.content }] : block.content ?? [];
      if (!Array.isArray(result))
        fail("tool result content");
      emit({ role: "toolResult", toolCallId: block.tool_use_id, toolName: name, content: result, isError: block.is_error === true, timestamp: 0 });
    } else
      fail("unrecognized " + role + " block " + String(block.type));
  }
  flush();
}
var emptyCoordinates = () => ({ hiddenTextBlocks: [], summaryTextBlocks: [] });
function visibility(row) {
  if (row.isCompactSummary === true || row.isMeta === true && row.capsuleCompactionContext === true)
    return "summary";
  return row.isMeta === true ? "hidden" : "human";
}
function claudePath(db, leaf, usersOnly = true) {
  const ancestry = `WITH RECURSIVE a(seq,parent,row) AS (
    SELECT rowid,parent,row FROM nodes WHERE id=? AND side=0 UNION ALL
    SELECT n.rowid,n.parent,n.row FROM nodes n JOIN a ON n.id=a.parent
    WHERE n.side=0 AND n.rowid<a.seq)`;
  if (!db.prepare(ancestry + " SELECT 1 AS rooted FROM a WHERE parent IS NULL").get(leaf))
    fail("incomplete or out-of-order selected display ancestry");
  const filter = usersOnly ? " WHERE json_extract(row,'$.type')='user'" : "";
  const path = db.prepare(ancestry + " SELECT row FROM a" + filter + " ORDER BY seq");
  return function* () {
    for (const record of path.iterate(leaf))
      yield JSON.parse(String(record.row));
  };
}
function* textBlocks(content) {
  if (typeof content === "string") {
    yield [0, content];
    return;
  }
  if (!Array.isArray(content))
    return;
  for (const [index, block] of content.entries())
    if (record2(block) && block.type === "text" && typeof block.text === "string")
      yield [index, block.text];
}
function textCoordinates(path, messages) {
  const key = (text) => createHash8("sha256").update(text).digest("hex");
  const candidates = new Map;
  for (const row of path())
    if (visibility(row) !== "human" && record2(row.message))
      for (const [, text] of textBlocks(row.message.content))
        candidates.set(key(text), { history: [], positions: [] });
  if (!candidates.size)
    return emptyCoordinates();
  for (const row of path())
    if (record2(row.message))
      for (const [, text] of textBlocks(row.message.content))
        candidates.get(key(text))?.history.push(visibility(row));
  let index = 0;
  for (const message of messages()) {
    if (message.role === "user")
      for (const [block, text] of textBlocks(message.content))
        candidates.get(key(text))?.positions.push([index, block]);
    index++;
  }
  const hidden = new Map, summary = new Map;
  for (const { history, positions } of candidates.values()) {
    const aligned = history.length === positions.length;
    if (!aligned && history.some((kind) => kind !== history[0]))
      continue;
    for (const [i, [row, block]] of positions.entries()) {
      const kind = history[aligned ? i : 0];
      if (kind === "human")
        continue;
      const table = kind === "summary" ? summary : hidden;
      const fields = table.get(row) ?? [];
      fields.push(block);
      table.set(row, fields);
    }
  }
  const pack = (map) => [...map].sort((a, b) => a[0] - b[0]).map(([row, blocks]) => [row, ...blocks.sort((a, b) => a - b)]);
  return { hiddenTextBlocks: pack(hidden), summaryTextBlocks: pack(summary) };
}
function legacyHiddenBlocks(native, messages, sourceLeaf) {
  const directory = mkdtempSync3(join12(tmpdir3(), "capsule-claude-display-"));
  let db;
  try {
    db = new DatabaseSync(join12(directory, "branches.sqlite"));
    db.exec("CREATE TABLE nodes(id TEXT PRIMARY KEY,parent TEXT,side INTEGER,row TEXT); BEGIN");
    const put = db.prepare("INSERT INTO nodes VALUES(?,?,0,?)");
    let leaf = "", hasMeta = false;
    for (const row of native()) {
      if (row.isSidechain || typeof row.uuid !== "string" || !(typeof row.parentUuid === "string" || row.parentUuid === null))
        continue;
      const isUser = row.type === "user" && record2(row.message);
      if (isUser && visibility(row) !== "human")
        hasMeta = true;
      const body = isUser ? { type: "user", isMeta: row.isMeta, isCompactSummary: row.isCompactSummary, capsuleCompactionContext: row.capsuleCompactionContext, message: { content: [...textBlocks(row.message.content)].map(([, text]) => ({ type: "text", text })) } } : { type: row.type };
      put.run(row.uuid, row.parentUuid, JSON.stringify(body));
      if (row.type === "user" || row.type === "assistant")
        leaf = row.uuid;
    }
    return hasMeta ? textCoordinates(claudePath(db, sourceLeaf ?? leaf), messages) : emptyCoordinates();
  } finally {
    try {
      db?.close();
    } finally {
      rmSync5(directory, { recursive: true, force: true });
    }
  }
}
function claudeVisibility(native, messages, header) {
  const meta = header.agentGoClaude;
  const known = record2(meta) && meta.hiddenTextBlocks !== undefined ? meta : legacyHiddenBlocks(native, messages, record2(meta) && typeof meta.sourceLeaf === "string" ? meta.sourceLeaf : undefined);
  const mask = new Map;
  function mark(rows, kind) {
    if (!Array.isArray(rows))
      fail("invalid Claude display coordinates");
    for (const entry of rows) {
      if (!Array.isArray(entry) || entry.length < 2 || entry.some((n) => typeof n !== "number" || !Number.isSafeInteger(n) || n < 0))
        fail("invalid Claude display coordinates");
      const [row, ...blocks] = entry, fields = mask.get(row) ?? new Map;
      for (const index of blocks) {
        if (fields.has(index))
          fail("overlapping Claude display coordinates");
        fields.set(index, kind);
      }
      mask.set(row, fields);
    }
  }
  mark(known.hiddenTextBlocks, "hidden");
  mark(known.summaryTextBlocks ?? [], "summary");
  return function* (source) {
    let index = 0;
    for (const row of source) {
      const fields = mask.get(index++);
      if (!fields) {
        yield row;
        continue;
      }
      const parts = typeof row.content === "string" ? [{ type: "text", text: row.content }] : row.content;
      if (row.role !== "user" || !Array.isArray(parts))
        fail("Claude display coordinates require a user message");
      for (const block of fields.keys())
        if (!record2(parts[block]) || parts[block].type !== "text")
          fail("Claude display coordinates require a text block");
      let content = [], kind = "human";
      function* flush() {
        if (content.length)
          yield { ...row, content, ...kind === "summary" ? { capsuleCompactionContext: true } : {} };
        content = [];
      }
      for (const [block, part] of parts.entries()) {
        const next = fields.get(block) ?? "human";
        if (next === "hidden")
          continue;
        if (next !== kind) {
          yield* flush();
          kind = next;
        }
        content.push(part);
      }
      yield* flush();
    }
  };
}
function projectTranscriptOnly(path, emit) {
  const pending = new Map;
  let hasUser = false, assistantId;
  for (const row of path()) {
    if (row.type === "attachment")
      fail("transcript-only checkpoint has an attachment without a request archive");
    if (row.type !== "user" && row.type !== "assistant")
      continue;
    const message = row.message;
    if (!record2(message) || row.isApiErrorMessage)
      fail("transcript-only history contains an incomplete response");
    if (row.type === "user") {
      if (pending.size && !(Array.isArray(message.content) && message.content.every((block) => record2(block) && block.type === "tool_result")))
        fail("transcript-only history interrupts an open tool call");
      hasUser = true;
    } else {
      if (!hasUser)
        fail("transcript-only history starts without a user turn");
      if (pending.size && (!assistantId || message.id !== assistantId))
        fail("transcript-only history has an unanswered tool call");
      assistantId = message.id;
    }
    projectClaudeMessage(message, pending, emit);
  }
  if (pending.size)
    fail("unclosed tool use");
}
function captureClaudeSpool(session, directory, leafId, originalSession = session) {
  const sourceStamp = stamp(session);
  const nativePath = join12(directory, "native.jsonl"), messagesPath = join12(directory, "messages.jsonl");
  const headerPath = join12(directory, "header.json"), modelPath = join12(directory, "model.json");
  const db = new DatabaseSync(join12(directory, "branches.sqlite"));
  try {
    db.exec("CREATE TABLE nodes(id TEXT PRIMARY KEY,parent TEXT,side INTEGER,row TEXT NOT NULL); BEGIN");
    const exists = db.prepare("SELECT side FROM nodes WHERE id=?");
    const insert = db.prepare("INSERT INTO nodes VALUES(?,?,?,?)");
    const quota = new ClaudeRateLimitBoundary;
    let compactRoot, hasMeta = false;
    let structuralProducer;
    const peripheral = new PeripheralEventLog;
    let sessionId, last, queued = false;
    for (const row of rowsFromFile(session)) {
      validateClaudeRow(row);
      const sideband = claudePeripheralKind(row);
      if (sideband)
        peripheral.record(sideband);
      if (typeof row.version === "string" && versionTier("claude", row.version) === "compatible-structural")
        structuralProducer ??= row.version;
      quota.observe(row);
      sessionId ??= String(row.sessionId);
      if (sessionId !== row.sessionId)
        fail("mixed session identities");
      if (row.type === "user" && !row.isSidechain && visibility(row) !== "human")
        hasMeta = true;
      if (row.type === "queue-operation")
        queued = row.operation === "enqueue";
      if (row.uuid === undefined || auxiliary.has(String(row.type)))
        continue;
      if (compactRoot && !row.isSidechain) {
        if (row.type !== "user" || row.isCompactSummary !== true || row.parentUuid !== compactRoot)
          fail("compaction summary does not continue the new root");
        compactRoot = undefined;
      }
      if (row.type === "system" && row.subtype === "compact_boundary" && !row.isSidechain) {
        if (exists.get(String(row.logicalParentUuid))?.side !== 0)
          fail("unresolved compaction logical parent");
        compactRoot = String(row.uuid);
        last = undefined;
      }
      if (row.parentUuid !== null && !exists.get(String(row.parentUuid)))
        fail("unresolved parent");
      insert.run(String(row.uuid), row.parentUuid, row.isSidechain === true ? 1 : 0, JSON.stringify(row));
      if (!row.isSidechain && (row.type === "assistant" || row.type === "user"))
        last = String(row.uuid);
    }
    const leaf = leafId ?? last;
    if (leafId && leafId !== last)
      fail("selecting a non-current Claude leaf requires a native branch fork");
    const selected = leaf && db.prepare("SELECT row FROM nodes WHERE id=? AND side=0").get(leaf);
    if (!selected || queued && !leafId)
      fail("no closed main branch");
    const finalRow = JSON.parse(String(selected.row)), final = finalRow.message;
    const denied = quota.accepted?.leaf === leaf ? quota.accepted : undefined;
    if (!record2(final) || !quota.closed(finalRow))
      fail("complete the assistant turn before capture");
    const transcriptOnly = !quota.archiveDeclared;
    const ancestry = db.prepare(`WITH RECURSIVE a(id,parent,side) AS
      (SELECT id,parent,side FROM nodes WHERE id=? UNION ALL
       SELECT n.id,n.parent,n.side FROM nodes n JOIN a ON a.parent=n.id)
      SELECT sum(side) AS side FROM a`).get(leaf);
    if (Number(ancestry?.side) !== 0)
      fail("sidechain in main branch");
    let observed = false, model;
    let prompt = [];
    let declaredTools = [];
    const fd = openSync9(messagesPath, "wx", 384);
    try {
      if (transcriptOnly) {
        projectTranscriptOnly(claudePath(db, leaf, false), (row) => writeAll(fd, JSON.stringify(row) + `
`));
        writeJsonRows(nativePath, rewriteClaudeArchive(rowsFromFile(session), (r) => r));
        model = final.model;
        observed = true;
      } else
        writeJsonRows(nativePath, rewriteClaudeArchive(rowsFromFile(session), (r) => r, {
          requestId: denied?.requestId ?? String(finalRow.requestRef),
          accept(shape, params, messages) {
            const pending = new Map;
            const emit = (r) => writeAll(fd, JSON.stringify(r) + `
`);
            if (observed || !Array.isArray(shape.system) || !Array.isArray(shape.tools))
              fail("request shape");
            let tail, previous;
            for (const item of messages) {
              projectClaudeMessage(item, pending, emit);
              previous = tail;
              tail = item;
            }
            if (denied && (previous?.role !== "assistant" || !Array.isArray(previous.content) || !previous.content.some((block) => record2(block) && block.type === "text" && block.text === denied.previousText) || tail?.role !== "user" || !Array.isArray(tail.content) || !tail.content.some((block) => record2(block) && block.type === "text" && block.text === denied.userText))) {
              fail("429 request archive does not contain the unanswered user turn");
            }
            const response = db.prepare(`WITH RECURSIVE a(id,parent,row,depth) AS (
            SELECT id,parent,row,0 FROM nodes WHERE id=? UNION ALL
            SELECT n.id,n.parent,n.row,a.depth+1 FROM nodes n JOIN a ON n.id=a.parent)
            SELECT row FROM a WHERE json_extract(row,'$.requestRef')=?
            AND json_extract(row,'$.message.id')=? ORDER BY depth DESC`);
            if (!denied)
              for (const part of response.iterate(leaf, String(finalRow.requestRef), String(final.id)))
                projectClaudeMessage(JSON.parse(String(part.row)).message, pending, emit);
            if (pending.size)
              fail("unclosed tool use");
            prompt = shape.system.map((b) => record2(b) && typeof b.text === "string" ? b.text : fail("system block"));
            declaredTools = shape.tools;
            model = params.model;
            observed = true;
          }
        }));
    } finally {
      closeSync9(fd);
    }
    if (!observed)
      fail("selected assistant request unavailable");
    const bucket = dirname6(originalSession), projects = dirname6(bucket);
    const config = basename2(projects) === "projects" && basename2(bucket) === claudeProjectDirectory(String(finalRow.cwd)) ? dirname6(projects) : undefined;
    const coordinates = hasMeta ? textCoordinates(claudePath(db, leaf), () => rowsFromFile(messagesPath)) : emptyCoordinates();
    const header = {
      systemPrompt: prompt.join(`
`),
      tools: declaredTools,
      agentGoClaude: {
        sessionId,
        sourceLeaf: leaf,
        cwd: finalRow.cwd,
        config,
        ...transcriptOnly ? { viewSource: "transcript-only" } : {},
        ...structuralProducer && structuralProducer !== finalRow.version ? { structuralProducer } : {},
        ...coordinates
      },
      ...!transcriptOnly ? { agentGoToolDialect: {
        version: 1,
        harness: "claude",
        provenance: "native-request",
        builtins: declaredTools.filter(record2).map((t) => t.name).filter((n) => typeof n === "string" && !n.startsWith("mcp__")),
        custom: declaredTools.filter(record2).map((t) => t.name).filter((n) => typeof n === "string" && n.startsWith("mcp__"))
      } } : {}
    };
    writeFileSync6(headerPath, JSON.stringify(header), { mode: 384 });
    writeFileSync6(modelPath, JSON.stringify({ provider: "anthropic", model }), { mode: 384 });
    assertStamp(session, sourceStamp);
    return {
      version: 1,
      harness: "claude",
      harnessVersion: String(finalRow.version),
      directory,
      nativePath,
      messagesPath,
      ...peripheral.present ? { nativeExtensions: ["ignorable-event"] } : {},
      headerPath,
      modelPath,
      notes: [...peripheral.notes(), ...transcriptOnly ? ["Reconstructed the closed Claude transcript from its recorded branch. No HTTP request archive was recorded. The original provider request, system prompt and active tool registry cannot be verified."] : [], ...denied ? ["Claude Code received HTTP 429 before running a tool in the new turn. The last verified request retains the unanswered user message."] : []],
      sourceStamp,
      ...leafId ? { leafId } : {},
      memory: {
        payload: "bounded-records",
        recordLimitBytes: MAX_SESSION_RECORD_BYTES,
        index: "disk-backed",
        metadata: "surface positions, validator coordinates and v1 object identifiers"
      }
    };
  } finally {
    db.close();
  }
}

// src/caller-tools.ts
import { realpathSync as realpathSync4, lstatSync as lstatSync2 } from "node:fs";
import { homedir as homedir4, tmpdir as tmpdir4 } from "node:os";
import { basename as basename4, join as join15, resolve as resolve8, relative as relative2, isAbsolute as isAbsolute5 } from "node:path";

// src/codex-shell-trace.ts
import { parse } from "acorn";
function member(node, owner, name) {
  return node.type === "MemberExpression" && !node.computed && !node.optional && node.object.type === "Identifier" && node.object.name === owner && node.property.type === "Identifier" && node.property.name === name;
}
function literal(node) {
  if (node.type === "Literal" && !("regex" in node) && typeof node.value !== "bigint")
    return node.value;
  if (node.type === "TemplateLiteral" && !node.expressions.length)
    return node.quasis[0].value.cooked ?? undefined;
  if (node.type === "ArrayExpression" && node.elements.every((v) => v?.type === "Literal" && typeof v.value === "string"))
    return node.elements.map((v) => v.value);
}
function shellArgs(call) {
  const [input] = call.arguments;
  if (!member(call.callee, "tools", "exec_command") || call.optional || call.arguments.length !== 1 || input.type !== "ObjectExpression")
    return;
  const args = Object.create(null);
  for (const prop of input.properties) {
    if (prop.type !== "Property" || prop.computed || prop.method || prop.shorthand || prop.kind !== "init")
      return;
    const key = prop.key.type === "Identifier" ? prop.key.name : prop.key.type === "Literal" ? prop.key.value : null;
    if (typeof key !== "string" || ["__proto__", "constructor", "prototype"].includes(key) || Object.hasOwn(args, key))
      return;
    const value = literal(prop.value);
    if (value === undefined)
      return;
    args[key] = value;
  }
  return typeof args.cmd === "string" && args.cmd.trim() ? args : undefined;
}
function awaited(node) {
  if (node.type === "MemberExpression" && !node.computed && !node.optional && node.property.type === "Identifier" && node.property.name === "output" && node.object.type === "AwaitExpression") {
    const calls = awaited(node.object);
    return calls?.length === 1 ? calls : undefined;
  }
  if (node.type !== "AwaitExpression" || node.argument.type !== "CallExpression")
    return;
  const call = node.argument, single = shellArgs(call);
  if (single)
    return [single];
  const [array] = call.arguments;
  if (!member(call.callee, "Promise", "all") || call.optional || call.arguments.length !== 1 || array.type !== "ArrayExpression")
    return;
  const calls = [];
  for (const elem of array.elements) {
    const args = elem?.type === "CallExpression" && shellArgs(elem);
    if (!args || calls.length === 64)
      return;
    calls.push(args);
  }
  return calls.length ? calls : undefined;
}
function codexShellScript(input, includeUnprinted = false) {
  if (typeof input !== "string" || input.length > 128 * 1024)
    return;
  try {
    const program = parse(input, { ecmaVersion: 2022, sourceType: "module" });
    let binding;
    const calls = [];
    for (const stmt of program.body) {
      if (stmt.type === "EmptyStatement")
        continue;
      if (stmt.type === "VariableDeclaration" && stmt.kind === "const" && stmt.declarations.length === 1 && !binding) {
        const { id, init } = stmt.declarations[0];
        const found = init && awaited(init);
        if (id.type !== "Identifier" || ["tools", "Promise", "console", "nodeRepl", "text"].includes(id.name) || !found)
          return;
        binding = { name: id.name, calls: found };
        continue;
      }
      if (includeUnprinted && stmt.type === "ExpressionStatement" && stmt.expression.type === "AwaitExpression") {
        const found = awaited(stmt.expression);
        if (!found || binding)
          return;
        calls.push(...found);
        if (calls.length > 64)
          return;
        continue;
      }
      if (stmt.type !== "ExpressionStatement" || stmt.expression.type !== "CallExpression")
        return;
      const call = stmt.expression, out = call.callee;
      if (call.optional || call.arguments.length !== 1 || !(out.type === "Identifier" && out.name === "text" || member(out, "nodeRepl", "write") || member(out, "console", "log")))
        return;
      const arg = call.arguments[0];
      if (arg.type === "SpreadElement")
        return;
      if (binding) {
        if (!(arg.type === "Identifier" && arg.name === binding.name || member(arg, binding.name, "output") && binding.calls.length === 1))
          return;
        calls.push(...binding.calls);
        binding = undefined;
      } else {
        const found = awaited(arg);
        if (!found)
          return;
        calls.push(...found);
      }
      if (calls.length > 64)
        return;
    }
    if (includeUnprinted && binding)
      calls.push(...binding.calls);
    else if (binding)
      return;
    return calls.length && calls.length <= 64 ? calls : undefined;
  } catch {
    return;
  }
}
function frame(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj))
    return false;
  const f = obj;
  return typeof f.output === "string" && typeof f.chunk_id === "string" && (f.exit_code == null || Number.isSafeInteger(f.exit_code));
}
function codexShellResults(content, count, failed) {
  const frames = [];
  const chunks = content.map((block) => typeof block.text === "string" ? block.text : "");
  const envelope = /^Script completed\s+(?:Wall time:?\s+[\d.]+\s+seconds?\s+)?Output:[ \t]*(?:\r?\n)?/i;
  const raw = chunks.map((chunk) => chunk.replace(envelope, "")).join(`
`);
  let parsed = true;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim())
      continue;
    try {
      const value = JSON.parse(line);
      const group = Array.isArray(value) ? value : [value];
      if (!group.length || !group.every(frame)) {
        parsed = false;
        break;
      }
      for (const part of group)
        frames.push(part);
    } catch {
      parsed = false;
      break;
    }
  }
  const results = Array.from({ length: count }, (_, i) => {
    if (parsed && frames.length && (count === 1 || frames.length === count)) {
      const assigned = count === 1 ? frames : [frames[i]];
      return { text: assigned.map((f) => f.output).join(""), error: failed || assigned.some((f) => typeof f.exit_code === "number" && f.exit_code !== 0) };
    }
    if (count === 1 && !/"chunk_id"\s*:/.test(raw))
      return { text: raw, error: failed };
    return { text: "Output retained in the source archive.", error: failed };
  });
  return results;
}

// src/worktree-roots.ts
import { spawnSync } from "node:child_process";
import { existsSync as existsSync3, realpathSync as realpathSync3 } from "node:fs";
import { isAbsolute as isAbsolute4, join as join13, resolve as resolve6 } from "node:path";
function canonicalDirectory(path) {
  if (typeof path !== "string" || !isAbsolute4(path))
    return;
  try {
    return realpathSync3(path);
  } catch {
    return;
  }
}
function worktreeRoots(workspace) {
  const roots = new Set([workspace]);
  if (!existsSync3(join13(workspace, ".git")))
    return roots;
  const commonDirectory = (path) => {
    const git = spawnSync("git", ["-C", path, "rev-parse", "--git-common-dir"], { encoding: "utf8" });
    return git.status === 0 ? canonicalDirectory(resolve6(path, git.stdout.trimEnd())) : undefined;
  };
  const list = (args) => spawnSync("git", ["-C", workspace, "worktree", "list", "--porcelain", ...args], { encoding: "utf8" });
  let result = list(["-z"]), delimiter = "\x00";
  if (result.status === 129) {
    result = list([]);
    delimiter = `
`;
  }
  if (result.status !== 0)
    return roots;
  const common = delimiter === `
` ? commonDirectory(workspace) : undefined;
  for (const field of result.stdout.split(delimiter)) {
    if (!field.startsWith("worktree "))
      continue;
    const path = canonicalDirectory(field.slice(9));
    if (path && (delimiter === "\x00" || common && commonDirectory(path) === common))
      roots.add(path);
  }
  return roots;
}

// src/cli-paths.ts
import { createHash as createHash9, randomUUID as randomUUID4 } from "node:crypto";
import { mkdirSync as mkdirSync5 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { basename as basename3, join as join14, resolve as resolve7 } from "node:path";
function capsuleHome() {
  const configured = process.env.CAPSULE_HOME || process.env.AGENT_GO_HOME;
  if (configured)
    return resolve7(configured);
  const home = process.env.HOME ? resolve7(process.env.HOME) : homedir3();
  return join14(home, ".agentcapsule");
}
function storePath(explicit, cwd = process.cwd()) {
  const configured = explicit || process.env.CAPSULE_STORE || process.env.AGENT_GO_STORE;
  if (configured) {
    if (configured.includes("://"))
      throw new Error("--store is a local directory. Set the endpoint with --from or --to");
    return resolve7(cwd, configured);
  }
  return join14(capsuleHome(), "store");
}
function storeDirectory(explicit, cwd = process.cwd()) {
  const directory = storePath(explicit, cwd);
  if (!explicit && !process.env.CAPSULE_STORE && !process.env.AGENT_GO_STORE)
    mkdirSync5(directory, { recursive: true, mode: 448 });
  return directory;
}
function portableName(value) {
  const stem = basename3(value).normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+|[-.]+$/g, "").slice(0, 88);
  return stem || "project-" + createHash9("sha256").update(value).digest("hex").slice(0, 10);
}
function restoreDestination(ref) {
  const parent = join14(capsuleHome(), "restores");
  mkdirSync5(parent, { recursive: true, mode: 448 });
  return join14(parent, portableName(ref) + "-" + randomUUID4());
}
function shellWord(value) {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}
function resumeCommand(result, image, store) {
  if (result.registration) {
    if (result.registration.status === "failed")
      throw new Error("DSH import failed: " + result.registration.error);
    const client = result.registration.profile === "web" ? "DeepSeek Harness web" : "DeepSeek Harness Desktop";
    const action = "Open " + shellWord(result.workspace) + " in " + client + " and select " + result.sessionId + " in Sessions.";
    return result.registration.status === "registered" ? action : "Waiting for the Capsule " + (result.registration.profile === "web" ? "web" : "Desktop") + " plugin. " + action + " Registration receipt: " + result.registrationReceipt;
  }
  if (result.harness === "claude") {
    if (!result.claudeHome)
      throw new Error("Missing isolated Claude configuration in recovery");
    return "cd " + shellWord(result.workspace) + " && CLAUDE_CONFIG_DIR=" + shellWord(result.claudeHome) + " claude --resume " + shellWord(result.sessionId);
  }
  if (result.harness === "codex") {
    if (!result.codexHome)
      throw new Error("Missing isolated CODEX_HOME in recovery");
    return "cd " + shellWord(result.workspace) + " && CODEX_HOME=" + shellWord(result.codexHome) + " codex resume " + shellWord(result.sessionId);
  }
  if (result.harness === "pi")
    return "cd " + shellWord(result.workspace) + " && pi --session " + shellWord(result.session);
  const quote = (value) => '"' + value.replace(/["\\]/g, "\\$&") + '"';
  if (result.attachReceipt)
    return "/cap open " + image + " --attach " + quote(result.workspace) + " --on-conflict skip-workspace --store " + quote(store);
  return "/cap open " + image + " " + quote(result.workspace + "-dsh-" + randomUUID4().slice(0, 8)) + " --store " + quote(store);
}

// src/caller-tools.ts
function valueOf(name, workspace) {
  if (name === "HOME")
    return homedir4();
  if (name === "PWD")
    return workspace;
  if (["CODEX_THREAD_ID", "CLAUDE_SESSION_ID", "CLAUDE_CODE_SESSION_ID"].includes(name))
    return process.env[name] ?? "";
}
function tokens(script, cwd) {
  const out = [];
  let word = "", started = false, quote = "";
  function flush() {
    if (started)
      out.push({ kind: "word", value: word });
    word = "";
    started = false;
  }
  for (let i = 0;i < script.length; ) {
    const c = script[i++];
    if (c === "\\" && quote !== "'") {
      const next = script[i++];
      if (next === undefined)
        return;
      if (next !== `
`) {
        word += quote && !['"', "\\", "$", "`"].includes(next) ? "\\" + next : next;
        started = true;
      }
      continue;
    }
    if (quote === c) {
      quote = "";
      continue;
    }
    if (!quote && (c === "'" || c === '"')) {
      quote = c;
      started = true;
      continue;
    }
    if (quote !== "'" && c === "$") {
      const variable = /^(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(script.slice(i));
      if (!variable)
        return;
      const value = valueOf(variable[1] ?? variable[2], cwd);
      if (value === undefined)
        return;
      if (!quote && /[\s*?\[]/.test(value))
        return;
      word += value;
      i += variable[0].length;
      started = true;
      continue;
    }
    if (quote !== "'" && c === "`")
      return;
    if (quote) {
      word += c;
      continue;
    }
    if (c === "#" && !started) {
      const nl = script.indexOf(`
`, i);
      i = nl < 0 ? script.length : nl;
      continue;
    }
    if (c === `
` || c === ";" || c === "|" || c === "&" || c === "<" || c === ">" || !started && /\d/.test(c)) {
      const rest = script.slice(i - 1);
      const redirect = /^(?:\d*(?:>>>|<<<|<<|>>|<>|>&|<&|>\||>|<)|&>>?)/.exec(rest);
      if (redirect) {
        flush();
        out.push({ kind: "redirect", value: redirect[0] });
        i += redirect[0].length - 1;
        continue;
      }
      const op = /^(?:&&|\|\||\|&|\||;|\n)/.exec(rest);
      if (op) {
        flush();
        out.push({ kind: "separator", value: op[0] });
        i += op[0].length - 1;
        continue;
      }
      if (!/\d/.test(c))
        return;
    }
    if (/[(){}*?\[]/.test(c))
      return;
    if (/\s/.test(c)) {
      flush();
      continue;
    }
    if (!started && c === "~" && script[i] === "/")
      word = homedir4();
    else
      word += c;
    started = true;
  }
  if (quote)
    return;
  flush();
  return out;
}
var observers = new Set(["cat", "pwd", "ls", "head", "tail", "wc", "echo", "printf", "grep", "egrep", "fgrep", "basename", "dirname", "which", "true", "false", "test", "[", "sort", "uniq", "cut", "tr"]);
var writers = new Set(["rm", "mv", "cp", "touch", "mkdir", "rmdir", "install", "chmod", "chown", "unlink", "truncate", "dd", "patch", "apply_patch"]);
function capsuleProgram(program) {
  if (program === "cap" || program === "capsule" || program === join15(capsuleHome(), "bin", "cap"))
    return true;
  if (!["cap", "capsule"].includes(basename4(program)) || !program.startsWith("/"))
    return false;
  try {
    return realpathSync4(program) === realpathSync4(process.argv[1]);
  } catch {
    return false;
  }
}
function within(root, file) {
  const sub = relative2(root, file);
  return sub !== ".." && !sub.startsWith("../") && !isAbsolute5(sub);
}
function tempLog(path, cwd, workspace) {
  try {
    const lexical = resolve8(cwd, path), actual = realpathSync4(lexical), project = realpathSync4(workspace);
    const stat = lstatSync2(lexical);
    if (within(workspace, lexical) || within(project, actual) || !stat.isFile() || stat.nlink !== 1)
      return false;
    return [tmpdir4(), "/tmp"].some((dir) => {
      const root = canonicalDirectory(dir);
      return root && within(root, actual);
    });
  } catch {
    return false;
  }
}
function classify(words, ctx, cwd) {
  let i = 0;
  while (i < words.length) {
    if (["command", "exec", "env", "/usr/bin/env"].includes(words[i])) {
      i++;
      continue;
    }
    if (/^(?:LANG|LC_(?:ALL|CTYPE|MESSAGES|COLLATE|NUMERIC|TIME)|NO_COLOR|FORCE_COLOR|TERM|CI|COLUMNS|LINES|GIT_OPTIONAL_LOCKS)=/.test(words[i])) {
      i++;
      continue;
    }
    break;
  }
  const program = words[i] ?? "", args = words.slice(i + 1);
  if (capsuleProgram(program)) {
    if (["sessions", "doctor", "recent", "--help", "-h"].includes(args[0]) || args.includes("--help"))
      return "read";
    if (!["pack", "save", "eject"].includes(args[0]))
      return "unknown";
    const exact = canonicalDirectory(cwd) === canonicalDirectory(ctx.workspace) && args.length === ctx.args.length && args.every((v, n) => v === ctx.args[n]);
    const localOutput = exact ? "caller-output" : "unknown";
    for (let n = 0;n < args.length; n++) {
      const output = /^(--(?:output|out|into|store|attach)|-o)(?:=(.*))?$/.exec(args[n]);
      const path = output ? output[2] ?? args[n + 1] : args[n].startsWith("-o") ? args[n].slice(2) : undefined;
      if (!path)
        continue;
      const target = resolve8(cwd, path);
      if (within(ctx.workspace, target))
        return localOutput;
      try {
        if (within(realpathSync4(ctx.workspace), realpathSync4(target)))
          return localOutput;
      } catch {}
    }
    return exact ? "caller" : "attempt";
  }
  const name = basename4(program);
  if (program !== name && !["/bin/" + name, "/usr/bin/" + name].includes(program))
    return "unknown";
  if (writers.has(name))
    return "write";
  if (name === "rg")
    return args.some((a) => /^--(?:pre|hostname-bin)(?:=|$)/.test(a)) ? "unknown" : "read";
  if (name === "sed")
    return args.length >= 2 && args[0] === "-n" && /^\d+(?:,\d+)?p$/.test(args[1]) && args.slice(2).every((v) => !v.startsWith("-")) ? "read" : "unknown";
  if (name === "jq")
    return args.length > 0 && args.every((a) => /^-[erMc]+$/.test(a) || /^\.(?:[\w.]+|\[\d+\])*$/.test(a)) ? "read" : "unknown";
  if (name === "git")
    return ["status", "rev-parse", "ls-files"].includes(args[0]) ? "read" : "unknown";
  if (name === "tee") {
    const files = args.filter((a) => a !== "-a" && a !== "--");
    return files.every((f) => tempLog(f, cwd, ctx.workspace) || f === "/dev/null") ? "read" : "write";
  }
  if (name === "sort" && args.some((a) => a === "--compress-program" || a.startsWith("--compress-program=") || a.startsWith("--output") || /^-[^-]*o/.test(a)))
    return "unknown";
  if (name === "uniq" && args.length)
    return "unknown";
  return observers.has(name) ? "read" : "unknown";
}
function shellEffects(command, ctx, workdir) {
  if (typeof command !== "string" || command.length > 131072)
    return ["unknown"];
  let cwd = typeof workdir === "string" ? resolve8(ctx.workspace, workdir) : ctx.workspace;
  const parts = tokens(command, cwd);
  if (!parts)
    return ["unknown"];
  const effects = [];
  let argv = [];
  function finish() {
    if (!argv.length)
      return;
    if (argv[0] === "cd") {
      const dirs = argv.slice(argv[1] === "--" ? 2 : 1);
      if (dirs.length !== 1 || canonicalDirectory(resolve8(cwd, dirs[0])) !== canonicalDirectory(ctx.workspace))
        effects.push("unknown");
      else {
        cwd = ctx.workspace;
        effects.push("read");
      }
    } else
      effects.push(classify(argv, ctx, cwd));
    argv = [];
  }
  for (let i = 0;i < parts.length; i++) {
    const part = parts[i];
    if (part.kind === "separator") {
      finish();
      continue;
    }
    if (part.kind === "word") {
      argv.push(part.value);
      continue;
    }
    const target = parts[++i];
    if (!target || target.kind !== "word")
      return ["unknown"];
    const op = part.value.replace(/^\d+/, "");
    if (op === "<" || [">&", "<&"].includes(op) && /^[012-]$/.test(target.value))
      continue;
    if ([">", ">>", ">|", "&>", "&>>", "<>"].includes(op)) {
      if (target.value !== "/dev/null" && !tempLog(target.value, cwd, ctx.workspace))
        effects.push("write");
    } else
      effects.push("unknown");
  }
  finish();
  return effects.length ? effects : ["unknown"];
}
var readTools = new Set(["read", "read_file", "view", "view_image", "grep", "glob", "ls"]);
var writeTools = new Set(["apply_patch", "write", "write_file", "edit", "edit_file", "multiedit", "notebookedit"]);
function callerEffects(host, tool, input, ctx) {
  const name = typeof tool === "string" ? tool.replace(/^(?:functions|mcp__node_repl)\./, "").toLowerCase() : "";
  if (writeTools.has(name))
    return ["write"];
  if (readTools.has(name) && input && typeof input === "object")
    return ["read"];
  const args = input && typeof input === "object" ? input : {};
  if (host === "claude" && name === "skill" && ["cap", "capsule"].includes(String(args.skill)))
    return ["read"];
  if (name === "bash" || name === "shell_command")
    return shellEffects(args.command, ctx, args.workdir ?? args.cwd);
  if (name === "exec_command")
    return shellEffects(args.cmd, ctx, args.workdir);
  if (name === "shell" && Array.isArray(args.command)) {
    const a = args.command;
    if (a.length === 3 && ["bash", "sh", "zsh"].includes(basename4(String(a[0]))) && ["-lc", "-c"].includes(a[1]))
      return shellEffects(a[2], ctx, args.workdir ?? args.cwd);
    if (a.every((v) => typeof v === "string"))
      return [classify(a, ctx, typeof args.cwd === "string" ? resolve8(ctx.workspace, args.cwd) : ctx.workspace)];
  }
  if (["exec", "js", "js_repl", "mcp__node_repl__js"].includes(name)) {
    const commands = codexShellScript(typeof input === "string" ? input : args.code ?? args.input, true);
    if (commands)
      return commands.flatMap((c) => shellEffects(c.cmd, ctx, c.workdir));
  }
  return ["unknown"];
}

// src/caller-checkpoint.ts
function failedResult(output) {
  if (!output)
    return false;
  if (Array.isArray(output))
    return output.some((v) => failedResult(v?.text));
  if (typeof output === "object") {
    const code = output.exit_code;
    return Number.isInteger(code) && code !== 0;
  }
  if (typeof output !== "string")
    return false;
  const header = output.split(/\r?\n(?:Final [Oo]utput|Output):/i, 1)[0];
  const status = /^(?:(?:Chunk ID:|Wall time:|Original token count:)[^\n]*\n)*(?:Process exited with code|Exit code:)\s+(-?\d+)\b/.exec(header.trim());
  if (status)
    return Number(status[1]) !== 0;
  const frame = output.trim().replace(/^Script completed\s+(?:Wall time:?\s+[\d.]+\s+seconds?\s+)?Output:\s*/i, "");
  try {
    const value = JSON.parse(frame);
    return !!value && typeof value === "object" && !Array.isArray(value) && failedResult(value);
  } catch {
    return false;
  }
}

class CallerTurn {
  host;
  caller;
  closedAt = 0;
  open = false;
  human = false;
  calls = new Map;
  unattributed = false;
  constructor(host, caller) {
    this.host = host;
    this.caller = caller;
  }
  next() {
    this.open = true;
    this.human = false;
    this.calls.clear();
    this.unattributed = false;
  }
  completed(end) {
    this.closedAt = end;
    this.open = false;
    this.calls.clear();
  }
  record(id) {
    if (typeof id !== "string" || !id) {
      this.unattributed = true;
      return;
    }
    const existing = this.calls.get(id);
    if (existing)
      return existing;
    const entry = { effects: new Set, done: false, failed: false };
    this.calls.set(id, entry);
    return entry;
  }
  call(id, tool, input) {
    if (!this.open)
      return;
    const record = this.record(id);
    if (!record)
      return;
    const context = { args: this.caller.args, workspace: this.caller.workspace ?? this.caller.nativeCwd };
    const effects = typeof this.host === "function" ? this.host(tool, input, context) : callerEffects(this.host, tool, input, context);
    for (const effect of effects)
      record.effects.add(effect);
  }
  result(id, failed) {
    if (!this.open)
      return;
    const record = this.record(id);
    if (record) {
      record.done = true;
      record.failed ||= failed;
    }
  }
  pendingInvocation() {
    let pending;
    if (this.open)
      for (const [id, call] of this.calls) {
        if (!call.done && (call.effects.has("caller") || call.effects.has("caller-output"))) {
          if (pending)
            return { ambiguous: true };
          pending = id;
        }
      }
    return { pendingCallId: pending, ambiguous: false };
  }
  boundary() {
    if (!this.closedAt)
      throw new Error("Self-capture needs a preceding completed business turn. 请先完成至少一轮业务对话。");
    const { pendingCallId: pending } = this.pendingInvocation();
    if (this.caller.expectedCallId && this.caller.expectedCallId !== pending)
      throw new Error("The active Capsule invocation changed. 当前调用已变化，请重新发起。");
    if (!this.open)
      return this.closedAt;
    for (const call of this.calls.values())
      if (call.effects.has("write"))
        throw new Error("This turn includes a file-changing operation. Finish this turn, then ask Capsule to capture it. 本轮有文件修改操作，请先结束本轮，再让 Capsule 保存。");
    if (!this.human || !pending)
      throw new Error("Could not identify the running Capsule command in this conversation. 无法确认当前会话正在执行这条 Capsule 命令，请待本轮完成后重试。");
    for (const [id, call] of this.calls) {
      if (!call.effects.size || call.effects.has("unknown") || id !== pending && call.effects.has("caller-output") || id !== pending && (call.effects.has("attempt") || call.effects.has("caller")) && !call.failed)
        this.unattributed = true;
    }
    if (this.unattributed)
      throw new Error("Capsule could not verify the other work in this turn was read-only. Finish the turn to keep it. 无法确认本轮其他操作均为只读，请先结束本轮，保留完整对话。");
    return this.closedAt;
  }
}
function* callerTranscriptBytes(path) {
  const source = openSync10(path, "r");
  try {
    let observed = fstatSync7(source, { bigint: true }), offset = 0;
    const bytes = Buffer.allocUnsafe(64 * 1024), digest = createHash10("sha256");
    const changed = () => new Error("Caller transcript changed during self-capture. 请在会话写入完成后重试。");
    for (let pass = 0;pass < 3; pass++) {
      while (offset < observed.size) {
        const n = readSync7(source, bytes, 0, Math.min(bytes.length, Number(observed.size) - offset), offset);
        if (!n)
          throw changed();
        offset += n;
        const chunk = bytes.subarray(0, n);
        digest.update(chunk);
        yield chunk;
      }
      const current = statSync5(path, { bigint: true });
      if (current.dev !== observed.dev || current.ino !== observed.ino || current.size < observed.size)
        throw changed();
      if (current.size === observed.size) {
        if (current.mtimeNs !== observed.mtimeNs || current.ctimeNs !== observed.ctimeNs)
          throw changed();
        return;
      }
      const check = createHash10("sha256");
      for (let position = 0;position < offset; ) {
        const n = readSync7(source, bytes, 0, Math.min(bytes.length, offset - position), position);
        if (!n)
          throw changed();
        position += n;
        check.update(bytes.subarray(0, n));
      }
      if (!check.digest().equals(digest.copy().digest()))
        throw changed();
      observed = current;
    }
    throw changed();
  } finally {
    closeSync10(source);
  }
}
function scan(host, session, caller, fd) {
  const turn = new CallerTurn(host, caller), quota = new ClaudeRateLimitBoundary;
  let size = 0, first = true, claudeParent;
  for (const row of jsonLines(callerTranscriptBytes(session))) {
    const line = JSON.stringify(row) + `
`;
    size += Buffer.byteLength(line);
    if (fd !== undefined)
      writeAll(fd, line);
    if (host === "codex") {
      const p = validateCodexRow(row, first);
      if (first && (p.id !== caller.id || p.cwd !== caller.nativeCwd))
        throw new Error("Caller session identity changed");
      first = false;
      if (row.type === "event_msg") {
        if (p.type === "task_started" || p.type === "turn_started") {
          if (turn.open)
            throw new Error("Nested Codex caller turn");
          turn.next();
        } else if (p.type === "task_complete" || p.type === "turn_complete") {
          if (turn.open && turn.human)
            turn.completed(size);
          else
            turn.open = false;
        } else if (p.type === "turn_aborted") {
          turn.open = false;
          turn.closedAt = 0;
        } else if (p.type === "user_message" && humanPreview(p.message) || p.type === "item_completed" && p.item?.type === "UserMessage") {
          if (!turn.open)
            turn.next();
          turn.human = true;
        } else if (p.type === "exec_command_begin")
          turn.call(p.call_id, "shell", p);
        else if (p.type === "exec_command_end")
          turn.result(p.call_id, failedResult(p));
        else if (p.type === "patch_apply_begin" || p.type === "patch_apply_end")
          turn.call(p.call_id ?? "native-file-change", "apply_patch", p);
        else if (p.type === "turn_diff" && p.unified_diff)
          turn.call("native-turn-diff", "apply_patch", p);
        else if (p.type === "mcp_tool_call_begin" || p.type === "mcp_tool_call_end") {
          const invocation = p.invocation;
          turn.call(p.call_id, invocation?.server + "." + invocation?.tool, invocation?.arguments);
          if (p.type === "mcp_tool_call_end")
            turn.result(p.call_id, !!p.error);
        } else if (p.type === "item_started" || p.type === "item_completed") {
          const item = p.item;
          if (item?.type === "FileChange")
            turn.call(item.id ?? "native-file-change", "apply_patch", item);
          if (item?.type === "CommandExecution") {
            const input = { command: item.command, cwd: item.cwd };
            turn.call(item.id, Array.isArray(item.command) ? "shell" : "shell_command", input);
            if (p.type === "item_completed")
              turn.result(item.id, failedResult(item));
          }
        }
      } else if (row.type === "response_item") {
        if (p.role === "user" && p.type === "message" && humanPreview(p.content)) {
          if (!turn.open)
            turn.next();
          turn.human = true;
        }
        if ((p.type === "function_call" || p.type === "custom_tool_call") && !turn.open)
          turn.next();
        if (p.type === "function_call" || p.type === "custom_tool_call") {
          const name = typeof p.namespace === "string" ? p.namespace + "." + p.name : p.name;
          let input = p.input;
          if (p.type === "function_call")
            try {
              input = JSON.parse(String(p.arguments));
            } catch {
              input = null;
            }
          turn.call(p.call_id, name, input);
        } else if (p.type === "function_call_output" || p.type === "custom_tool_call_output")
          turn.result(p.call_id, failedResult(p.output));
      }
    } else {
      validateClaudeRow(row);
      if (row.sessionId !== caller.id || row.cwd && !row.isSidechain && row.cwd !== caller.nativeCwd)
        throw new Error("Caller session identity changed");
      quota.observe(row);
      if (row.isSidechain)
        continue;
      const msg = row.message;
      if (quota.closed(row)) {
        turn.completed(size);
        claudeParent = String(row.uuid);
      } else if (row.type === "assistant" || row.type === "user") {
        if (turn.closedAt && row.parentUuid !== claudeParent)
          throw new Error("Caller does not continue the last completed Claude branch");
        claudeParent = String(row.uuid);
        if (!turn.open)
          turn.next();
        if (row.type === "user" && !row.isMeta && humanPreview(msg.content))
          turn.human = true;
        for (const part of Array.isArray(msg.content) ? msg.content : []) {
          if (part.type === "tool_use")
            turn.call(part.id, part.name, part.input);
          if (part.type === "tool_result")
            turn.result(part.tool_use_id, part.is_error === true || failedResult(part.content));
        }
      } else if ((row.type === "attachment" || claudePeripheralKind(row) && row.uuid && row.parentUuid === claudeParent) && !row.isSidechain)
        claudeParent = String(row.uuid);
    }
  }
  return turn;
}
function inspectCallerTail(host, session, caller) {
  const turn = scan(host, session, caller);
  return { closedAt: turn.closedAt, open: turn.open, ...turn.pendingInvocation() };
}
function writeCallerPrefix(host, session, directory, caller) {
  const path = join16(directory, "closed-prefix.jsonl"), fd = openSync10(path, "wx", 384);
  try {
    ftruncateSync(fd, scan(host, session, caller, fd).boundary());
  } finally {
    closeSync10(fd);
  }
  return path;
}

// src/harnesses/antigravity/index-db.ts
import { constants as constants3, copyFileSync, existsSync as existsSync4, lstatSync as lstatSync3, mkdtempSync as mkdtempSync4, realpathSync as realpathSync5, rmSync as rmSync6 } from "node:fs";
import { tmpdir as tmpdir5 } from "node:os";
import { join as join17 } from "node:path";
import { fileURLToPath } from "node:url";
var conversationIdPattern = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32})$/i;
function signature(paths) {
  return JSON.stringify(paths.map((path) => {
    try {
      if (!lstatSync3(path).isFile())
        throw new Error("Antigravity index files must be regular local files");
      return stamp(path);
    } catch (error) {
      if (error.code === "ENOENT")
        return null;
      throw error;
    }
  }));
}
function workspaceUri(input) {
  if (typeof input !== "string")
    throw new Error("Unsupported Antigravity workspace URI encoding");
  let value = input;
  if (input.startsWith("[")) {
    try {
      value = JSON.parse(input);
    } catch {
      throw new Error("Invalid Antigravity workspace URI list");
    }
    if (!Array.isArray(value) || value.length !== 1)
      throw new Error("Antigravity session needs one indexed workspace");
    value = value[0];
  }
  if (typeof value !== "string" || !value.startsWith("file://"))
    throw new Error("Antigravity index does not identify a local workspace");
  const url = new URL(value);
  if (url.host && url.host !== "localhost" || url.search || url.hash)
    throw new Error("Antigravity workspace is not a local file URI");
  return fileURLToPath(url);
}
function assertAntigravityCaptureState(summary, activePrefix) {
  if (summary.killed !== undefined && summary.killed !== 0)
    throw new Error("Antigravity reports a killed session or an unknown termination flag");
  if (summary.not_fully_idle !== undefined && summary.not_fully_idle !== 0 && !(activePrefix && summary.not_fully_idle === 1))
    throw new Error("Antigravity is not fully idle; finish the session before capturing it");
  if (summary.status !== undefined && summary.status !== "CASCADE_RUN_STATUS_IDLE" && !(activePrefix && (summary.status === "CASCADE_RUN_STATUS_BUSY" || summary.status === "CASCADE_RUN_STATUS_RUNNING")))
    throw new Error("Antigravity has an unfinished or unrecognized run status");
}
function withSnapshot(path, read) {
  const files = [path, path + "-wal"], before = signature(files);
  const stage = mkdtempSync4(join17(tmpdir5(), "capsule-agy-db-")), copy = join17(stage, "snapshot.db");
  try {
    copyFileSync(path, copy, constants3.COPYFILE_FICLONE);
    if (existsSync4(files[1]))
      copyFileSync(files[1], copy + "-wal", constants3.COPYFILE_FICLONE);
    if (signature(files) !== before)
      throw new Error("Antigravity database changed during capture, retry after flush");
    const db = new DatabaseSync(copy);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON");
      return read(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync6(stage, { recursive: true, force: true });
  }
}
var last;
function readSummary(root, id) {
  root = realpathSync5(root);
  const dbPath = join17(root, "conversation_summaries.db"), files = [dbPath, dbPath + "-wal"];
  const before = signature(files);
  if (!last || last.root !== root || before !== last.signature) {
    const rows = withSnapshot(dbPath, (db) => {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_summaries'").get())
        throw new Error("Missing Antigravity conversation index table");
      const rows = new Map;
      const columns = new Set(db.prepare("PRAGMA table_info(conversation_summaries)").all().map((r) => r.name));
      const lifecycle = ["status", "not_fully_idle", "killed", "parent_conversation_id", "nesting_depth"].filter((name) => columns.has(name));
      for (const record of db.prepare(`SELECT conversation_id, step_count,
        CASE WHEN typeof(workspace_uris)='text' AND length(workspace_uris)<=65536 THEN workspace_uris END AS uris
        ${lifecycle.map((name) => ", " + name).join("")}
        FROM conversation_summaries`).iterate()) {
        const id = record.conversation_id;
        if (typeof id !== "string" || !conversationIdPattern.test(id))
          continue;
        try {
          if (!Number.isSafeInteger(record.step_count) || Number(record.step_count) < 0)
            throw new Error("Invalid Antigravity index step count");
          rows.set(id, {
            workspace: workspaceUri(record.uris),
            count: Number(record.step_count),
            status: record.status,
            not_fully_idle: record.not_fully_idle,
            killed: record.killed,
            parent_conversation_id: record.parent_conversation_id,
            nesting_depth: record.nesting_depth
          });
        } catch (error) {
          rows.set(id, error);
        }
      }
      return rows;
    });
    if (signature(files) !== before)
      throw new Error("Antigravity index changed during capture, retry after flush");
    last = { root, signature: before, rows };
  }
  const row = last.rows.get(id);
  if (row instanceof Error)
    throw row;
  if (!row)
    throw new Error("Antigravity transcript has no corresponding workspace index row");
  return row;
}
function recheckAntigravitySummary(root, id, previous, prefixCount) {
  const current = readSummary(root, id);
  assertAntigravityCaptureState(current, prefixCount !== undefined);
  if (current.workspace !== previous.workspace || (prefixCount === undefined ? current.count !== previous.count : current.count < prefixCount))
    throw new Error("Antigravity index changed during capture, retry after flush");
}
function verifyAntigravityCaller(root, id, trajectory) {
  const summary = readSummary(root, id);
  const nested = () => new Error("Capture the root Antigravity conversation after its subagent finishes");
  if (summary.nesting_depth !== undefined && summary.nesting_depth !== 0 || summary.parent_conversation_id != null && summary.parent_conversation_id !== "")
    throw nested();
  if (!trajectory || trajectory === id)
    return summary;
  if (!conversationIdPattern.test(trajectory) || summary.nesting_depth !== 0 || summary.parent_conversation_id === undefined)
    throw nested();
  const dir = join17(realpathSync5(root), "conversations");
  if (!lstatSync3(dir).isDirectory())
    throw nested();
  const matched = withSnapshot(join17(dir, id + ".db"), (db) => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trajectory_meta'").get())
      return false;
    const rows = db.prepare("SELECT trajectory_id,cascade_id,trajectory_type FROM trajectory_meta LIMIT 2").all();
    return rows.length === 1 && rows[0].cascade_id === id && rows[0].trajectory_id === trajectory && rows[0].trajectory_type === 4;
  });
  if (!matched)
    throw nested();
  return summary;
}

// src/harnesses/antigravity/caller-effects.ts
var readTools2 = new Set(["read_file", "view_file", "grep_search", "find_by_name", "list_dir"]);
var writeTools2 = new Set(["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content"]);
var sdkFields = new Set(["CommandLine", "Cwd", "WaitMsBeforeAsync", "RunPersistent", "RequestedTerminalID"]);
var cliFields = new Set(["CommandLine", "toolSummary", "WaitMsBeforeAsync", "IsDaemon", "NotificationTimeoutSeconds"]);
function antigravityCallerEffects(tool, input, ctx) {
  if (typeof tool !== "string" || !input || typeof input !== "object" || Array.isArray(input))
    return ["unknown"];
  if (writeTools2.has(tool))
    return ["write"];
  if (readTools2.has(tool))
    return ["read"];
  if (tool !== "run_command")
    return ["unknown"];
  const args = input;
  if (typeof args.Cwd === "string") {
    if (!Object.keys(args).every((key) => sdkFields.has(key)) || canonicalDirectory(args.Cwd) !== canonicalDirectory(ctx.workspace) || args.RequestedTerminalID !== undefined || args.RunPersistent !== undefined && args.RunPersistent !== false)
      return ["unknown"];
  } else if (!Object.keys(args).every((key) => cliFields.has(key)) || typeof args.toolSummary !== "string" || args.IsDaemon !== undefined && args.IsDaemon !== false)
    return ["unknown"];
  return shellEffects(args.CommandLine, ctx, ctx.workspace);
}

// src/harnesses/antigravity/source.ts
import { closeSync as closeSync12, existsSync as existsSync5, lstatSync as lstatSync5, openSync as openSync12, opendirSync, readFileSync as readFileSync2, realpathSync as realpathSync7, statSync as statSync6, writeFileSync as writeFileSync7 } from "node:fs";
import { basename as basename5, dirname as dirname8, join as join20, relative as relative3, resolve as resolve9 } from "node:path";

// src/harnesses/antigravity/steps.ts
import { mkdtempSync as mkdtempSync5, rmSync as rmSync7 } from "node:fs";
import { tmpdir as tmpdir6 } from "node:os";
import { join as join18 } from "node:path";
function* orderedAntigravitySteps(rows) {
  let next = 0, pending = 0, dir, db;
  try {
    for (const row of rows) {
      if (!row || !Number.isSafeInteger(row.step_index) || Number(row.step_index) < next)
        throw new Error("Invalid Antigravity step index (duplicate, missing or out of range)");
      const idx = Number(row.step_index);
      if (idx > next) {
        if (!db) {
          dir = mkdtempSync5(join18(tmpdir6(), "capsule-agy-order-"));
          db = new DatabaseSync(join18(dir, "steps.db"));
          db.exec("PRAGMA journal_mode=OFF; PRAGMA cache_size=-1024; CREATE TABLE pending(idx INTEGER PRIMARY KEY,body TEXT NOT NULL)");
        }
        if (!db.prepare("INSERT OR IGNORE INTO pending VALUES(?,?)").run(idx, JSON.stringify(row)).changes)
          throw new Error("Antigravity transcript contains a duplicate step");
        pending++;
        continue;
      }
      yield row;
      next++;
      while (db && pending) {
        const item = db.prepare("SELECT body FROM pending WHERE idx=?").get(next);
        if (!item)
          break;
        db.prepare("DELETE FROM pending WHERE idx=?").run(next);
        pending--;
        yield JSON.parse(String(item.body));
        next++;
      }
    }
    if (pending)
      throw new Error("Antigravity transcript has a gap between indexed steps");
  } finally {
    try {
      db?.close();
    } finally {
      if (dir)
        rmSync7(dir, { recursive: true, force: true });
    }
  }
}
function resultMatches(type, tool) {
  return type === "GENERIC" || type === "VIEW_FILE" && tool === "view_file" || type === "CODE_ACTION" && tool === "write_to_file" || type === "RUN_COMMAND" && tool === "run_command";
}
var isResultType = (type) => type === "GENERIC" || type === "VIEW_FILE" || type === "CODE_ACTION" || type === "RUN_COMMAND";
function antigravityHumanBody(text) {
  const requestTag = "<USER_REQUEST>", endRequest = "</USER_REQUEST>";
  const envelope = text.trim();
  if (!envelope.startsWith(requestTag))
    return text;
  const end = envelope.lastIndexOf(endRequest);
  if (end < requestTag.length)
    return text;
  let metadata = envelope.slice(end + endRequest.length).trimStart();
  for (const tag of ["ADDITIONAL_METADATA", "USER_SETTINGS_CHANGE"]) {
    if (tag === "USER_SETTINGS_CHANGE" && !metadata)
      break;
    if (!metadata.startsWith("<" + tag + ">"))
      return text;
    const closing = "</" + tag + ">", position = metadata.indexOf(closing);
    if (position < 0)
      return text;
    metadata = metadata.slice(position + closing.length).trimStart();
  }
  return metadata ? text : envelope.slice(requestTag.length, end).trim();
}
function peripheralSystemStep(row) {
  return row.source === "SYSTEM" && row.status === "DONE" && peripheralMetadata(row.type, row);
}

// src/harnesses/antigravity/artifacts.ts
import { createHash as createHash11 } from "node:crypto";
import { closeSync as closeSync11, constants as constants4, fstatSync as fstatSync8, lstatSync as lstatSync4, mkdirSync as mkdirSync6, openSync as openSync11, readdirSync as readdirSync3, readSync as readSync8, realpathSync as realpathSync6 } from "node:fs";
import { dirname as dirname7, join as join19 } from "node:path";
var same = (a, b) => a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
function matchesInlineShellOutput(path, output) {
  const header = /^Created At: [0-9T:.+Z-]{20,40}\nCompleted At: [0-9T:.+Z-]{20,40}\n/.exec(output)?.[0];
  if (!header || !output.startsWith(header, header.length))
    return false;
  const expected = output.slice(header.length);
  const fd = openSync11(path, constants4.O_RDONLY | constants4.O_NOFOLLOW | constants4.O_NONBLOCK);
  try {
    const before = fstatSync8(fd, { bigint: true });
    if (!before.isFile() || before.size !== BigInt(Buffer.byteLength(expected)))
      return false;
    const block = Buffer.allocUnsafe(65536), hash = createHash11("sha256");
    for (let n;(n = readSync8(fd, block, 0, block.length, null)) > 0; )
      hash.update(block.subarray(0, n));
    return same(before, fstatSync8(fd, { bigint: true })) && hash.digest("hex") === createHash11("sha256").update(expected).digest("hex");
  } finally {
    closeSync11(fd);
  }
}
function conversationArtifacts(conversation, staging, closedStepCount) {
  const root = realpathSync6(conversation), outputs = new Map;
  let files = 0;
  const visited = new Map;
  function copy(rel) {
    const step = /^\.system_generated\/steps\/(\d+)(?:\/|$)/.exec(rel);
    if (step && closedStepCount !== undefined && Number(step[1]) >= closedStepCount)
      return;
    const source = join19(root, rel);
    const stat = lstatSync4(source, { bigint: true });
    if (realpathSync6(source) !== source || !stat.isDirectory() && !stat.isFile())
      throw new Error("Antigravity artifact tree contains a symlink or special file");
    visited.set(source, stat);
    if (stat.isDirectory()) {
      for (const name of readdirSync3(source)) {
        if (name === "." || name === ".." || name.includes("\\"))
          throw new Error("Invalid Antigravity artifact filename");
        copy(join19(rel, name));
      }
      return;
    }
    if (closedStepCount !== undefined && !step)
      throw new Error("Finish this turn before capture: a conversation artifact has no verified step owner");
    files++;
    const output = /^\.system_generated\/steps\/(\d+)\/output\.txt$/.exec(rel);
    if (output)
      outputs.set(Number(output[1]), rel);
    if (!staging)
      return;
    const target = join19(staging, rel);
    mkdirSync6(dirname7(target), { recursive: true, mode: 448 });
    const input = openSync11(source, constants4.O_RDONLY | constants4.O_NOFOLLOW | constants4.O_NONBLOCK);
    try {
      if (!same(stat, fstatSync8(input, { bigint: true })))
        throw new Error("Antigravity artifact changed during capture");
      const fd = openSync11(target, "wx", 384);
      try {
        const block = Buffer.allocUnsafe(65536);
        let n;
        while ((n = readSync8(input, block, 0, block.length, null)) > 0)
          writeAll(fd, block.subarray(0, n));
      } finally {
        closeSync11(fd);
      }
      if (!same(stat, fstatSync8(input, { bigint: true })))
        throw new Error("Antigravity artifact changed during capture");
    } finally {
      closeSync11(input);
    }
  }
  visited.set(root, lstatSync4(root, { bigint: true }));
  for (const name of readdirSync3(root))
    if (name !== ".system_generated")
      copy(name);
  for (const rel of [".system_generated/steps", ".system_generated/logs/media"]) {
    const path = join19(root, rel);
    if (lstatSync4(path, { throwIfNoEntry: false }))
      copy(rel);
  }
  const verify = () => {
    for (const [path, stat] of visited)
      if (!same(stat, lstatSync4(path, { bigint: true })) || realpathSync6(path) !== path)
        throw new Error("Antigravity artifact changed during capture");
    for (const rel of [".system_generated/steps", ".system_generated/logs/media"]) {
      const path = join19(root, rel);
      if (!visited.has(path) && lstatSync4(path, { throwIfNoEntry: false }))
        throw new Error("Antigravity artifact collection changed during capture");
    }
  };
  return { files, outputs, verify };
}

// src/harnesses/antigravity/source.ts
var mirror = [".system_generated", "logs", "transcript_full.jsonl"];
var antigravityMirrorVersion = "desktop-transcript-full/1";
function nativePath(session) {
  const path = resolve9(session), conversation = dirname8(dirname8(dirname8(path)));
  const id = basename5(conversation), brain = dirname8(conversation), root = dirname8(brain);
  if (basename5(brain) !== "brain" || !conversationIdPattern.test(id) || relative3(conversation, path) !== join20(...mirror))
    throw new Error("Choose brain/<conversation UUID>/.system_generated/logs/transcript_full.jsonl");
  if (realpathSync7(path) !== join20(realpathSync7(root), "brain", id, ...mirror) || !lstatSync5(path).isFile())
    throw new Error("Antigravity transcript must be a regular file inside the native conversation directory");
  return { path, conversation, id, root };
}
function antigravitySessionId(session) {
  return nativePath(session).id;
}
function* antigravitySessionFiles(home, _includeSkipped) {
  const brain = join20(home, "brain");
  if (!existsSync5(brain) || !lstatSync5(brain).isDirectory())
    return;
  const dir = opendirSync(brain);
  try {
    for (let entry = dir.readSync();entry; entry = dir.readSync()) {
      if (!entry.isDirectory() || !conversationIdPattern.test(entry.name))
        continue;
      const path = join20(brain, entry.name, ...mirror);
      if (existsSync5(path))
        yield path;
      else if (_includeSkipped) {
        const compact = join20(dirname8(path), "transcript.jsonl");
        if (existsSync5(compact) && realpathSync7(compact) === join20(realpathSync7(home), "brain", entry.name, ...mirror.slice(0, -1), "transcript.jsonl"))
          yield compact;
      }
    }
  } finally {
    dir.closeSync();
  }
}
function object2(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function stringField(row, key) {
  const text = row[key];
  if (typeof text !== "string")
    throw new Error("Antigravity step needs a text " + key + " field");
  return text;
}
function scan2(path, count, artifacts, sidecarRoot, emit, copyTo, peripheral) {
  const state = { count: 0, lastIndex: -1, completedAtMs: 0, human: false, final: false, pending: [] };
  function* bytes() {
    for (const b of fileBuffers(path)) {
      if (copyTo !== undefined)
        writeAll(copyTo, b);
      yield b;
    }
  }
  for (const row of orderedAntigravitySteps(jsonLines(bytes()))) {
    if (!object2(row) || !Number.isSafeInteger(row.step_index) || Number(row.step_index) < 0 || state.count && Number(row.step_index) !== state.lastIndex + 1 || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at)))
      throw new Error("Antigravity transcript contains a malformed, duplicate or missing step");
    state.count++;
    state.lastIndex = Number(row.step_index);
    if (row.status !== "DONE" && row.status !== "ERROR")
      throw new Error("Antigravity step has not reached a terminal state");
    if (row.truncated_fields !== undefined && (!Array.isArray(row.truncated_fields) || row.truncated_fields.length) || row.media !== undefined && (!Array.isArray(row.media) || row.media.length) || row.has_subtrajectory === true)
      throw new Error("Antigravity step references truncated data, media or a child trajectory");
    const timestamp = Date.parse(row.created_at);
    if (row.source === "SYSTEM") {
      if (row.type === "CHECKPOINT")
        throw new Error("Antigravity checkpoint needs a native compaction boundary");
      if (row.type !== "SYSTEM_MESSAGE" && row.type !== "ERROR_MESSAGE") {
        if (!peripheralSystemStep(row))
          throw new Error("Unrecognized Antigravity system step");
        peripheral?.record(String(row.type));
      }
      continue;
    }
    if (row.type === "USER_INPUT" && row.source === "USER_EXPLICIT") {
      if (state.pending.length)
        throw new Error("Unpaired Antigravity tool call before a user turn");
      const text = antigravityHumanBody(stringField(row, "content"));
      const spoken = humanPreview(text);
      if (spoken) {
        const title = sessionTitle(spoken);
        state.firstMessage ??= title;
        state.lastMessage = title;
        state.final = false;
        state.human = true;
        for (const message of desktopMessages([{ role: "user", content: [{ type: "text", text }], timestamp }]))
          emit?.(message);
      }
      continue;
    }
    if (row.type === "PLANNER_RESPONSE" && row.source === "MODEL") {
      if (state.pending.length)
        throw new Error("Antigravity tool call has no result before the next model response");
      if (!state.human)
        throw new Error("Antigravity model response precedes the human request");
      if (row.model !== undefined)
        state.model = stringField(row, "model");
      const content = [];
      const body = row.content === undefined ? "" : stringField(row, "content");
      if (body.trim())
        content.push({ type: "text", text: body });
      const calls = row.tool_calls ?? [];
      if (!Array.isArray(calls))
        throw new Error("Unrecognized Antigravity tool call list");
      for (const [ordinal, call] of calls.entries()) {
        if (!object2(call) || typeof call.name !== "string" || !call.name || !object2(call.args))
          throw new Error("Unrecognized Antigravity tool call shape");
        const id = "agy-step-" + state.lastIndex + (calls.length === 1 ? "" : "-" + ordinal);
        state.pending.push({ id, name: call.name });
        content.push({ type: "toolCall", id, name: call.name, arguments: call.args });
      }
      if (content.length)
        for (const message of desktopMessages([{ role: "assistant", content, timestamp, stopReason: calls.length ? "toolUse" : "stop" }]))
          emit?.(message);
      state.final = !calls.length && !!body.trim() && row.status === "DONE";
      if (state.final)
        state.completedAtMs = timestamp;
      continue;
    }
    if (isResultType(row.type) && row.source === "MODEL") {
      const candidates = state.pending.filter((call) => resultMatches(row.type, call.name));
      if (!candidates.length)
        throw new Error("Unpaired Antigravity tool result");
      if (candidates.length > 1)
        throw new Error("Parallel Antigravity tool results need unique native call identities");
      const call = candidates[0];
      let output = typeof row.content === "string" ? row.content : row.status === "ERROR" ? stringField(row, "error") : stringField(row, "content");
      const external = artifacts.outputs.get(state.lastIndex);
      if (external) {
        const full = join20(sidecarRoot, external);
        if (!output.includes(external)) {
          if (call.name !== "run_command" || row.type !== "GENERIC" || !matchesInlineShellOutput(full, output))
            throw new Error("Antigravity result does not identify its external output file");
        } else if (emit) {
          if (statSync6(full).size > MAX_SESSION_RECORD_BYTES / 2)
            throw new Error("Antigravity output exceeds the projected message record bound");
          output = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync2(full));
          if (Buffer.byteLength(JSON.stringify(output)) > MAX_SESSION_RECORD_BYTES - 1024)
            throw new Error("Antigravity output exceeds the projected message record bound");
        }
      } else if (output.includes(".system_generated/steps/") && output.includes("/output.txt")) {
        throw new Error("Antigravity result points to a missing or mismatched external output");
      }
      emit?.({
        role: "toolResult",
        toolName: call.name,
        toolCallId: call.id,
        timestamp,
        isError: row.status === "ERROR",
        content: [{ type: "text", text: output }]
      });
      state.pending = state.pending.filter((other) => other !== call);
      state.final = false;
      continue;
    }
    throw new Error("Unrecognized Antigravity transcript step");
  }
  if (state.count !== count)
    throw new Error("Antigravity full transcript and indexed step count disagree");
  if (!state.final || state.pending.length || !state.human)
    throw new Error("Antigravity conversation has no complete terminal model reply");
  return state;
}
async function discoverAntigravity(session, workspace, roots, includeSkipped) {
  const compact = basename5(session) === "transcript.jsonl";
  const { id, root, conversation } = compact ? (() => {
    const conversation = dirname8(dirname8(dirname8(session))), brain = dirname8(conversation);
    if (basename5(brain) !== "brain" || !conversationIdPattern.test(basename5(conversation)) || realpathSync7(session) !== join20(realpathSync7(dirname8(brain)), "brain", basename5(conversation), ...mirror.slice(0, -1), "transcript.jsonl"))
      throw new Error("Invalid compact Antigravity transcript path");
    return { id: basename5(conversation), root: dirname8(brain), conversation };
  })() : nativePath(session);
  const indexed = readSummary(root, id), project = canonicalDirectory(indexed.workspace);
  if (!project || !statSync6(project).isDirectory() || workspace && !roots.has(project))
    return;
  const before = stamp(session);
  const candidate = {
    harness: "antigravity",
    id,
    session,
    workspace: project,
    nativeCwd: indexed.workspace,
    updatedAtMs: Number(BigInt(before.mtimeNs) / 1000000n),
    completedAtMs: 0,
    version: antigravityMirrorVersion,
    association: workspace && workspace !== project ? "worktree" : "cwd"
  };
  try {
    if (compact)
      throw new Error("Only the compact Antigravity transcript exists; a full transcript is required");
    assertAntigravityCaptureState(indexed, false);
    const artifacts = conversationArtifacts(conversation);
    const state = scan2(session, indexed.count, artifacts, conversation);
    artifacts.verify();
    assertStamp(session, before);
    recheckAntigravitySummary(root, id, indexed);
    return { ...candidate, firstMessage: state.firstMessage, lastMessage: state.lastMessage, completedAtMs: state.completedAtMs };
  } catch (error) {
    if (includeSkipped)
      return { ...candidate, skipped: error.message };
  }
}
function captureAntigravity(session, directory, leafId, checkpoint) {
  if (leafId)
    throw new Error("Antigravity text mirror does not declare an alternate leaf");
  const { id, root, conversation } = nativePath(session), indexed = readSummary(root, id);
  assertAntigravityCaptureState(indexed, !!checkpoint);
  const input = checkpoint?.path ?? session;
  if (checkpoint && (!Number.isSafeInteger(checkpoint.count) || checkpoint.count < 1 || checkpoint.count > indexed.count || !lstatSync5(input).isFile() || dirname8(realpathSync7(input)) !== realpathSync7(directory)))
    throw new Error("Antigravity caller checkpoint must be a verified private prefix of its indexed source");
  const sourceStamp = stamp(input);
  const staged = join20(directory, "artifacts");
  const artifacts = conversationArtifacts(conversation, staged, checkpoint?.count);
  const spool = {
    version: 1,
    harness: "antigravity",
    harnessVersion: antigravityMirrorVersion,
    directory,
    sourceStamp,
    ...artifacts.files ? { artifactsPath: staged } : {},
    nativePath: join20(directory, "native.jsonl"),
    messagesPath: join20(directory, "messages.jsonl"),
    headerPath: join20(directory, "header.json"),
    modelPath: join20(directory, "model.json"),
    notes: ["Captured the complete Desktop transcript mirror. The host retains its binary trajectory and provider-specific reasoning state."],
    memory: { payload: "bounded-records", recordLimitBytes: MAX_SESSION_RECORD_BYTES, index: "bounded-linear", metadata: "surface positions, validator coordinates and v1 object identifiers" }
  };
  const sink = openMessageOutput(spool), fd = openSync12(spool.nativePath, "wx", 384);
  try {
    const peripheral = new PeripheralEventLog;
    const state = scan2(input, checkpoint?.count ?? indexed.count, artifacts, staged, (row) => sink.emit(row), fd, peripheral);
    if (peripheral.present) {
      spool.nativeExtensions = ["ignorable-event"];
      spool.notes.push(...peripheral.notes());
    }
    artifacts.verify();
    assertStamp(input, sourceStamp);
    recheckAntigravitySummary(root, id, indexed, checkpoint?.count);
    writeFileSync7(spool.headerPath, JSON.stringify({ systemPrompt: "", capsuleAntigravity: { id, workspace: indexed.workspace } }), { mode: 384, flag: "wx" });
    writeFileSync7(spool.modelPath, JSON.stringify(state.model ? { modelId: state.model } : {}), { mode: 384, flag: "wx" });
  } finally {
    closeSync12(fd);
    sink.close();
  }
  return spool;
}

// src/harnesses/antigravity/caller.ts
function identity(file) {
  const id = antigravitySessionId(file);
  return { id, cwd: verifyAntigravityCaller(resolve10(dirname9(file), "../../../.."), id, process.env.ANTIGRAVITY_TRAJECTORY_ID?.trim()).workspace };
}
function scan3(session, caller, fd) {
  const header = identity(session);
  if (header.id !== caller.id || header.cwd !== caller.nativeCwd)
    throw new Error("Antigravity caller identity changed");
  function* bytes() {
    for (const chunk of callerTranscriptBytes(session)) {
      if (fd !== undefined)
        writeAll(fd, chunk);
      yield chunk;
    }
  }
  const turn = new CallerTurn(antigravityCallerEffects, caller);
  const pending = new Map;
  for (const row of orderedAntigravitySteps(jsonLines(bytes()))) {
    if (row.has_subtrajectory || row.truncated_fields !== undefined && (!Array.isArray(row.truncated_fields) || row.truncated_fields.length) || !["DONE", "ERROR"].includes(String(row.status)))
      throw new Error("Antigravity has an incomplete or nested step. Finish the conversation before capturing it.");
    if (row.source === "USER_EXPLICIT" && row.type === "USER_INPUT") {
      if (turn.open || pending.size)
        throw new Error("Antigravity has an unfinished preceding turn");
      turn.next();
      turn.human = typeof row.content === "string" && !!humanPreview(antigravityHumanBody(row.content));
    } else if (row.source === "MODEL" && row.type === "PLANNER_RESPONSE") {
      if (!turn.open || pending.size)
        throw new Error("Antigravity planner record has no available user turn");
      const calls = row.tool_calls ?? [];
      if (!Array.isArray(calls))
        throw new Error("Invalid Antigravity planner tool list");
      for (const [ordinal, item] of calls.entries()) {
        const call = item;
        if (typeof call?.name !== "string" || !call.args || typeof call.args !== "object" || Array.isArray(call.args))
          throw new Error("Invalid Antigravity caller tool");
        const id = row.step_index + "-" + ordinal;
        pending.set(id, call.name);
        turn.call(id, call.name, call.args);
      }
      if (!calls.length && row.status === "DONE" && typeof row.content === "string" && row.content.trim())
        turn.completed(row.step_index + 1);
    } else if (row.source === "MODEL" && isResultType(row.type)) {
      const matches = [...pending].filter(([, tool]) => resultMatches(row.type, tool));
      if (matches.length !== 1)
        throw new Error("Cannot identify the Antigravity tool result unambiguously");
      const id = matches[0][0];
      turn.result(id, row.status === "ERROR");
      pending.delete(id);
    } else if (row.source !== "SYSTEM" || row.type !== "SYSTEM_MESSAGE" && !peripheralSystemStep(row)) {
      throw new Error("Antigravity caller history has an unsupported boundary. Finish this turn before capture.");
    }
  }
  return turn;
}
var antigravityCaller = {
  nativeId(env) {
    const id = env.ANTIGRAVITY_CONVERSATION_ID?.trim();
    const trajectory = env.ANTIGRAVITY_TRAJECTORY_ID?.trim();
    if (trajectory && !id)
      throw new Error("Antigravity did not supply the conversation ID for this trajectory");
    return id;
  },
  validId: (id) => conversationIdPattern.test(id),
  fileId: antigravitySessionId,
  header: (_row, file) => identity(file),
  inspect(session, caller) {
    const turn = scan3(session, caller);
    return { open: turn.open, ...turn.pendingInvocation() };
  },
  checkpoint(session, directory, caller) {
    const sourceStamp = stamp(session);
    const path = join21(directory, "caller-prefix.jsonl");
    const fd = openSync13(path, "wx+", 384);
    try {
      const turn = scan3(session, caller, fd);
      if (!turn.open || turn.pendingInvocation().ambiguous)
        throw new Error("Self-capture requires one running Capsule command in the current Antigravity turn");
      const count = turn.boundary();
      let lines = 0, offset = 0;
      for (const chunk of fileBuffers(path)) {
        for (let i = 0;i < chunk.length; i++)
          if (chunk[i] === 10 && ++lines === count) {
            ftruncateSync2(fd, offset + i + 1);
            assertStamp(session, sourceStamp);
            return { path, count, sourceStamp };
          }
        offset += chunk.length;
      }
      throw new Error("Antigravity caller checkpoint is incomplete");
    } finally {
      closeSync13(fd);
    }
  }
};

// src/harnesses/antigravity/dialect.ts
var antigravityPathFields = {
  read_file: "Path",
  write_file: "Path",
  edit_file: "Path",
  view_file: "AbsolutePath",
  write_to_file: "TargetFile",
  replace_file_content: "TargetFile",
  multi_replace_file_content: "TargetFile",
  list_dir: "DirectoryPath",
  find_by_name: "SearchDirectory",
  grep_search: "SearchPath",
  run_command: "Cwd"
};
var antigravityTools = Object.keys(antigravityPathFields);
var historical = (reason) => ({ reason });
function text(value) {
  return typeof value === "string" && !!value.trim();
}
function normalizeAntigravityTool(name, args) {
  const only = (...names) => Object.keys(args).every((key) => names.includes(key));
  const semantic = (name, args, audit) => ({ name, args, audit });
  switch (name) {
    case "read_file":
      if (only("Path") && text(args.Path))
        return semantic("read", { file_path: args.Path }, "Projected a CLI file read. The captured result retains the original view and clipping.");
      return historical("The source CLI line window or byte offset requires a target-native read.");
    case "write_file":
      if (only("Path", "Content", "Overwrite", "Append") && text(args.Path) && typeof args.Content === "string" && args.Overwrite === true && (args.Append === undefined || args.Append === false))
        return semantic("write", { file_path: args.Path, content: args.Content }, "Projected the CLI overwrite request. Stored workspace bytes and the original receipt describe the result.");
      return historical("Create-only, append and artifact writes retain their CLI preconditions.");
    case "edit_file":
      if (only("Path", "Target", "Replacement") && text(args.Path) && typeof args.Target === "string" && args.Target.length > 0 && typeof args.Replacement === "string" && args.Target !== args.Replacement)
        return semantic("edit", { file_path: args.Path, old_string: args.Target, new_string: args.Replacement, replace_all: true }, "Projected the CLI exact-string replacement of every occurrence.");
      return historical("The CLI edit has artifact metadata or lacks a representable exact replacement.");
    case "view_file":
      if (only("AbsolutePath", "IsSkillFile") && text(args.AbsolutePath) && (args.IsSkillFile === undefined || args.IsSkillFile === false))
        return semantic("read", { file_path: args.AbsolutePath }, "Projected a full file read. Source formatting and clipping remain in the captured result.");
      return historical("Antigravity line windows and Skill resource reads retain their original result; use a fresh native read for target offsets.");
    case "write_to_file":
      if (only("TargetFile", "Overwrite", "CodeContent", "Description", "IsArtifact") && text(args.TargetFile) && typeof args.CodeContent === "string" && args.Overwrite === true && (args.IsArtifact === undefined || args.IsArtifact === false))
        return semantic("write", { file_path: args.TargetFile, content: args.CodeContent }, "Projected a complete overwrite. The native record retains the source description.");
      return historical("Create-only, artifact or extended writes retain their source preconditions.");
    case "run_command":
      if (only("CommandLine", "toolSummary", "WaitMsBeforeAsync", "IsDaemon") && text(args.CommandLine) && text(args.toolSummary) && typeof args.WaitMsBeforeAsync === "number" && Number.isInteger(args.WaitMsBeforeAsync) && args.WaitMsBeforeAsync >= 500 && args.WaitMsBeforeAsync <= 1e4 && (args.IsDaemon === undefined || args.IsDaemon === false))
        return semantic("bash", { command: args.CommandLine, description: args.toolSummary }, "Projected the CLI shell command without an explicit cwd. Its original result and wait interval remain archived.");
      if (only("CommandLine", "Cwd", "WaitMsBeforeAsync", "RunPersistent", "RequestedTerminalID") && text(args.CommandLine) && text(args.Cwd) && (args.RunPersistent === undefined || args.RunPersistent === false) && args.RequestedTerminalID === undefined && (args.WaitMsBeforeAsync === undefined || typeof args.WaitMsBeforeAsync === "number" && Number.isSafeInteger(args.WaitMsBeforeAsync) && args.WaitMsBeforeAsync >= 0))
        return semantic("bash", { command: args.CommandLine, workdir: args.Cwd, description: "Imported Antigravity command" }, "Projected the recorded shell command and working directory. The original wait interval and any process handles belong to the source host.");
      return historical("Terminal IDs and persistent processes stay with the originating Antigravity instance.");
    case "grep_search":
      if (only("SearchPath", "Query", "IsRegex", "CaseInsensitive") && text(args.SearchPath) && text(args.Query) && typeof args.IsRegex === "boolean" && typeof args.CaseInsensitive === "boolean") {
        const pattern = args.IsRegex ? args.Query : args.Query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return semantic("grep", { path: args.SearchPath, pattern: args.CaseInsensitive ? "(?i:" + pattern + ")" : pattern }, "Retained the source search pattern and case mode. Result ordering and clipping remain source facts.");
      }
      return historical("Source search defaults, filters or result mode need a fresh target search.");
    case "find_by_name":
      if (only("SearchDirectory", "Pattern") && text(args.SearchDirectory) && text(args.Pattern))
        return semantic("glob", { path: args.SearchDirectory, pattern: args.Pattern }, "Projected basic glob search. Source ordering, type and clipping remain in the result.");
      return historical("Scoped Antigravity discovery uses source-specific depth, path or type filters.");
    case "list_dir":
      return only("DirectoryPath") && text(args.DirectoryPath) ? semantic("listing", { path: args.DirectoryPath }, "Projected directory enumeration as a native shell listing. Source ordering and metadata remain in the result.") : historical("Extended directory queries retain their original result.");
    case "replace_file_content":
    case "multi_replace_file_content":
      return historical("Line-bounded replacements, multi-edit chunks and lint/artifact side effects retain their source constraints.");
    default:
      return historical("This Antigravity tool has no verified receiver equivalent. Its completed call remains archived.");
  }
}

// src/tool-dialects-catalog.ts
var DSH_BUILTIN_SIGNATURES = [
  { name: "plugin_manager", source: "packages/boot/plugin-manager/src/tools.ts", fields: { action: "string", target: "string", enabled: "boolean", runtimeVersion: "string", acceptRisk: "boolean", approvedBuilds: "array", registry: "string", offset: "number", limit: "number" }, shapes: { action: { type: "string" }, target: { type: "string" }, enabled: { type: "boolean" }, runtimeVersion: { type: "string" }, acceptRisk: { type: "boolean" }, approvedBuilds: { items: { type: "string" }, type: "array" }, registry: { type: "string" }, offset: { type: "number" }, limit: { type: "number" } }, required: ["action"] },
  { name: "plugin_market", source: "packages/boot/plugin-market/src/tools.ts", fields: { action: "string", target: "string", name: "string", query: "string", offset: "number", limit: "number" }, shapes: { action: { type: "string" }, target: { type: "string" }, name: { type: "string" }, query: { type: "string" }, offset: { type: "number" }, limit: { type: "number" } }, required: ["action"] },
  { name: "list_mcp_resource_templates", source: "packages/mcp/mcp-resources/src/tools.ts", fields: { server: "string", cursor: "string" }, shapes: { server: { type: "string" }, cursor: { type: "string" } }, required: ["server"] },
  { name: "list_mcp_resources", source: "packages/mcp/mcp-resources/src/tools.ts", fields: { server: "string", cursor: "string" }, shapes: { server: { type: "string" }, cursor: { type: "string" } }, required: ["server"] },
  { name: "read_mcp_resource", source: "packages/mcp/mcp-resources/src/tools.ts", fields: { server: "string", uri: "string" }, shapes: { server: { type: "string" }, uri: { type: "string" } }, required: ["server", "uri"] },
  { name: "stagehand_act", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { pageId: "string", instruction: "string" }, shapes: { pageId: { type: "string" }, instruction: { type: "string" } }, required: ["instruction"] },
  { name: "stagehand_extract", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { pageId: "string", instruction: "string", schema: "object" }, shapes: { pageId: { type: "string" }, instruction: { type: "string" }, schema: { additionalProperties: { $ref: "#/$defs/__schema0" }, type: "object" } }, required: ["instruction"] },
  { name: "stagehand_navigate", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { pageId: "string", url: "string" }, shapes: { pageId: { type: "string" }, url: { type: "string" } }, required: ["url"] },
  { name: "stagehand_observe", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { pageId: "string", instruction: "string" }, shapes: { pageId: { type: "string" }, instruction: { type: "string" } }, required: ["instruction"] },
  { name: "stagehand_screenshot", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { pageId: "string", fullPage: "boolean" }, shapes: { pageId: { type: "string" }, fullPage: { type: "boolean" } }, required: ["fullPage"] },
  { name: "stagehand_tabs", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { action: "string" }, shapes: { action: { type: "string" } }, required: ["action"] },
  { name: "stagehand_tabs", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { action: "string", url: "string" }, shapes: { action: { type: "string" }, url: { type: "string" } }, required: ["action"] },
  { name: "stagehand_tabs", source: "packages/experimental/browser-use-stagehand-native/src/index.ts", fields: { action: "string", pageId: "string" }, shapes: { action: { type: "string" }, pageId: { type: "string" } }, required: ["action", "pageId"] },
  { name: "propose_action", source: "packages/experimental/action-cards/src/index.ts", fields: { action: "string", title: "string", brief: "string", details: "object" }, shapes: { action: { type: "string" }, title: { type: "string" }, brief: { type: "string" }, details: { additionalProperties: true, type: "object" } }, required: ["action", "title", "brief", "details"] },
  { name: "ask_user_question", source: "packages/interaction/tool-ask-user/src/index.ts", fields: { questions: "array" }, shapes: { questions: { items: { additionalProperties: true, properties: { header: { type: "string" }, id: { type: "string" }, multi_select: { type: "boolean" }, options: { items: { additionalProperties: true, properties: { description: { type: "string" }, label: { type: "string" } }, required: ["label"], type: "object" }, type: "array" }, question: { type: "string" } }, required: ["id", "question"], type: "object" }, type: "array" } }, required: ["questions"] },
  { name: "run_code", source: "packages/core/tool-executor-ptc/src/ptc.ts", fields: { code: "string", description: "string", timeoutMs: "number", sandbox_permissions: "string", justification: "string" }, shapes: { code: { type: "string" }, description: { type: "string" }, timeoutMs: { type: "number" }, sandbox_permissions: { type: "string" }, justification: { type: "string" } }, required: ["code", "description"] },
  { name: "exit_plan_mode", source: "packages/plan/plan-mode/src/index.ts", fields: { plan: "string" }, shapes: { plan: { type: "string" } }, required: ["plan"] },
  { name: "bash", source: "packages/shell/tool-bash/src/index.ts", fields: { description: "string", command: "string", timeoutMs: "number", workdir: "string", run_in_background: "boolean" }, shapes: { description: { type: "string" }, command: { type: "string" }, timeoutMs: { type: "number" }, workdir: { type: "string" }, run_in_background: { type: "boolean" } }, required: ["description", "command"] },
  { name: "office_convert", source: "packages/document/tool-office/src/index.ts", fields: { input: "string", format: "string", sheet: "string" }, shapes: { input: { type: "string" }, format: { type: "string" }, sheet: { type: "string" } }, required: ["input", "format"] },
  { name: "office_recalculate", source: "packages/document/tool-office/src/index.ts", fields: { input: "string", format: "string" }, shapes: { input: { type: "string" }, format: { type: "string" } }, required: ["input", "format"] },
  { name: "office_render", source: "packages/document/tool-office/src/index.ts", fields: { input: "string", pages: "array", sheet: "string", range: "string", dpi: "integer" }, shapes: { input: { type: "string" }, pages: { items: { type: "integer" }, type: "array" }, sheet: { type: "string" }, range: { type: "string" }, dpi: { type: "integer" } }, required: ["input"] },
  { name: "present", source: "packages/deliverables/tool-present/src/index.ts", fields: { files: "array" }, shapes: { files: { items: { additionalProperties: false, properties: { description: { type: "string" }, path: { type: "string" } }, required: ["path"], type: "object" }, type: "array" } }, required: ["files"] },
  { name: "pwsh", source: "packages/shell/tool-pwsh/src/index.ts", fields: { description: "string", command: "string", timeoutMs: "number", workdir: "string", run_in_background: "boolean" }, shapes: { description: { type: "string" }, command: { type: "string" }, timeoutMs: { type: "number" }, workdir: { type: "string" }, run_in_background: { type: "boolean" } }, required: ["description", "command"] },
  { name: "cordis_inspect_list", source: "packages/extensions/tool-cordis/src/index.ts", fields: {}, shapes: {}, required: [] },
  { name: "cordis_inspect_query", source: "packages/extensions/tool-cordis/src/index.ts", fields: { platform: "string", provider: "string", method: "string", input: "*" }, shapes: { platform: { type: "string" }, provider: { type: "string" }, method: { type: "string" }, input: {} }, required: ["platform", "provider", "method"] },
  { name: "bash", source: "packages/shell/tool-bash-persistent/src/index.ts", fields: { command: "string" }, shapes: { command: { type: "string" } }, required: ["command"] },
  { name: "pwsh", source: "packages/shell/tool-pwsh-persistent/src/index.ts", fields: { command: "string" }, shapes: { command: { type: "string" } }, required: ["command"] },
  { name: "str_replace_editor", source: "packages/fs/tool-str-replace-editor/src/index.ts", fields: { command: "string", path: "string", file_text: "null|string", insert_line: "integer|null", new_str: "null|string", old_str: "null|string", view_range: "array|null" }, shapes: { command: { type: "string" }, path: { type: "string" }, file_text: { oneOf: [{ type: "null" }, { type: "string" }] }, insert_line: { oneOf: [{ type: "integer" }, { type: "null" }] }, new_str: { oneOf: [{ type: "null" }, { type: "string" }] }, old_str: { oneOf: [{ type: "null" }, { type: "string" }] }, view_range: { oneOf: [{ items: { type: "integer" }, type: "array" }, { type: "null" }] } }, required: ["command", "path"] },
  { name: "apply_patch", source: "packages/fs/tool-fs/src/index.ts", fields: { input: "string" }, shapes: { input: { type: "string" } }, required: ["input"] },
  { name: "edit", source: "packages/fs/tool-fs/src/index.ts", fields: { file_path: "string", old_string: "string", new_string: "string", replace_all: "boolean" }, shapes: { file_path: { type: "string" }, old_string: { type: "string" }, new_string: { type: "string" }, replace_all: { type: "boolean" } }, required: ["file_path", "old_string", "new_string"] },
  { name: "read", source: "packages/fs/tool-fs/src/index.ts", fields: { file_path: "string", offset: "number", limit: "number" }, shapes: { file_path: { type: "string" }, offset: { type: "number" }, limit: { type: "number" } }, required: ["file_path"] },
  { name: "read_image", source: "packages/fs/tool-fs/src/index.ts", fields: { file_path: "string" }, shapes: { file_path: { type: "string" } }, required: ["file_path"] },
  { name: "write", source: "packages/fs/tool-fs/src/index.ts", fields: { file_path: "string", content: "string" }, shapes: { file_path: { type: "string" }, content: { type: "string" } }, required: ["file_path", "content"] },
  { name: "glob", source: "packages/fs/tool-fs-search/src/index.ts", fields: { pattern: "string", path: "string" }, shapes: { pattern: { type: "string" }, path: { type: "string" } }, required: ["pattern"] },
  { name: "grep", source: "packages/fs/tool-fs-search/src/index.ts", fields: { pattern: "string", path: "string", include: "string" }, shapes: { pattern: { type: "string" }, path: { type: "string" }, include: { type: "string" } }, required: ["pattern"] },
  { name: "terminal_close", source: "packages/experimental/tool-terminal/src/index.ts", fields: { sessionId: "string" }, shapes: { sessionId: { type: "string" } }, required: ["sessionId"] },
  { name: "terminal_list", source: "packages/experimental/tool-terminal/src/index.ts", fields: {}, shapes: {}, required: [] },
  { name: "terminal_open", source: "packages/experimental/tool-terminal/src/index.ts", fields: { type: "string", name: "string", cwd: "string" }, shapes: { type: { type: "string" }, name: { type: "string" }, cwd: { type: "string" } }, required: ["type"] },
  { name: "terminal_read", source: "packages/experimental/tool-terminal/src/index.ts", fields: { sessionId: "string", offset: "number", count: "number" }, shapes: { sessionId: { type: "string" }, offset: { type: "number" }, count: { type: "number" } }, required: ["sessionId"] },
  { name: "terminal_send", source: "packages/experimental/tool-terminal/src/index.ts", fields: { sessionId: "string", text: "string", submit: "boolean", run_in_background: "boolean" }, shapes: { sessionId: { type: "string" }, text: { type: "string" }, submit: { type: "boolean" }, run_in_background: { type: "boolean" } }, required: ["sessionId", "text"] },
  { name: "terminal_signal", source: "packages/experimental/tool-terminal/src/index.ts", fields: { sessionId: "string", signal: "string" }, shapes: { sessionId: { type: "string" }, signal: { type: "string" } }, required: ["sessionId", "signal"] },
  { name: "user_terminal_list", source: "packages/experimental/terminal-panel/src/tools.ts", fields: {}, shapes: {}, required: [] },
  { name: "user_terminal_read", source: "packages/experimental/terminal-panel/src/tools.ts", fields: { id: "string", lines: "integer" }, shapes: { id: { type: "string" }, lines: { type: "integer" } }, required: ["id"] },
  { name: "create_goal", source: "packages/goal/tool-goal/src/index.ts", fields: { objective: "string", max_goal_rounds: "number" }, shapes: { objective: { type: "string" }, max_goal_rounds: { type: "number" } }, required: ["objective"] },
  { name: "get_goal", source: "packages/goal/tool-goal/src/index.ts", fields: {}, shapes: {}, required: [] },
  { name: "update_goal", source: "packages/goal/tool-goal/src/index.ts", fields: { goal_id: "string", revision: "number", action: "string", objective: "string", max_goal_rounds: "number", blocked_reason: "string" }, shapes: { goal_id: { type: "string" }, revision: { type: "number" }, action: { type: "string" }, objective: { type: "string" }, max_goal_rounds: { type: "number" }, blocked_reason: { type: "string" } }, required: ["goal_id", "revision", "action"] },
  { name: "schedule_create", source: "packages/schedule/tool-schedule/src/index.ts", fields: { title: "string", prompt: "string", rrule: "string", target: "string" }, shapes: { title: { type: "string" }, prompt: { type: "string" }, rrule: { type: "string" }, target: { type: "string" } }, required: ["title", "prompt", "rrule", "target"] },
  { name: "schedule_edit", source: "packages/schedule/tool-schedule/src/index.ts", fields: { id: "string", action: "string", title: "string", prompt: "string", rrule: "string", target: "string", active: "boolean", expectedUpdatedAt: "string" }, shapes: { id: { type: "string" }, action: { type: "string" }, title: { type: "string" }, prompt: { type: "string" }, rrule: { type: "string" }, target: { type: "string" }, active: { type: "boolean" }, expectedUpdatedAt: { type: "string" } }, required: ["id", "action"] },
  { name: "schedule_list", source: "packages/schedule/tool-schedule/src/index.ts", fields: { active: "boolean", limit: "integer", offset: "integer" }, shapes: { active: { type: "boolean" }, limit: { type: "integer" }, offset: { type: "integer" } }, required: [] },
  { name: "schedule_view", source: "packages/schedule/tool-schedule/src/index.ts", fields: { id: "string" }, shapes: { id: { type: "string" } }, required: ["id"] },
  { name: "lsp", source: "packages/lsp/tool-lsp/src/index.ts", fields: { operation: "string", file_path: "string", line: "number", character: "number" }, shapes: { operation: { type: "string" }, file_path: { type: "string" }, line: { type: "number" }, character: { type: "number" } }, required: ["operation", "file_path", "line", "character"] },
  { name: "ralph", source: "packages/experimental/tool-ralph/src/index.ts", fields: { objective: "string", maxRounds: "number" }, shapes: { objective: { type: "string" }, maxRounds: { type: "number" } }, required: ["objective"] },
  { name: "skill", source: "packages/skill/tool-skill/src/index.ts", fields: { name: "string" }, shapes: { name: { type: "string" } }, required: ["name"] },
  { name: "session_event_read", source: "packages/experimental/tool-session-query/src/index.ts", fields: { session_id: "string", seq: "integer", before: "integer", after: "integer" }, shapes: { session_id: { type: "string" }, seq: { type: "integer" }, before: { type: "integer" }, after: { type: "integer" } }, required: ["seq"] },
  { name: "session_event_search", source: "packages/experimental/tool-session-query/src/index.ts", fields: { session_id: "string", query: "string", seq_from: "integer", seq_to: "integer", time_from: "string", time_to: "string", event_types: "array", surfaces: "array" }, shapes: { session_id: { type: "string" }, query: { type: "string" }, seq_from: { type: "integer" }, seq_to: { type: "integer" }, time_from: { type: "string" }, time_to: { type: "string" }, event_types: { items: { type: "string" }, type: "array" }, surfaces: { items: { type: "string" }, type: "array" } }, required: ["query"] },
  { name: "session_event_trace", source: "packages/experimental/tool-session-query/src/index.ts", fields: { session_id: "string", seq: "integer" }, shapes: { session_id: { type: "string" }, seq: { type: "integer" } }, required: ["seq"] },
  { name: "session_search", source: "packages/experimental/tool-session-query/src/index.ts", fields: { query: "string", session_ids: "array", created_at_from: "string", created_at_to: "string", parent_session_ids: "array", include_root_sessions: "boolean", availability: "array", event_seq_from: "integer", event_seq_to: "integer", event_time_from: "string", event_time_to: "string", event_types: "array", event_surfaces: "array" }, shapes: { query: { type: "string" }, session_ids: { items: { type: "string" }, type: "array" }, created_at_from: { type: "string" }, created_at_to: { type: "string" }, parent_session_ids: { items: { type: "string" }, type: "array" }, include_root_sessions: { type: "boolean" }, availability: { items: { type: "string" }, type: "array" }, event_seq_from: { type: "integer" }, event_seq_to: { type: "integer" }, event_time_from: { type: "string" }, event_time_to: { type: "string" }, event_types: { items: { type: "string" }, type: "array" }, event_surfaces: { items: { type: "string" }, type: "array" } }, required: ["query"] },
  { name: "session_trace", source: "packages/experimental/tool-session-query/src/index.ts", fields: { session_id: "string" }, shapes: { session_id: { type: "string" } }, required: [] },
  { name: "subagent_oar", source: "packages/experimental/tool-subagent-oar/src/index.ts", fields: { runtime: "string", description: "string", name: "string", prompt: "string", cwd: "string" }, shapes: { runtime: { type: "string" }, description: { type: "string" }, name: { type: "string" }, prompt: { type: "string" }, cwd: { type: "string" } }, required: ["runtime", "description", "prompt"] },
  { name: "list_subagent_models", source: "packages/subagent/tool-subagent/src/list-models.ts", fields: { provider: "string", model: "string" }, shapes: { provider: { type: "string" }, model: { type: "string" } }, required: [] },
  { name: "subagent", source: "packages/subagent/tool-subagent/src/index.ts", fields: { cwd: "string", description: "string", name: "string", prompt: "string" }, shapes: { cwd: { type: "string" }, description: { type: "string" }, name: { type: "string" }, prompt: { type: "string" } }, required: ["description", "prompt"] },
  { name: "interrupt_agent", source: "packages/subagent/tool-subagent-control/src/index.ts", fields: { agent: "string" }, shapes: { agent: { type: "string" } }, required: ["agent"] },
  { name: "list_agents", source: "packages/subagent/tool-subagent-control/src/list-agents.ts", fields: {}, shapes: {}, required: [] },
  { name: "send_message", source: "packages/subagent/tool-subagent-control/src/index.ts", fields: { agent: "string", message: "string" }, shapes: { agent: { type: "string" }, message: { type: "string" } }, required: ["agent", "message"] },
  { name: "wait_agent", source: "packages/subagent/tool-subagent-control/src/wait-agent.ts", fields: { timeout_ms: "integer" }, shapes: { timeout_ms: { type: "integer" } }, required: [] },
  { name: "job_kill", source: "packages/jobs/tool-jobs/src/index.ts", fields: { job_id: "string", reason: "string" }, shapes: { job_id: { type: "string" }, reason: { type: "string" } }, required: ["job_id"] },
  { name: "job_list", source: "packages/jobs/tool-jobs/src/index.ts", fields: {}, shapes: {}, required: [] },
  { name: "job_output", source: "packages/jobs/tool-jobs/src/index.ts", fields: { job_id: "string", wait: "boolean", timeout_ms: "number" }, shapes: { job_id: { type: "string" }, wait: { type: "boolean" }, timeout_ms: { type: "number" } }, required: ["job_id"] },
  { name: "team_task_create", source: "packages/team/tool-agent-team/src/index.ts", fields: { subject: "string", description: "string", blocked_by: "array", write_scopes: "array" }, shapes: { subject: { type: "string" }, description: { type: "string" }, blocked_by: { items: { type: "string" }, type: "array" }, write_scopes: { items: { type: "string" }, type: "array" } }, required: ["subject", "description"] },
  { name: "team_task_get", source: "packages/team/tool-agent-team/src/index.ts", fields: { task_id: "string" }, shapes: { task_id: { type: "string" } }, required: ["task_id"] },
  { name: "team_task_list", source: "packages/team/tool-agent-team/src/index.ts", fields: { status: "string", owner: "string", unowned: "boolean", ready: "boolean", cursor: "integer", limit: "integer" }, shapes: { status: { type: "string" }, owner: { type: "string" }, unowned: { type: "boolean" }, ready: { type: "boolean" }, cursor: { type: "integer" }, limit: { type: "integer" } }, required: [] },
  { name: "team_task_update", source: "packages/team/tool-agent-team/src/index.ts", fields: { task_id: "string", expected_revision: "integer", action: "string", subject: "string", description: "string", blocked_by: "array", write_scopes: "array", owner: "string" }, shapes: { task_id: { type: "string" }, expected_revision: { type: "integer" }, action: { type: "string" }, subject: { type: "string" }, description: { type: "string" }, blocked_by: { items: { type: "string" }, type: "array" }, write_scopes: { items: { type: "string" }, type: "array" }, owner: { type: "string" } }, required: ["task_id", "expected_revision", "action"] },
  { name: "todo_write", source: "packages/todo/tool-todo/src/index.ts", fields: { todos: "array" }, shapes: { todos: { items: { additionalProperties: false, properties: { content: { type: "string" }, status: { type: "string" } }, required: ["content", "status"], type: "object" }, type: "array" } }, required: ["todos"] },
  { name: "working_directory", source: "packages/session/tool-working-directory/src/index.ts", fields: { cd: "string" }, shapes: { cd: { type: "string" } }, required: [] },
  { name: "create_worktree", source: "packages/experimental/tool-worktree/src/index.ts", fields: { name: "string", from: "string" }, shapes: { name: { type: "string" }, from: { type: "string" } }, required: [] },
  { name: "workflow", source: "packages/workflow/tool-workflow/src/index.ts", fields: { script: "string", meta: "object", args: "object", run_in_background: "boolean" }, shapes: { script: { type: "string" }, meta: { additionalProperties: true, properties: { description: { type: "string" }, name: { type: "string" }, phases: { items: { additionalProperties: true, properties: { detail: { type: "string" }, model: { type: "string" }, provider: { type: "string" }, title: { type: "string" } }, required: ["title"], type: "object" }, type: "array" }, whenToUse: { type: "string" } }, required: ["description", "name"], type: "object" }, args: { additionalProperties: true, type: "object" }, run_in_background: { type: "boolean" } }, required: ["script", "meta"] },
  { name: "load_workspace_dependencies", source: "packages/skill/tool-workspace-dependencies/src/index.ts", fields: {}, shapes: {}, required: [] },
  { name: "web_fetch", source: "packages/web/tool-web/src/index.ts", fields: { url: "string" }, shapes: { url: { type: "string" } }, required: ["url"] },
  { name: "web_search", source: "packages/web/tool-web/src/index.ts", fields: { queries: "array" }, shapes: { queries: { items: { type: "string" }, type: "array" } }, required: ["queries"] }
];

// src/harnesses/tool-catalog.ts
var piBuiltins = new Set(["read", "write", "edit", "bash", "powershell", "grep", "find", "ls"]);
var dshBuiltins = new Set([
  "read",
  "read_image",
  "write",
  "edit",
  "apply_patch",
  "str_replace_editor",
  "bash",
  "pwsh",
  "grep",
  "glob",
  "todo_write",
  "working_directory",
  "skill",
  "job_output",
  "job_list",
  "job_kill",
  "schedule_create",
  "schedule_list",
  "schedule_view",
  "schedule_edit",
  "get_goal",
  "create_goal",
  "update_goal",
  "ask_user_question",
  "exit_plan_mode",
  "subagent",
  "subagent_fork",
  "list_subagent_models",
  "send_message",
  "interrupt_agent",
  "list_agents",
  "wait_agent",
  "workflow",
  "web_search",
  "web_fetch",
  "present",
  "office_render",
  "office_convert",
  "office_recalculate",
  "plugin_manager",
  ...DSH_BUILTIN_SIGNATURES.map((signature) => signature.name)
]);
var claudeDefault = ["Read", "Write", "Edit", "Bash", "ToolSearch", "Skill"];
var harnessDialects = {
  pi: {
    defaults: ["read", "bash", "edit", "write"],
    names: [...piBuiltins],
    pathFields: (name) => ["read", "write", "edit", "grep", "find", "ls"].includes(name) ? ["path"] : []
  },
  dsh: {
    defaults: ["read", "read_image", "write", "edit", "bash", "grep", "glob", "todo_write", "working_directory"],
    names: [...dshBuiltins],
    pathFields: (name) => name === "str_replace_editor" ? ["file_path", "path"] : ["read", "read_image", "write", "edit"].includes(name) ? ["file_path"] : ["grep", "glob"].includes(name) ? ["path"] : ["bash", "pwsh"].includes(name) ? ["workdir"] : name === "working_directory" ? ["cd"] : []
  },
  codex: {
    defaults: ["exec_command", "apply_patch", "write_stdin", "update_plan", "view_image"],
    names: codexBuiltinNames,
    pathFields: (name) => name === "view_image" ? ["path"] : ["exec_command", "shell_command", "shell"].includes(name) ? ["workdir"] : []
  },
  claude: {
    defaults: claudeDefault,
    names: [...claudeDefault, "Glob", "Grep", "MultiEdit", "LS", "TodoWrite", "Agent", "Task", "TaskCreate", "TaskUpdate", "TaskList", "ListAgents", "ReportFindings", "ScheduleWakeup", "Workflow"],
    pathFields: (name) => ["Read", "Edit", "MultiEdit", "Write"].includes(name) ? ["file_path"] : ["LS", "Glob", "Grep"].includes(name) ? ["path"] : []
  },
  antigravity: {
    defaults: [],
    names: antigravityTools,
    normalize: normalizeAntigravityTool,
    pathFields: (name) => Object.hasOwn(antigravityPathFields, name) ? [antigravityPathFields[name]] : []
  }
};

// src/harnesses/antigravity/adapter.ts
var antigravityAdapter = {
  id: "antigravity",
  dialect: harnessDialects.antigravity,
  visibleMessages: desktopMessages,
  captureFiles: "sidecars",
  admission: "stream",
  nativeHeader(header, workspace) {
    const native = header.capsuleAntigravity;
    if (!native || typeof native !== "object" || Array.isArray(native) || typeof native.workspace !== "string" || realpathSync8(native.workspace) !== realpathSync8(workspace))
      throw new Error("Antigravity transcript workspace must match the captured workspace");
    return { capsuleAntigravity: native };
  },
  files: antigravitySessionFiles,
  discover: discoverAntigravity,
  parse: ({ original, directory, leafId, checkpoint }) => captureAntigravity(original, directory, leafId, checkpoint),
  validateSegment(bytes) {
    let previous;
    for (const row of orderedAntigravitySteps(jsonLines(bytes))) {
      if (!row || !Number.isSafeInteger(row.step_index) || row.step_index < 0 || previous !== undefined && row.step_index !== previous + 1 || typeof row.created_at !== "string" || !Number.isFinite(Date.parse(row.created_at)) || row.status !== "DONE" && row.status !== "ERROR" || !(row.source === "USER_EXPLICIT" && row.type === "USER_INPUT" || row.source === "MODEL" && (row.type === "PLANNER_RESPONSE" || isResultType(row.type)) || row.source === "SYSTEM" && (row.type === "SYSTEM_MESSAGE" || row.type === "ERROR_MESSAGE" || peripheralSystemStep(row))))
        throw new Error("Invalid Antigravity native transcript record");
      previous = row.step_index;
    }
    if (previous === undefined)
      throw new Error("Missing Antigravity native transcript record");
  },
  sourceId(first, header) {
    const id = header.capsuleAntigravity?.id;
    if (typeof id !== "string" || !conversationIdPattern.test(id) || !Number.isSafeInteger(first.step_index))
      throw new Error("Invalid Antigravity transcript identity");
    return id;
  },
  caller: antigravityCaller,
  receiver: null
};

// src/harnesses/claude/adapter.ts
import { realpathSync as realpathSync9 } from "node:fs";
import { randomUUID as randomUUID5 } from "node:crypto";
import { basename as basename7, join as join24 } from "node:path";

// src/claude-import.ts
import { createHash as createHash12 } from "node:crypto";
function object3(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function* claudeFromView(messages, cwd, sessionId, changes) {
  let parentUuid = null;
  let index = 0, title = "";
  const pending = new Set;
  for (const input of messages) {
    const id = createHash12("sha256").update(sessionId + "/import/" + index++).digest("hex");
    const uuid = [id.slice(0, 8), id.slice(8, 12), "8" + id.slice(13, 16), "a" + id.slice(17, 20), id.slice(20, 32)].join("-");
    const role = input.role === "toolResult" || input.role === "system" ? "user" : input.role;
    if (role !== "user" && role !== "assistant")
      throw new Error("Unsupported Claude import role");
    const parts = typeof input.content === "string" ? [{ type: "text", text: input.content }] : input.content;
    if (!Array.isArray(parts))
      throw new Error("Claude import requires message blocks");
    let content = [];
    for (const part of parts) {
      if (!object3(part))
        throw new Error("Invalid Claude import block");
      if (part.type === "text" && typeof part.text === "string")
        content.push({ type: "text", text: part.text });
      else if (part.type === "toolCall" && role === "assistant" && typeof part.id === "string" && typeof part.name === "string" && object3(part.arguments)) {
        if (pending.has(part.id))
          throw new Error("Duplicate incoming Claude tool ID");
        pending.add(part.id);
        content.push({ type: "tool_use", id: part.id, name: part.name, input: part.arguments });
      } else
        throw new Error("Unsupported incoming Claude block " + String(part.type));
    }
    if (input.role === "toolResult") {
      if (typeof input.toolCallId !== "string" || !pending.delete(input.toolCallId))
        throw new Error("Unpaired incoming Claude tool result");
      content = [{ type: "tool_result", tool_use_id: input.toolCallId, content, is_error: input.isError === true }];
    } else if (pending.size && role === "user")
      throw new Error("Incoming Claude history interrupted an open tool call");
    if (input.role === "system")
      content.unshift({ type: "text", text: "[Project instructions captured from the source harness]" });
    if (!content.length)
      continue;
    const message = role === "assistant" ? {
      id: uuid,
      type: "message",
      role,
      content,
      model: "capsule-import",
      stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 }
    } : { role, content };
    const summary = input.role === "user" && input.capsuleCompactionContext === true;
    if (!summary && !title && input.role === "user" && (title = sessionTitle(input.content)))
      yield { type: "custom-title", customTitle: title, sessionId };
    yield {
      type: role,
      ...summary ? { isMeta: true, capsuleCompactionContext: true } : input.role === "system" ? { isMeta: true } : {},
      uuid,
      parentUuid,
      sessionId,
      cwd,
      version: verifiedVersions.claude,
      isSidechain: false,
      userType: "external",
      timestamp: "2000-01-01T00:00:00.000Z",
      agentGoImport: 1,
      message
    };
    parentUuid = uuid;
  }
  if (pending.size)
    throw new Error("Claude import ended with unresolved tool calls");
  changes.push("Rendered source history as Claude transcript rows with paired native tool blocks and fresh message identities.");
}
function* unsignedHandoff(messages, changes, targetSupportsReasoning = false) {
  for (const row of messages) {
    if (row.role !== "assistant" || !Array.isArray(row.content)) {
      yield row;
      continue;
    }
    const copy = { ...row };
    delete copy.replayState;
    const content = row.content.flatMap((part) => {
      if (!object3(part))
        return [part];
      if (part.type === "thinking") {
        const text = typeof part.thinking === "string" ? part.thinking : "";
        if (part.redacted || !text.trim()) {
          const notice = "Unreadable source reasoning remains in the source archive.";
          if (!changes.includes(notice))
            changes.push(notice);
          return [];
        }
        const notice = targetSupportsReasoning ? "Kept readable source reasoning without provider-bound signatures. The original block remains in the source archive." : "Kept readable source reasoning as labeled text. Provider-bound signatures remain in the source archive.";
        if (!changes.includes(notice))
          changes.push(notice);
        return targetSupportsReasoning ? [{ type: "thinking", thinking: text }] : [{ type: "text", text: `[Source reasoning]
` + text }];
      }
      const value = { ...part };
      for (const key of ["thinkingSignature", "thoughtSignature", "textSignature", "signature"])
        delete value[key];
      return [value];
    });
    if (content.length)
      yield { ...copy, content };
  }
}

// src/harnesses/session-files.ts
import { opendirSync as opendirSync2 } from "node:fs";
import { join as join22 } from "node:path";
function* entries(directory) {
  let handle;
  try {
    handle = opendirSync2(directory);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes(error.code ?? ""))
      return;
    throw error;
  }
  try {
    let entry;
    while ((entry = handle.readSync()) !== null)
      yield entry;
  } finally {
    handle.closeSync();
  }
}
function* bucketSessions(root, harness, includeSkipped = false) {
  for (const bucket of entries(root)) {
    if (!bucket.isDirectory() || !/^--.*--$/.test(bucket.name))
      continue;
    const directory = join22(root, bucket.name);
    for (const item of entries(directory)) {
      const path = join22(directory, item.name);
      if (harness === "pi" && item.isFile() && item.name.endsWith(".jsonl"))
        yield path;
      if (harness === "dsh" && item.isDirectory()) {
        let current;
        let ambiguous = false;
        let newest;
        for (const file of entries(path)) {
          if (!file.isFile())
            continue;
          const generation = /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.exec(file.name);
          if (!generation)
            continue;
          const version = Number(generation[1]);
          if (version > 4)
            newest = file.name;
          if (version > 4 || version === 4 && current !== undefined)
            ambiguous = true;
          if (version === 4)
            current = file.name;
        }
        if (current && !ambiguous)
          yield join22(path, current);
        else if (includeSkipped && ambiguous && (current || newest))
          yield join22(path, current ?? newest);
      }
    }
  }
}
function* codexSessions(path, depth = 0) {
  for (const item of entries(path)) {
    if (depth < 3 && item.isDirectory() && (depth === 0 ? /^\d{4}$/ : /^\d{2}$/).test(item.name))
      yield* codexSessions(join22(path, item.name), depth + 1);
    if (depth === 3 && item.isFile() && /^rollout-.+\.jsonl$/.test(item.name))
      yield join22(path, item.name);
  }
}
function* claudeTranscripts(root) {
  for (const project of entries(root)) {
    if (!project.isDirectory())
      continue;
    const directory = join22(root, project.name);
    for (const file of entries(directory)) {
      if (file.isFile() && file.name.endsWith(".jsonl"))
        yield join22(directory, file.name);
    }
  }
}

// src/zstd-frames.ts
import { closeSync as closeSync14, fstatSync as fstatSync9, openSync as openSync14, readSync as readSync9 } from "node:fs";
function completeFrames(path) {
  const fd = openSync14(path, "r");
  try {
    const size = fstatSync9(fd).size;
    const header = Buffer.alloc(5);
    let at = 0;
    const read = (count) => {
      if (at + count > size || readSync9(fd, header, 0, count, at) !== count)
        return false;
      at += count;
      return true;
    };
    while (at < size) {
      if (!read(4))
        return false;
      const magic = header.readUInt32LE();
      if (magic >= 407710288 && magic <= 407710303) {
        if (!read(4))
          return false;
        at += header.readUInt32LE();
        if (at > size)
          return false;
        continue;
      }
      if (magic !== 4247762216 || !read(1))
        return false;
      const descriptor = header[0];
      if (descriptor & 8)
        return false;
      const single = (descriptor & 32) !== 0;
      const contentSize = [single ? 1 : 0, 2, 4, 8][descriptor >>> 6];
      at += (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + contentSize;
      let last;
      do {
        if (!read(3))
          return false;
        const block = header.readUIntLE(0, 3);
        const type = block >>> 1 & 3;
        const length = block >>> 3;
        if (type === 3 || length > 128 * 1024)
          return false;
        at += type === 1 ? 1 : length;
        last = (block & 1) !== 0;
      } while (!last);
      if (descriptor & 4)
        at += 4;
      if (at > size)
        return false;
    }
    return size > 0;
  } finally {
    closeSync14(fd);
  }
}

// src/harnesses/native-discovery.ts
import {
  closeSync as closeSync15,
  createReadStream,
  existsSync as existsSync6,
  fstatSync as fstatSync10,
  openSync as openSync15,
  readSync as readSync10,
  statSync as statSync7
} from "node:fs";
import { basename as basename6, dirname as dirname10, join as join23, sep as sep2 } from "node:path";

// src/zstd.ts
import * as zlib from "node:zlib";
import { Duplex } from "node:stream";
import { Decompress } from "fzstd";
var zstdBackend = typeof zlib.createZstdDecompress === "function" ? "node:zlib" : "fzstd";
function createZstdDecompress2() {
  if (zstdBackend === "node:zlib")
    return zlib.createZstdDecompress();
  return Duplex.from(async function* (input) {
    const ready = [];
    const decoder = new Decompress((chunk) => {
      if (chunk.length)
        ready.push(chunk);
    });
    for await (const chunk of input) {
      for (let offset = 0;offset < chunk.length; offset += 256) {
        decoder.push(chunk.subarray(offset, offset + 256));
        yield* ready;
        ready.length = 0;
      }
    }
    decoder.push(new Uint8Array, true);
    yield* ready;
  });
}

// src/harnesses/native-discovery.ts
async function* compressedRows(path) {
  const stream = createReadStream(path).compose(createZstdDecompress2());
  let parts = [];
  let length = 0;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (let start = 0;start < bytes.length; ) {
        const end = bytes.indexOf(10, start);
        const part = bytes.subarray(start, end < 0 ? bytes.length : end);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES)
          throw new Error("Session record exceeds bound");
        if (part.length)
          parts.push(part);
        if (end < 0)
          break;
        const line = parts.length === 1 ? parts[0].toString("utf8") : Buffer.concat(parts, length).toString("utf8");
        parts = [];
        length = 0;
        start = end + 1;
        if (line.trim())
          yield JSON.parse(line);
      }
    }
    if (length)
      throw new Error("Incomplete compressed session record");
  } finally {
    stream.destroy();
  }
}
function* reverseNativeRows(path, tolerant = false) {
  const fd = openSync15(path, "r");
  try {
    let position = fstatSync10(fd).size;
    const size = position;
    let parts = [];
    let length = 0;
    while (position > 0) {
      const amount = Math.min(64 * 1024, position);
      const bytes = Buffer.allocUnsafe(amount);
      const end = position;
      position -= amount;
      if (readSync10(fd, bytes, 0, amount, position) !== amount)
        throw new Error("Session changed during discovery");
      if (!tolerant && end === size && bytes[amount - 1] !== 10)
        throw new Error("Incomplete Pi session record");
      for (let right = amount;right > 0; ) {
        const newline = bytes.lastIndexOf(10, right - 1);
        const part = bytes.subarray(newline + 1, right);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES)
          throw new Error("Session record exceeds bound");
        if (part.length)
          parts.push(part);
        if (newline < 0)
          break;
        const line = parts.length === 1 ? parts[0].toString("utf8") : Buffer.concat(parts.reverse(), length).toString("utf8");
        parts = [];
        length = 0;
        right = newline;
        if (line.trim()) {
          let row;
          try {
            row = JSON.parse(line);
          } catch (error) {
            if (!tolerant)
              throw error;
            continue;
          }
          yield row;
        }
      }
    }
    if (tolerant && length) {
      const line = parts.length === 1 ? parts[0].toString("utf8") : Buffer.concat(parts.reverse(), length).toString("utf8");
      try {
        yield JSON.parse(line);
      } catch {}
    }
  } finally {
    closeSync15(fd);
  }
}
function codexTitle(session, id) {
  for (let cursor = dirname10(session);dirname10(cursor) !== cursor; cursor = dirname10(cursor)) {
    if (!["sessions", "archived_sessions"].includes(basename6(cursor)))
      continue;
    const index = join23(dirname10(cursor), "session_index.jsonl");
    if (!existsSync6(index))
      return;
    try {
      for (const row of reverseNativeRows(index, true)) {
        if (row?.id === id && typeof row.thread_name === "string" && row.thread_name.trim() && (row.updated_at === undefined || milliseconds(row.updated_at) !== undefined))
          return row.thread_name.trim();
      }
    } catch {}
    return;
  }
}
function milliseconds(value) {
  const time = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : undefined;
}
function piCompletion(path, candidate) {
  let completed;
  let ancestor;
  for (const row of reverseNativeRows(path)) {
    if (!row || typeof row.id !== "string")
      return;
    if (ancestor !== undefined && row.id !== ancestor)
      continue;
    if (row.type === "message" && row.message?.role === "user") {
      const title = {};
      human(title, row.message.content);
      if (title.firstMessage) {
        candidate.lastMessage ??= title.firstMessage;
        candidate.firstMessage = title.firstMessage;
      }
    }
    if (completed === undefined && row.type === "message") {
      const message = row.message;
      if (message?.role === "assistant") {
        if (message.stopReason !== "stop" || !Array.isArray(message.content) || message.content.some((item) => item.type === "toolCall"))
          return;
        completed = milliseconds(row.timestamp ?? message.timestamp);
        if (completed === undefined)
          return;
      }
      if (message?.role === "user" || message?.role === "toolResult")
        return;
    }
    if (row.parentId === null)
      return completed;
    if (typeof row.parentId !== "string")
      return;
    ancestor = row.parentId;
  }
}
function excerpt(value) {
  if (typeof value !== "string")
    return "";
  return Array.from(value.slice(0, 400).replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu, " ").trim()).slice(0, 45).join("");
}
function human(row, value) {
  const text = excerpt(humanPreview(value));
  if (text) {
    row.firstMessage ??= text;
    row.lastMessage = text;
  }
}
async function inspectNativeLog(harness, session, workspace, roots, includeSkipped) {
  const before = stamp(session);
  const updatedAtMs = Number(BigInt(before.mtimeNs) / 1000000n);
  let entry;
  function match(cwd, id, version, runtimeRoots = []) {
    const native = canonicalDirectory(cwd);
    function related(path) {
      if (!path)
        return false;
      if (workspace === undefined)
        return statSync7(path).isDirectory();
      if (roots.has(path))
        return true;
      if (harness !== "codex" || ![...roots].some((root) => path.startsWith(root + sep2)))
        return false;
      for (let cursor = path;!roots.has(cursor); cursor = dirname10(cursor))
        if (existsSync6(join23(cursor, ".git")))
          return false;
      return true;
    }
    const declared = Array.isArray(runtimeRoots) ? runtimeRoots.map(canonicalDirectory).filter(related) : [];
    const chosen = related(native) ? native : workspace && declared.includes(workspace) ? workspace : declared[0];
    if (!chosen)
      return;
    entry = {
      harness,
      session,
      id: typeof id === "string" ? id : basename6(session),
      workspace: chosen,
      nativeCwd: typeof cwd === "string" ? cwd : chosen,
      completedAtMs: 0,
      updatedAtMs,
      version: typeof version === "string" || typeof version === "number" ? String(version) : undefined,
      association: chosen !== native ? "runtime_workspace_roots" : chosen === workspace ? "cwd" : "worktree"
    };
    return entry;
  }
  function finish(completed) {
    if (!entry)
      return;
    if (completed === undefined)
      throw new Error("open turn or no completed checkpoint");
    assertStamp(session, before);
    entry.completedAtMs = completed;
    return entry;
  }
  try {
    if (harness === "claude") {
      const quota = new ClaudeRateLimitBoundary;
      let last, queued = false, time;
      for (const row of rowsFromFile(session)) {
        if (!entry && row.cwd && !match(row.cwd, row.sessionId, row.version))
          return;
        validateClaudeRow(row);
        quota.observe(row);
        if (entry && row.sessionId !== entry.id)
          throw new Error("mixed session IDs");
        if (row.type === "queue-operation")
          queued = row.operation === "enqueue";
        if (row.isSidechain || row.type !== "user" && row.type !== "assistant")
          continue;
        if (!entry || canonicalDirectory(row.cwd) !== entry.workspace)
          return;
        const msg = row.message;
        if (row.type === "user" && !row.isMeta)
          human(entry, msg.content);
        last = row;
        time = milliseconds(row.timestamp);
      }
      if (!entry)
        return;
      if (!session.endsWith("/" + claudeProjectDirectory(entry.nativeCwd) + "/" + entry.id + ".jsonl"))
        throw new Error("transcript path and session identity disagree");
      return finish(last && quota.closed(last) && !queued ? time : undefined);
    }
    let covered = false;
    const rows = harness === "codex" ? function* () {
      for (const item of codexProjectionRows(session)) {
        covered = item.covered;
        yield item.row;
      }
    }() : session.endsWith(".zstd") ? compressedRows(session) : rowsFromFile(session);
    let completed;
    try {
      const first = (await rows.next()).value;
      const header = harness === "codex" ? first?.payload : first;
      const candidate = match(header?.cwd, header?.id, harness === "codex" ? header?.cli_version : "format " + header?.version, harness === "codex" ? header?.runtime_workspace_roots : []);
      if (!header || typeof header.cwd !== "string")
        throw new Error("missing session header or cwd");
      if (!candidate)
        return;
      if (!header.id)
        throw new Error("missing session ID");
      if (harness === "codex") {
        validateCodexRow(first, true);
        candidate.title = codexTitle(session, candidate.id);
      } else if (first.type !== "session" || first.version !== (harness === "pi" ? 3 : 4))
        throw new Error("unsupported session format");
      if (harness === "pi")
        completed = piCompletion(session, candidate);
      if (harness === "dsh") {
        if (includeSkipped && [...entries(dirname10(session))].filter((file) => file.isFile() && /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.test(file.name) && Number(file.name.split(".")[1].slice(1)) >= 4).length > 1)
          throw new Error("ambiguous or newer DSH session generation");
        let active;
        for await (const row of rows) {
          if (row.type === "user/message" && row.data?.source?.kind === "user")
            human(candidate, row.data.content);
          if (row.type === "turn/start") {
            if (active !== undefined || !Number.isInteger(row.data?.turn))
              throw new Error("invalid turn start");
            active = row.data.turn;
            completed = undefined;
          }
          if (row.type === "turn/end") {
            if (active === undefined || row.data?.turn !== active)
              throw new Error("unpaired turn end");
            active = undefined;
            completed = row.data?.reason?.kind === "completed" ? milliseconds(row.time) : undefined;
          }
        }
      }
      if (harness === "codex") {
        let active = false, aborted = false;
        const pending = new Map;
        const fallback = {};
        for await (const row of rows) {
          const p = validateCodexRow(row, false);
          if (row.type === "response_item") {
            projectCodexItem(p, pending, () => {
              if (!covered)
                completed = undefined;
            }, covered);
            if (p.type === "message" && p.role === "user" && p.capsuleCompactionContext !== true)
              human(fallback, p.content);
          }
          if (row.type === "compacted" && !covered) {
            pending.clear();
            for (const item of replacementItems(p))
              projectCodexItem(item, pending, () => {});
          }
          if (row.type !== "event_msg")
            continue;
          const user = codexSubmittedUser(p);
          if (user && (user.media || humanPreview(user.text))) {
            completed = undefined;
            human(candidate, user.text);
          }
          if (p.type === "task_started" || p.type === "turn_started") {
            active = true;
            aborted = false;
            completed = undefined;
          }
          if (p.type === "turn_aborted") {
            active = false;
            aborted = true;
            completed = undefined;
          }
          if (p.type === "task_complete" || p.type === "turn_complete") {
            if (!active || pending.size)
              throw new Error("unpaired turn completion or outstanding tool call");
            active = false;
            completed = milliseconds(row.timestamp);
          }
        }
        if (aborted)
          throw new Error("last turn was aborted");
        if (!candidate.firstMessage)
          Object.assign(candidate, fallback);
        if (active || pending.size)
          throw new Error("open turn or outstanding tool call");
      }
    } finally {
      await rows.return(undefined);
    }
    if (session.endsWith(".zstd") && !completeFrames(session))
      throw new Error("incomplete compressed frame");
    return finish(completed);
  } catch (error) {
    if (!includeSkipped || !entry)
      throw error;
    if (["EACCES", "EPERM", "EIO", "EMFILE", "ENFILE"].includes(error.code ?? ""))
      throw error;
    entry.skipped = error instanceof SyntaxError ? "malformed JSON record" : error instanceof Error ? error.message : "invalid checkpoint";
    return entry;
  }
}

// src/harnesses/claude/adapter.ts
var desktopPath = ({ cwd, sessionId }) => join24("projects", claudeProjectDirectory(cwd), sessionId + ".jsonl");
var claudeAdapter = {
  id: "claude",
  dialect: harnessDialects.claude,
  visibleMessages: desktopMessages,
  captureFiles: "single-log",
  admission: "segment",
  nativeHeader(header, workspace) {
    const native = header.agentGoClaude;
    if (!native || typeof native !== "object" || Array.isArray(native) || typeof native.cwd !== "string" || realpathSync9(native.cwd) !== realpathSync9(workspace))
      throw new Error("Claude transcript cwd must match the captured workspace");
    const { hiddenTextBlocks, summaryTextBlocks, ...metadata } = native;
    return { agentGoClaude: metadata };
  },
  files: (home) => claudeTranscripts(join24(home, "projects")),
  discover: (...args) => inspectNativeLog("claude", ...args),
  parse: ({ session, directory, leafId, original }) => captureClaudeSpool(session, directory, leafId, original),
  validateSegment(bytes) {
    let count = 0;
    for (const row of jsonLines(bytes)) {
      validateClaudeRow(row);
      count++;
    }
    if (!count)
      throw new Error("Empty Claude native segment");
  },
  sourceId(first) {
    validateClaudeRow(first);
    return String(first.sessionId);
  },
  caller: {
    nativeId: (env) => env.CLAUDE_CODE_SESSION_ID?.trim() || env.CLAUDE_SESSION_ID?.trim(),
    fileId: (path) => basename7(path, ".jsonl"),
    header(row) {
      if (typeof row.cwd === "string" && row.cwd)
        return { id: row.sessionId, cwd: row.cwd };
    },
    inspect: (...args) => inspectCallerTail("claude", ...args),
    checkpoint: (...args) => writeCallerPrefix("claude", ...args)
  },
  receiver: {
    newId: randomUUID5,
    useId: codexId,
    project: ({ messages, cwd, sessionId, changes }) => claudeFromView(messages, cwd, sessionId, changes),
    sessionPath: (location) => join24("state", "claude", desktopPath(location)),
    desktop: { kind: "file", path: desktopPath }
  }
};

// src/harnesses/codex/adapter.ts
import { randomUUID as randomUUID6 } from "node:crypto";
import { basename as basename8, join as join25 } from "node:path";
var codexAdapter = {
  id: "codex",
  dialect: harnessDialects.codex,
  visibleMessages: desktopMessages,
  captureFiles: "single-log",
  admission: "segment",
  files: (home) => codexSessions(join25(home, "sessions")),
  discover: (...args) => inspectNativeLog("codex", ...args),
  parse({ session, directory, leafId, original }) {
    if (leafId)
      throw new Error("Codex rollouts have a linear history and do not accept --leaf");
    return captureCodexSpool(session, directory, original);
  },
  validateSegment(bytes, continuation) {
    let first = true;
    for (const row of jsonLines(bytes)) {
      validateCodexRow(row, first && !continuation);
      first = false;
    }
    if (first)
      throw new Error("Missing Codex rollout header");
  },
  sourceId: (first) => String(validateCodexRow(first, true).id),
  caller: {
    nativeId: (env) => env.CODEX_THREAD_ID?.trim(),
    fileId: (path) => /-([0-9a-f-]{36})\.jsonl$/i.exec(basename8(path))?.[1],
    header(row) {
      const head = row.payload;
      if (row.type !== "session_meta" || !head || Array.isArray(head) || typeof head !== "object" || typeof head.cwd !== "string")
        throw new Error("Caller session identity changed");
      return { id: head.id, cwd: head.cwd, roots: head.runtime_workspace_roots };
    },
    inspect: (...args) => inspectCallerTail("codex", ...args),
    checkpoint: (...args) => writeCallerPrefix("codex", ...args)
  },
  receiver: {
    newId: randomUUID6,
    useId: codexId,
    project: ({ messages, cwd, sessionId, changes, options }) => codexFromView(messages, cwd, sessionId, changes, options.desktopImportTime),
    sessionPath: ({ sessionId, timestamp }) => codexSessionPath(sessionId, timestamp),
    desktop: { kind: "file", path: ({ sessionId, timestamp }) => codexSessionPath(sessionId, timestamp).slice("state/codex/".length) }
  }
};

// src/harnesses/native-json.ts
var STRING_TEXT = /[^"\\\u0000-\u001f]+/y;
var DIGITS = /[0-9]+/y;
var INLINE_SPACE = /[ \t\r]+/y;
var JSON_SPACE = /[ \t\r\n]+/y;
var MAX_DEPTH = 512;
var escapes = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: `
`, r: "\r", t: "\t" };
function invalid2() {
  throw new Error("Invalid distribution JSON syntax");
}

class JsonCursor {
  input;
  decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  chunk = "";
  offset = 0;
  finished = false;
  spaces;
  constructor(bytes, lines) {
    this.input = bytes[Symbol.iterator]();
    this.spaces = lines ? INLINE_SPACE : JSON_SPACE;
  }
  close() {
    this.input.return?.();
  }
  peek() {
    while (this.offset === this.chunk.length && !this.finished) {
      const next = this.input.next();
      this.finished = !!next.done;
      this.chunk = this.finished ? this.decoder.decode() : this.decoder.decode(next.value, { stream: true });
      this.offset = 0;
    }
    return this.chunk[this.offset] ?? "";
  }
  take() {
    const value = this.peek();
    if (value)
      this.offset++;
    return value;
  }
  expect(char) {
    if (this.take() !== char)
      invalid2();
  }
  run(pattern, emit) {
    let size = 0;
    while (this.peek()) {
      pattern.lastIndex = this.offset;
      const match = pattern.exec(this.chunk);
      if (!match)
        break;
      this.offset += match[0].length;
      size += match[0].length;
      emit?.(match[0]);
    }
    return size;
  }
  space(all = false) {
    this.run(all ? JSON_SPACE : this.spaces);
  }
  string(limit) {
    this.expect('"');
    let preview = "";
    const keep = (part) => {
      if (preview.length < limit)
        preview += part.slice(0, limit - preview.length);
    };
    for (;; ) {
      this.run(STRING_TEXT, limit && preview.length < limit ? keep : undefined);
      const char = this.take();
      if (char === '"')
        return preview;
      if (char !== "\\")
        invalid2();
      const escape = this.take();
      if (escape === "u") {
        let code = "";
        for (let i = 0;i < 4; i++) {
          const digit = this.take();
          if (!/^[0-9a-f]$/i.test(digit))
            invalid2();
          code += digit;
        }
        keep(String.fromCharCode(parseInt(code, 16)));
      } else {
        if (!Object.hasOwn(escapes, escape))
          invalid2();
        keep(escapes[escape]);
      }
    }
  }
  number(inspect) {
    let prefix = "", length = 0;
    const keep = inspect ? (part) => {
      length += part.length;
      if (prefix.length < 64)
        prefix += part.slice(0, 64 - prefix.length);
    } : undefined;
    const consume = () => {
      const char = this.take();
      keep?.(char);
    };
    if (this.peek() === "-")
      consume();
    if (this.peek() === "0")
      consume();
    else {
      if (!/^[1-9]$/.test(this.peek()))
        invalid2();
      this.run(DIGITS, keep);
    }
    if (this.peek() === ".") {
      consume();
      if (!this.run(DIGITS, keep))
        invalid2();
    }
    if (this.peek() === "e" || this.peek() === "E") {
      consume();
      if (this.peek() === "+" || this.peek() === "-")
        consume();
      if (!this.run(DIGITS, keep))
        invalid2();
    }
    return inspect ? length > 64 ? NaN : Number(prefix) : null;
  }
  value(depth, inspect) {
    if (depth > MAX_DEPTH)
      throw new Error("Distribution JSON exceeds nesting limit");
    const char = this.peek();
    if (char === '"')
      return this.string(inspect ? 8 : 0);
    if (char === "-" || /^[0-9]$/.test(char))
      return this.number(inspect);
    if (char === "{")
      this.object(depth);
    else if (char === "[") {
      this.expect("[");
      this.space();
      if (this.peek() !== "]") {
        for (;; ) {
          this.value(depth + 1, false);
          this.space();
          if (this.peek() !== ",")
            break;
          this.expect(",");
          this.space();
        }
      }
      this.expect("]");
    } else {
      const word = char === "t" ? "true" : char === "f" ? "false" : char === "n" ? "null" : "";
      if (!word)
        invalid2();
      for (const letter of word)
        this.expect(letter);
    }
    return null;
  }
  object(depth, fields) {
    this.expect("{");
    this.space();
    if (this.peek() !== "}") {
      for (;; ) {
        const key = this.string(fields ? 8 : 0);
        this.space();
        this.expect(":");
        this.space();
        if (fields && (key === "id" || key === "type" || key === "version"))
          fields[key] = this.value(depth + 1, true);
        else
          this.value(depth + 1, false);
        this.space();
        if (this.peek() !== ",")
          break;
        this.expect(",");
        this.space();
      }
    }
    this.expect("}");
  }
}
function validateViewStream(bytes) {
  const cursor = new JsonCursor(bytes, false);
  try {
    cursor.space();
    cursor.object(0);
    cursor.space();
    if (cursor.peek())
      invalid2();
  } finally {
    cursor.close();
  }
}
function validateVersionedLog(bytes, version, continuation) {
  const cursor = new JsonCursor(bytes, true);
  try {
    let first = true;
    cursor.space(true);
    while (cursor.peek()) {
      const fields = {};
      cursor.object(0, fields);
      if (typeof fields.type !== "string")
        throw new Error("Invalid native session record");
      if (first && !continuation && (fields.type !== "session" || fields.version !== version || typeof fields.id !== "string" || !fields.id))
        throw new Error("Invalid native session header");
      first = false;
      cursor.space();
      cursor.expect(`
`);
      cursor.space(true);
    }
    if (first)
      throw new Error("Missing native session header");
  } finally {
    cursor.close();
  }
}

// src/harnesses/dsh/adapter.ts
import { randomUUID as randomUUID7 } from "node:crypto";
import { join as join27 } from "node:path";

// src/harnesses/worker-spool.ts
import { execFileSync as execFileSync2 } from "node:child_process";
import { join as join26, resolve as resolve11 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";
function captureWorkerSpool(harness, session, directory, leafId, runtime) {
  const root = runtime && resolve11(runtime);
  const worker = fileURLToPath2(new URL(import.meta.url.endsWith(".ts") ? "../../lib/capture-worker.js" : "../lib/capture-worker.js", import.meta.url));
  const debug = root ? ["--no-install", "--tsconfig-override", join26(root, "tsconfig.json")] : [];
  const executable = root && !process.versions.bun ? "bun" : process.execPath;
  const output = execFileSync2(executable, [...debug, worker, root || "", harness, resolve11(session), directory, ...leafId ? [leafId] : []], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024,
    timeout: 300000,
    env: { ...process.env, BUN_CONFIG_NO_CLEAR_TERMINAL: "1" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  return JSON.parse(output);
}

// src/harnesses/layout.ts
function projectKey(cwd) {
  if (!cwd)
    throw new Error("Empty project path");
  let readable = "";
  let separatorRun = false;
  for (let index = 0;index < cwd.length; index++) {
    const char = cwd[index];
    if (char === "/" || char === "\\" || char === ":") {
      if (!separatorRun)
        readable += "-";
      separatorRun = true;
    } else {
      readable += char !== "~" && /^[A-Za-z0-9._-]$/.test(char) ? char : `~${cwd.charCodeAt(index).toString(16).toUpperCase().padStart(4, "0")}`;
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, "") || "root").slice(0, 251)}--`;
}
function encodeId(id) {
  if (!id)
    throw new Error("Empty native session identity");
  if (id === "." || id === "..")
    return id.split("").map(() => "~002E").join("");
  let encoded = "";
  for (let index = 0;index < id.length; index++) {
    const char = id[index];
    encoded += char !== "~" && /^[A-Za-z0-9._-]$/.test(char) ? char : `~${id.charCodeAt(index).toString(16).toUpperCase().padStart(4, "0")}`;
  }
  return encoded;
}

// src/harnesses/projection-utils.ts
import { createHash as createHash13 } from "node:crypto";
var identity2 = (value) => createHash13("sha256").update(canonical(value)).digest("hex").slice(0, 32);
var blocks = (value) => typeof value === "string" ? [{ type: "text", text: value }] : value;

// src/harnesses/dsh/project.ts
function piReplayState(message, source) {
  if (typeof message.api !== "string" || !message.api || typeof source.provider !== "string" || typeof source.model !== "string")
    return;
  const response = {
    kind: "pi-ai",
    version: 2,
    api: message.api,
    provider: source.provider,
    model: source.model,
    stopReason: message.stopReason ?? (blocks(message.content).some((block) => block.type === "toolCall") ? "toolUse" : "stop")
  };
  for (const field of ["responseModel", "responseId", "providerThinkingLevel"]) {
    if (typeof message[field] === "string")
      response[field] = message[field];
  }
  const replayBlocks = blocks(message.content).map((block) => {
    const replay = { type: block.type === "thinking" ? "reasoning" : block.type === "toolCall" ? "tool-call" : block.type };
    for (const field of ["textSignature", "thinkingSignature", "thoughtSignature", "namespace"]) {
      if (typeof block[field] === "string")
        replay[field] = block[field];
    }
    if (typeof block.redacted === "boolean")
      replay.redacted = block.redacted;
    return replay;
  });
  return { response, blocks: replayBlocks };
}
function* projectDsh({ messages, model, cwd, sessionId, changes, options, crossHarness }) {
  const stamp = options.desktopImportTime ?? "2000-01-01T00:00:00.000Z";
  yield { type: "session", version: 4, id: sessionId, createdAt: options.desktopImportTime ? Date.parse(stamp) : 0, cwd, isSeeded: false, delegationDepth: 0 };
  let seq = 0;
  const event = (type, data, surface = false) => {
    return { type, seq: seq++, time: options.desktopImportTime ? Date.parse(stamp) : 0, data, ...surface ? { surfaceOp: "append" } : {} };
  };
  let turn = 1;
  let sawAssistant = false;
  yield event("turn/start", { turn });
  let step = 1;
  let stepOpen = false;
  const pendingCalls = new Set;
  function* closeStep() {
    yield event("step/end", { turn, step });
    step++;
    stepOpen = false;
  }
  let index = 0;
  let foreignUpdates = 0;
  for (const message of messages) {
    if (crossHarness && index > 0 && message.role === "system") {
      foreignUpdates++;
      continue;
    }
    if (message.role === "user" && message.capsuleCompactionContext !== true && sawAssistant) {
      if (pendingCalls.size)
        throw new Error("User input interrupted an unresolved historical tool call");
      if (stepOpen)
        yield* closeStep();
      yield event("turn/end", { turn, reason: { kind: "completed" } });
      turn++;
      step = 1;
      sawAssistant = false;
      yield event("turn/start", { turn });
    }
    if (!stepOpen) {
      yield event("step/start", { turn, step });
      stepOpen = true;
    }
    if (index === 0 && crossHarness && message.role !== "system") {
      yield event("system/message", { turn, step, message: {
        id: identity2([sessionId, "target-system"]),
        role: "system",
        source: { kind: "system-prompt" },
        content: []
      } }, true);
    }
    const id = identity2([sessionId, index++]);
    let content = blocks(message.content);
    if (message.role === "system") {
      const sections = message.sections;
      if (sections)
        content = [...content, ...Object.values(sections).filter((value) => typeof value === "string").map((text) => ({ type: "text", text }))];
      if (content.length || index === 1)
        yield event("system/message", { turn, step, message: { id, role: "system", source: { kind: "system-prompt" }, content } }, true);
    } else if (message.role === "user") {
      yield event("user/message", { id, role: "user", source: { kind: message.capsuleCompactionContext === true ? "capsule.compaction-summary" : "user" }, content }, true);
    } else if (message.role === "assistant") {
      sawAssistant = true;
      const source = {
        kind: "model",
        provider: message.provider ?? model.provider ?? "import",
        model: message.model ?? model.modelId ?? model.model ?? "import"
      };
      const replayState = piReplayState(message, source);
      if (replayState)
        source.replayState = replayState;
      content = content.map((block) => {
        if (block.type === "text")
          return { type: "text", text: block.text };
        if (block.type === "thinking")
          return { type: "reasoning", text: block.thinking };
        if (block.type === "toolCall")
          return { type: "tool-call", id: block.id, name: block.name, arguments: JSON.stringify(block.arguments) };
        throw new Error(`Unsupported assistant block ${block.type}`);
      });
      yield event("assistant/message", { turn, step, stream: [], message: { id, role: "assistant", source, content } }, true);
      for (const block of content.filter((block) => block.type === "tool-call")) {
        pendingCalls.add(block.id);
        yield event("tool/call", { turn, step, callId: block.id, name: block.name, arguments: block.arguments });
      }
      if (pendingCalls.size === 0)
        yield* closeStep();
    } else if (message.role === "toolResult") {
      if (!pendingCalls.delete(message.toolCallId))
        throw new Error("Tool result has no matching historical call");
      yield event("tool/result", { turn, step, message: { id, role: "tool", source: { kind: "tool", callId: message.toolCallId }, toolCallId: message.toolCallId, isError: message.isError, content } }, true);
      if (pendingCalls.size === 0)
        yield* closeStep();
    } else
      throw new Error(`Unsupported message role ${message.role}`);
  }
  if (foreignUpdates)
    changes.push(`Retained ${foreignUpdates} source prompt updates in the source archive. DSH owns the receiving prompt history.`);
  if (pendingCalls.size)
    throw new Error("Historical tool calls remain unresolved");
  if (stepOpen)
    yield* closeStep();
  if (options.state?.todos !== null && options.state?.todos !== undefined) {
    yield event("todo/write", { todos: options.state.todos });
    changes.push("Current checkpoint todo state restored as a native DSH todo/write event.");
  }
  yield event("turn/end", { turn, reason: { kind: "completed" } });
  changes.push("Pi tool-call argument objects encoded as DSH JSON strings.", "Thinking text retained as reasoning blocks; available Pi native metadata projected into the DSH pi-ai v2 replay envelope for target-adapter validation.");
  return;
}

// src/harnesses/dsh/adapter.ts
var dshAdapter = {
  id: "dsh",
  dialect: harnessDialects.dsh,
  visibleMessages: desktopMessages,
  captureFiles: "single-log",
  admission: "segment",
  files: (home, includeSkipped) => bucketSessions(join27(home, "sessions"), "dsh", includeSkipped),
  discover: (...args) => inspectNativeLog("dsh", ...args),
  parse: ({ session, directory, leafId, runtime }) => captureWorkerSpool("dsh", session, directory, leafId, runtime),
  validateSegment: (bytes, continuation) => validateVersionedLog(bytes, 4, continuation),
  sourceId(first) {
    if (!first.id)
      throw new Error("Image has no native session header");
    return String(first.id);
  },
  caller: null,
  receiver: {
    newId: () => "session-" + randomUUID7(),
    useId: (id) => id,
    project: projectDsh,
    sessionPath: ({ cwd, sessionId }) => join27("state", projectKey(cwd), encodeId(sessionId), "session.v4.jsonl"),
    desktop: { kind: "plugin" }
  }
};

// src/harnesses/pi/adapter.ts
import { randomUUID as randomUUID8 } from "node:crypto";
import { join as join29 } from "node:path";

// src/pi-linear-spool.ts
import { closeSync as closeSync16, openSync as openSync16, unlinkSync as unlinkSync3 } from "node:fs";
import { join as join28 } from "node:path";

// lib/projection-pi.js
var COMPACTION_SUMMARY_PREFIX = `The conversation history before this point was compacted into the following summary:

<summary>
`;
var COMPACTION_SUMMARY_SUFFIX = `
</summary>`;
var BRANCH_SUMMARY_PREFIX = `The following is a summary of a branch that this conversation came back from:

<summary>
`;
var BRANCH_SUMMARY_SUFFIX = `</summary>`;
function bashExecutionToText(msg) {
  let text = `Ran \`${msg.command}\`
`;
  if (msg.output) {
    text += `\`\`\`
${msg.output}
\`\`\``;
  } else {
    text += "(no output)";
  }
  if (msg.cancelled) {
    text += `

(command cancelled)`;
  } else if (msg.exitCode !== null && msg.exitCode !== undefined && msg.exitCode !== 0) {
    text += `

Command exited with code ${msg.exitCode}`;
  }
  if (msg.truncated && msg.fullOutputPath) {
    text += `

[Output truncated. Full output: ${msg.fullOutputPath}]`;
  }
  return text;
}
function createBranchSummaryMessage(summary, fromId, timestamp) {
  return {
    role: "branchSummary",
    summary,
    fromId,
    timestamp: new Date(timestamp).getTime()
  };
}
function createCompactionSummaryMessage(summary, tokensBefore, timestamp) {
  return {
    role: "compactionSummary",
    summary,
    tokensBefore,
    timestamp: new Date(timestamp).getTime()
  };
}
function createCustomMessage(customType, content, display, details, timestamp) {
  return {
    role: "custom",
    customType,
    content,
    display,
    details,
    timestamp: new Date(timestamp).getTime()
  };
}
function convertToLlm(messages) {
  return messages.map((m) => {
    switch (m.role) {
      case "bashExecution":
        if (m.excludeFromContext) {
          return;
        }
        return {
          role: "user",
          content: [{ type: "text", text: bashExecutionToText(m) }],
          timestamp: m.timestamp
        };
      case "custom": {
        const content = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
        return {
          role: "user",
          content,
          timestamp: m.timestamp
        };
      }
      case "branchSummary":
        return {
          role: "user",
          content: [{ type: "text", text: BRANCH_SUMMARY_PREFIX + m.summary + BRANCH_SUMMARY_SUFFIX }],
          timestamp: m.timestamp
        };
      case "compactionSummary":
        return {
          role: "user",
          content: [
            { type: "text", text: COMPACTION_SUMMARY_PREFIX + m.summary + COMPACTION_SUMMARY_SUFFIX }
          ],
          timestamp: m.timestamp
        };
      case "system":
      case "user":
      case "assistant":
      case "toolResult":
        return m;
      default:
        const _exhaustiveCheck = m;
        return;
    }
  }).filter((m) => m !== undefined);
}
function sessionEntryToContextMessages(entry) {
  if (entry.type === "message") {
    const message = entry.message;
    if (message.role === "system" && message.content == null)
      return [{ ...message, content: "" }];
    if ((message.role === "user" || message.role === "assistant" || message.role === "toolResult") && message.content == null) {
      return [{ ...message, content: [] }];
    }
    return [message];
  }
  if (entry.type === "custom_message") {
    return [
      createCustomMessage(entry.customType, entry.content ?? [], entry.display, entry.details, entry.timestamp)
    ];
  }
  if (entry.type === "branch_summary" && entry.summary) {
    return [createBranchSummaryMessage(entry.summary, entry.fromId, entry.timestamp)];
  }
  if (entry.type === "compaction") {
    const summary = createCompactionSummaryMessage(entry.summary, entry.tokensBefore, entry.timestamp);
    return entry.systemMessage ? [entry.systemMessage, summary] : [summary];
  }
  return [];
}
function projectContextEntry(entry, edit) {
  const messages = sessionEntryToContextMessages(entry);
  if (!edit)
    return messages;
  const replacement = edit.replacement;
  if (replacement === null)
    return [];
  return messages.map((message) => {
    if (message.role !== "user" && message.role !== "assistant" && message.role !== "toolResult" && message.role !== "custom") {
      return message;
    }
    const content = (message.role === "assistant" || message.role === "toolResult") && typeof replacement.content === "string" ? [{ type: "text", text: replacement.content }] : replacement.content;
    return { ...message, content };
  });
}
function contentText(content, separator = `
`) {
  if (typeof content === "string")
    return content;
  return content.filter((block) => block.type === "text").map((block) => block.text).join(separator);
}
function getSystemMessageText(message) {
  const parts = [contentText(message.content)];
  for (const text of Object.values(message.sections ?? {})) {
    if (text !== null)
      parts.push(text);
  }
  return parts.filter((part) => part.length > 0).join(`

`);
}
function isSystemMessage(message) {
  return message.role === "system";
}
function getCurrentTools(messages) {
  const tools = new Map;
  for (const message of messages) {
    if (!isSystemMessage(message))
      continue;
    for (const tool of message.toolsRemoved ?? [])
      tools.delete(tool.name);
    for (const tool of message.toolsAdded ?? [])
      tools.set(tool.name, tool);
  }
  return [...tools.values()];
}
function getCurrentSystemMessage(messages) {
  const content = [];
  const sections = new Map;
  let timestamp;
  for (const message of messages) {
    if (!isSystemMessage(message))
      continue;
    timestamp ??= message.timestamp;
    const text = contentText(message.content);
    if (text.length > 0)
      content.push(text);
    for (const [name, value] of Object.entries(message.sections ?? {})) {
      if (value === null)
        sections.delete(name);
      else
        sections.set(name, value);
    }
  }
  const tools = getCurrentTools(messages);
  if (timestamp === undefined && tools.length === 0)
    return;
  return {
    role: "system",
    content: content.join(`

`),
    ...sections.size > 0 ? { sections: Object.fromEntries(sections) } : {},
    ...tools.length > 0 ? { toolsAdded: tools } : {},
    timestamp: timestamp ?? 0
  };
}
var harnessVersion = "1.5.2";

// src/pi-view.ts
import { writeFileSync as writeFileSync8 } from "node:fs";
var entryTypes = new Set([
  "message",
  "thinking_level_change",
  "model_change",
  "usage",
  "compaction",
  "branch_summary",
  "custom",
  "custom_message",
  "context_edit",
  "label",
  "session_info"
]);
var assistantFields = new Set([
  "role",
  "content",
  "api",
  "provider",
  "model",
  "responseModel",
  "responseId",
  "providerThinkingLevel",
  "thinkingLevel",
  "diagnostics",
  "usage",
  "stopReason",
  "deferred",
  "errorMessage",
  "rawStopReason",
  "endTurn",
  "timestamp",
  "durationMs"
]);
var usageFields = new Set(["type", "id", "parentId", "timestamp", "kind", "provider", "model", "usage", "note"]);
function inspectPiEntry(entry, extensions) {
  if (!entryTypes.has(entry.type))
    throw new Error("Unsupported Pi session entry type: " + String(entry.type));
  if (entry.type === "usage" && Object.keys(entry).some((key) => !usageFields.has(key)))
    recordExtension(extensions, "telemetry-event");
  if (entry.type !== "message")
    return;
  const msg = entry.message;
  if (msg?.role === "assistant") {
    if (Object.keys(msg).some((key) => !assistantFields.has(key)))
      recordExtension(extensions, "message-metadata");
    if (Array.isArray(msg.content) && msg.content.some((part) => part?.type === "toolCall" && (typeof part.id !== "string" || !part.id)))
      throw new Error("Pi tool call lacks a pairing id");
  }
  if (msg?.role === "toolResult" && (typeof msg.toolCallId !== "string" || !msg.toolCallId)) {
    throw new Error("Pi tool result lacks a pairing id");
  }
}
function piUserDisposition(source) {
  if (source.role === "compactionSummary" || source.role === "branchSummary" || source.role === "custom" && source.customType === "capsule.compaction-summary")
    return { capsuleCompactionContext: true };
  if (source.role === "custom" && !source.display)
    return { capsuleHostContext: true };
  return {};
}

class PiView {
  api;
  emit;
  system;
  lastConversation;
  model = {};
  thinkingLevel = "off";
  constructor(api, emit) {
    this.api = api;
    this.emit = emit;
  }
  observe(entry) {
    if (entry.type === "thinking_level_change")
      this.thinkingLevel = entry.thinkingLevel;
    else if (entry.type === "model_change")
      this.model = { provider: entry.provider, modelId: entry.modelId };
    else if (entry.type === "message" && entry.message.role === "assistant")
      this.model = { provider: entry.message.provider, modelId: entry.message.model };
  }
  project(entry, edit) {
    for (const original of this.api.projectContextEntry(entry, edit)) {
      if (["user", "assistant", "toolResult"].includes(original.role))
        this.lastConversation = original;
      for (const message of this.api.convertToLlm([original])) {
        if (message.role === "system") {
          this.system = this.api.getCurrentSystemMessage(this.system ? [this.system, message] : [message]);
          if (this.system)
            boundedJson(this.system, "Current system state");
        }
        this.emit(message, message.role === "user" ? piUserDisposition(original) : undefined);
      }
    }
  }
  finish(spool) {
    const last = this.lastConversation;
    if (last && (last.role !== "assistant" || last.content.some((block) => block.type === "toolCall")))
      throw new Error("Pi session is between turn checkpoints, retry after the turn completes");
    const header = { effectiveSystem: this.system ? this.api.getSystemMessageText(this.system) : "" };
    writeFileSync8(spool.headerPath, boundedJson(header, "View header"), { flag: "wx", mode: 384 });
    writeFileSync8(spool.modelPath, boundedJson({ ...this.model, thinkingLevel: this.thinkingLevel }, "Model state"), { flag: "wx", mode: 384 });
    spool.harnessVersion = this.api.harnessVersion;
    spool.notes.push("Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.");
  }
}

// src/pi-linear-spool.ts
var maxInput = 4 * 1024 * 1024;
var maxEntries = 8192;
var forwardTypes = new Set(["message", "custom_message", "branch_summary", "thinking_level_change", "model_change"]);
function captureLinearPi(path, directory) {
  const before = stamp(path);
  if (BigInt(before.size) > BigInt(maxInput))
    return;
  const nativePath = join28(directory, "native.jsonl");
  const native = openSync16(nativePath, "wx", 384);
  function* copy() {
    let bytes = 0;
    for (const chunk of fileBuffers(path)) {
      bytes += chunk.length;
      if (bytes > maxInput)
        throw new Error("Session changed during capture");
      writeAll(native, chunk);
      yield chunk;
    }
  }
  function linear() {
    const records = jsonLines(copy());
    try {
      const header = records.next().value;
      if (header?.type !== "session" || header.version !== 3)
        return false;
      const seen = new Set;
      let parent = null;
      for (const row of records) {
        if (!row || !forwardTypes.has(row.type) || row.parentId !== parent || typeof row.id !== "string" || !row.id || seen.has(row.id) || seen.size >= maxEntries)
          return false;
        seen.add(row.id);
        parent = row.id;
      }
      return true;
    } finally {
      records.return(undefined);
    }
  }
  let eligible;
  try {
    eligible = linear();
  } finally {
    closeSync16(native);
  }
  assertStamp(path, before);
  if (!eligible) {
    unlinkSync3(nativePath);
    return;
  }
  const spool = {
    version: 1,
    harness: "pi",
    harnessVersion: "",
    directory,
    nativePath,
    messagesPath: join28(directory, "messages.jsonl"),
    headerPath: join28(directory, "header.json"),
    modelPath: join28(directory, "model.json"),
    sourceStamp: before,
    notes: [],
    memory: {
      payload: "bounded-records",
      recordLimitBytes: MAX_SESSION_RECORD_BYTES,
      index: "bounded-linear",
      metadata: "bounded Pi ancestry identifiers"
    }
  };
  const output = openMessageOutput(spool);
  try {
    const view = new PiView(exports_projection_pi, output.emit);
    const records = rowsFromFile(nativePath);
    try {
      records.next();
      for (const row of records) {
        inspectPiEntry(row, spool);
        view.observe(row);
        view.project(row);
      }
    } finally {
      records.return(undefined);
    }
    view.finish(spool);
  } finally {
    output.close();
  }
  assertStamp(path, before);
  return spool;
}

// src/migration-state.ts
var MIGRATION_STATE_TYPE = "agent-go/migration-state/v1";
function todoList(value) {
  if (!Array.isArray(value))
    throw new Error("Migration todo state must be an array");
  const seen = new Set;
  return value.map((item) => {
    const todo = item;
    if (!todo || typeof todo !== "object" || typeof todo.content !== "string" || !todo.content.trim() || !["pending", "in_progress", "completed"].includes(String(todo.status)) || seen.has(todo.content)) {
      throw new Error("Invalid migration todo state");
    }
    seen.add(todo.content);
    return { content: todo.content, status: todo.status };
  });
}
function claudeTodoState(messages, native) {
  const state = { version: 1, todos: null };
  const receipts = new Map;
  if (native)
    for (const row of native()) {
      const result = row.toolUseResult;
      const msg = row.message;
      if (row.type !== "user" || row.isSidechain || !result || typeof result !== "object" || !result.task && !result.taskId || !Array.isArray(msg?.content))
        continue;
      const blocks = msg.content;
      if (blocks.length === 1 && blocks[0].type === "tool_result" && typeof blocks[0].tool_use_id === "string" && !blocks[0].is_error)
        receipts.set(blocks[0].tool_use_id, result);
    }
  const tasks = new Map;
  const pending = new Map;
  let taskList = false;
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === "toolCall" && typeof block.id === "string" && typeof block.name === "string" && ["TodoWrite", "TaskCreate", "TaskUpdate"].includes(block.name))
          pending.set(block.id, { name: block.name, args: block.arguments });
      }
    } else if (message.role === "toolResult" && typeof message.toolCallId === "string") {
      const id = message.toolCallId, call = pending.get(id);
      pending.delete(id);
      if (!call || message.isError)
        continue;
      const result = receipts.get(id);
      if (call.name === "TodoWrite") {
        state.todos = todoList(call.args.todos);
        taskList = false;
      } else if (call.name === "TaskCreate") {
        const task = result?.task;
        if (task && typeof task.id === "string" && typeof task.subject === "string" && task.subject === call.args.subject) {
          tasks.set(task.id, { content: task.subject, status: "pending" });
          taskList = true;
        }
      } else if (result?.success === true && typeof result.taskId === "string" && result.taskId === call.args.taskId) {
        const current = tasks.get(result.taskId);
        if (!current || !Array.isArray(result.updatedFields))
          continue;
        if (result.updatedFields.includes("subject") && typeof call.args.subject === "string")
          current.content = call.args.subject;
        const change = result.statusChange;
        if (result.updatedFields.includes("status") && change?.to === call.args.status) {
          if (change?.to === "deleted")
            tasks.delete(result.taskId);
          else if (change && ["pending", "in_progress", "completed"].includes(String(change.to)))
            current.status = change.to;
        }
        taskList = true;
      }
    }
  }
  if (taskList)
    state.todos = [...tasks].map(([id, task]) => ({ content: "#" + id + " " + task.content, status: task.status }));
  return state;
}
function foldMigrationState(rows, harness, leafId) {
  const state = { version: 1, todos: null };
  if (harness !== "pi" && harness !== "dsh")
    return state;
  if (harness === "dsh") {
    for (const row of rows()) {
      if (row.type === "turn/start")
        state.todos = null;
      if (row.type === "todo/write")
        state.todos = todoList(row.data.todos);
    }
    return state;
  }
  const parents = new Map;
  let last;
  for (const row of rows())
    if (typeof row.id === "string" && row.type !== "session") {
      parents.set(row.id, typeof row.parentId === "string" ? row.parentId : null);
      last = row.id;
    }
  const selected = new Set;
  let current = leafId ?? last;
  while (current) {
    if (selected.has(current))
      throw new Error("Migration state branch contains a parent cycle");
    selected.add(current);
    current = parents.get(current) ?? undefined;
  }
  for (const row of rows())
    if (row.type === "custom" && row.customType === MIGRATION_STATE_TYPE && selected.has(String(row.id))) {
      const value = row.data;
      if (value?.version !== 1)
        throw new Error("Unsupported migration state version");
      state.todos = value.todos === null ? null : todoList(value.todos);
    }
  return state;
}

// src/harnesses/pi/project.ts
var emptyUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
function* projectPi({ messages, model, cwd, sessionId, changes, options, crossHarness }) {
  const stamp = options.desktopImportTime ?? "2000-01-01T00:00:00.000Z";
  yield { type: "session", version: 3, id: sessionId, timestamp: stamp, cwd };
  let parentId = null;
  let index = 0, name = "";
  for (const message of messages) {
    const content = blocks(message.content);
    const next = { ...message, content, timestamp: message.timestamp ?? 0 };
    if (message.role === "assistant") {
      Object.assign(next, { usage: message.usage ?? emptyUsage, stopReason: message.stopReason ?? "stop", api: message.api ?? "openai-completions", provider: message.provider ?? model.provider ?? "import", model: message.model ?? model.modelId ?? model.model ?? "import" });
    }
    const id = identity2([sessionId, index++]);
    const summary = message.role === "user" && message.capsuleCompactionContext === true;
    if (summary)
      yield { type: "custom_message", id, parentId, timestamp: stamp, customType: "capsule.compaction-summary", display: false, content };
    else
      yield { type: "message", id, parentId, timestamp: stamp, message: next };
    parentId = id;
    if (crossHarness && !summary && !name && message.role === "user" && (name = sessionTitle(message.content))) {
      const infoId = identity2([sessionId, "name"]);
      yield { type: "session_info", id: infoId, parentId, timestamp: stamp, name };
      parentId = infoId;
    }
  }
  if (options.state?.todos !== null && options.state?.todos !== undefined) {
    yield {
      type: "custom",
      id: identity2([sessionId, MIGRATION_STATE_TYPE]),
      parentId,
      timestamp: stamp,
      customType: MIGRATION_STATE_TYPE,
      data: options.state
    };
    changes.push("Current checkpoint todo state retained in a Pi custom entry and environment handoff.");
  }
}

// src/harnesses/pi/adapter.ts
var piAdapter = {
  id: "pi",
  dialect: harnessDialects.pi,
  visibleMessages: desktopMessages,
  captureFiles: "single-log",
  admission: "segment",
  files: (home) => bucketSessions(join29(home, "sessions"), "pi"),
  discover: (...args) => inspectNativeLog("pi", ...args),
  parse({ session, directory, leafId, runtime }) {
    if (!runtime && !leafId && !session.endsWith(".zstd")) {
      const spool = captureLinearPi(session, directory);
      if (spool)
        return spool;
    }
    return captureWorkerSpool("pi", session, directory, leafId, runtime);
  },
  validateSegment: (bytes, continuation) => validateVersionedLog(bytes, 3, continuation),
  sourceId(first) {
    if (!first.id)
      throw new Error("Image has no native session header");
    return String(first.id);
  },
  caller: null,
  receiver: {
    newId: randomUUID8,
    useId: (id) => id,
    project: projectPi,
    sessionPath: ({ sessionId }) => join29("state", encodeId(sessionId) + ".jsonl"),
    desktop: { kind: "file", path: ({ cwd, sessionId, timestamp }) => join29("sessions", "--" + cwd.replace(/^[/\\]/, "").replace(/[/\\:]/g, "-") + "--", timestamp.replace(/[:.]/g, "-") + "_" + sessionId + ".jsonl") }
  }
};

// src/harnesses/registry.ts
var adapters = { pi: piAdapter, dsh: dshAdapter, codex: codexAdapter, claude: claudeAdapter, antigravity: antigravityAdapter };
function getHarnessAdapter(host) {
  if (!isHarness2(host))
    throw new Error("Unknown source harness");
  return adapters[host];
}
function getReceiver(host) {
  requireReceiver2(host);
  return adapters[host].receiver;
}

// src/external-services.ts
import { closeSync as closeSync17, constants as constants5, fstatSync as fstatSync11, openSync as openSync17, readSync as readSync11 } from "node:fs";
import { join as join30 } from "node:path";
var word = (value) => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9.:-]{0,79}$/.test(value) && scrubText(value).count === 0;
var object4 = (value) => !!value && typeof value === "object" && !Array.isArray(value);
var zone = (value) => {
  if (typeof value !== "string" || value.length > 80)
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
var limit2 = 64 * 1024;
function readConfig(path) {
  const fd = openSync17(path, constants5.O_RDONLY | constants5.O_NOFOLLOW | constants5.O_NONBLOCK);
  try {
    const state = fstatSync11(fd);
    if (!state.isFile() || state.size > limit2)
      throw new Error("Expected a regular service configuration under 64 KiB");
    const data = Buffer.alloc(limit2 + 1);
    let offset = 0;
    while (offset < data.length) {
      const bytes = readSync11(fd, data, offset, data.length - offset, null);
      if (!bytes)
        break;
      offset += bytes;
    }
    if (offset > limit2)
      throw new Error("Service configuration exceeds 64 KiB");
    return JSON.parse(data.toString("utf8", 0, offset));
  } finally {
    closeSync17(fd);
  }
}
function validateExternalServices(value) {
  if (!Array.isArray(value) || value.length > 32)
    throw new Error("Invalid external service list");
  const names = new Set;
  return value.map((item) => {
    if (!object4(item) || Object.keys(item).sort().join(",") !== "accountScope,id,scopes,timeZone" || !word(item.id) || names.has(String(item.id)) || !word(item.accountScope) || !zone(item.timeZone) || !Array.isArray(item.scopes) || !item.scopes.length || item.scopes.length > 32 || !item.scopes.every(word) || new Set(item.scopes).size !== item.scopes.length)
      throw new Error("Invalid external service declaration");
    names.add(String(item.id));
    return {
      id: String(item.id),
      accountScope: String(item.accountScope),
      scopes: [...item.scopes].sort(),
      timeZone: item.timeZone
    };
  });
}
function captureExternalServices(workspace) {
  let config;
  for (const name of [".capsule-services.json", ".agentgo-services.json"]) {
    try {
      const path = join30(workspace, name);
      if (isExternalConfigLink(workspace, path))
        continue;
      config = readConfig(path);
      break;
    } catch (error) {
      if (error.code === "ENOENT")
        continue;
      throw error;
    }
  }
  if (config === undefined)
    return;
  if (!object4(config) || config.version !== 1 || Object.keys(config).sort().join(",") !== "services,version")
    throw new Error("Unsupported external service manifest");
  return validateExternalServices(config.services);
}
async function readCapability(response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Service denied capability preflight (HTTP " + response.status + ")");
  }
  const reader = response.body.getReader(), parts = [];
  let size = 0;
  try {
    for (;; ) {
      const { done, value } = await reader.read();
      if (done)
        break;
      size += value.length;
      if (size > limit2) {
        await reader.cancel();
        throw new Error("Capability document exceeds 64 KiB");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = JSON.parse(Buffer.concat(parts, size).toString("utf8"));
  if (!object4(body))
    throw new Error("Invalid capability document");
  return body;
}
async function preflightExternal(store, selector, bindingsFile) {
  const image = store.resolve(selector);
  const declared = validateExternalServices(store.image(image).externalServices ?? []);
  const cfg = readConfig(bindingsFile);
  if (!object4(cfg) || cfg.version !== 1 || !object4(cfg.bindings))
    throw new Error("Expected receiver service bindings v1");
  const checked = [];
  for (const service of declared) {
    const binding = Object.hasOwn(cfg.bindings, service.id) ? cfg.bindings[service.id] : undefined;
    if (!object4(binding) || typeof binding.url !== "string" || typeof binding.tokenEnv !== "string" || !/^[A-Z_][A-Z_0-9]*$/.test(binding.tokenEnv))
      throw new Error("Missing receiver binding for " + service.id);
    const url = new URL(binding.url);
    if (url.username || url.password || url.hash || url.search || url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname)))
      throw new Error("Receiver binding requires HTTPS or loopback HTTP");
    const token = process.env[binding.tokenEnv];
    if (!token || /[\r\n]/.test(token))
      throw new Error("Missing receiver credential for " + service.id);
    const base = url.href.replace(/\/?$/, "/");
    let response = await fetch(new URL(".well-known/capsule-capabilities", base), {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
    if (response.status === 404) {
      await response.body?.cancel();
      response = await fetch(new URL(".well-known/agent-go-capabilities", base), {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(5000)
      });
    }
    const claim = await readCapability(response);
    if (claim.version !== 1 || claim.id !== service.id || claim.accountScope !== service.accountScope || !zone(claim.timeZone) || !Array.isArray(claim.scopes) || !service.scopes.every((scope) => claim.scopes.includes(scope)))
      throw new Error("Receiver capability or account scope mismatch for " + service.id);
    checked.push({
      id: service.id,
      accountScope: service.accountScope,
      scopes: service.scopes,
      sourceTimeZone: service.timeZone,
      receiverTimeZone: claim.timeZone,
      timeZoneChanged: service.timeZone !== claim.timeZone
    });
  }
  return { image, services: checked };
}

// src/distribution.ts
import { closeSync as closeSync19, existsSync as existsSync8, linkSync as linkSync3, mkdirSync as mkdirSync7, openSync as openSync19, readSync as readSync13, statSync as statSync8 } from "node:fs";
import { dirname as dirname11, join as join32 } from "node:path";

// src/policy.ts
import { createHash as createHash14 } from "node:crypto";
import { constants as constants6, closeSync as closeSync18, existsSync as existsSync7, fstatSync as fstatSync12, lstatSync as lstatSync6, openSync as openSync18, readSync as readSync12, readdirSync as readdirSync4, readlinkSync as readlinkSync2, realpathSync as realpathSync10 } from "node:fs";
import { isAbsolute as isAbsolute6, join as join31, posix, resolve as resolve12 } from "node:path";
var actions = new Set(["keep", "rebuild", "reference", "omit"]);
var credential = /\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;
function policyPath(path) {
  if (!path || path.includes("\x00") || path.includes("\\") || isAbsolute6(path) || /^[A-Za-z]:/.test(path))
    throw new Error("Policy paths must be relative POSIX paths");
  const normalized = posix.normalize(path);
  if (normalized === ".." || normalized.startsWith("../") || normalized.startsWith("/"))
    throw new Error("Policy path escapes workspace");
  return normalized.replace(/^\.\//, "");
}
function policyFile(root, path) {
  const local = policyPath(path);
  const boundary = realpathSync10(root);
  let current = boundary;
  for (const component of local.split("/")) {
    if (component === ".")
      continue;
    current = join31(current, component);
    if (existsSync7(current)) {
      current = realpathSync10(current);
      if (!inside(boundary, current))
        throw new Error("Policy path escapes workspace");
    }
  }
  return current;
}
function glob(pattern) {
  const rooted = pattern.startsWith("/") || pattern.includes("/");
  const clean = pattern.replace(/^\//, "").replace(/\/$/, "");
  if (!clean || clean.includes("\\") || clean.split("/").includes(".."))
    throw new Error(`Invalid policy pattern ${pattern}`);
  let expression = "";
  for (let index = 0;index < clean.length; index++) {
    const char = clean[index];
    if (char === "*" && clean[index + 1] === "*") {
      index++;
      if (clean[index + 1] === "/") {
        expression += "(?:.*/)?";
        index++;
      } else
        expression += ".*";
    } else if (char === "*")
      expression += "[^/]*";
    else if (char === "?")
      expression += "[^/]";
    else
      expression += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`${rooted ? "^" : "(?:^|/)"}${expression}(?:/.*)?$`);
}
function validateRule(value) {
  if (!value || typeof value !== "object")
    throw new Error("Policy rule must be an object");
  const rule = value;
  if (typeof rule.pattern !== "string" || !actions.has(rule.action))
    throw new Error("Policy rule needs pattern and keep/rebuild/reference/omit action");
  glob(rule.pattern);
  if (rule.reason !== undefined && typeof rule.reason !== "string")
    throw new Error("Policy reason must be text");
  if (credential.test(JSON.stringify(rule)))
    throw new Error("Policy declarations cannot embed credentials");
  if (rule.action === "rebuild") {
    const rebuild = rule.rebuild;
    if (!rebuild || typeof rebuild.id !== "string" || !/^[A-Za-z0-9._-]+$/.test(rebuild.id) || !Array.isArray(rebuild.argv) || !rebuild.argv.length || rebuild.argv.some((part) => typeof part !== "string" || !part || part.includes("\x00")) || !Array.isArray(rebuild.locks) || !rebuild.locks.length || !Array.isArray(rebuild.outputs) || !rebuild.outputs.length) {
      throw new Error("Rebuild rules need id, argv, nonempty locks and outputs");
    }
    policyPath(rebuild.cwd ?? ".");
    for (const item of [...rebuild.locks, ...rebuild.outputs]) {
      if (!item || typeof item.path !== "string")
        throw new Error("Rebuild fingerprints need a path");
      policyPath(item.path);
      if (item.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(item.sha256))
        throw new Error("Invalid expected SHA-256");
    }
  }
  if (rule.action === "reference") {
    const reference = rule.reference;
    if (!reference || !["error", "defer"].includes(reference.missing))
      throw new Error("Reference rules need an explicit missing policy");
    if (reference.sha256 !== undefined && !/^[a-f0-9]{64}$/.test(reference.sha256))
      throw new Error("Invalid reference SHA-256");
    if (reference.bytes !== undefined && (!Number.isSafeInteger(reference.bytes) || reference.bytes < 0))
      throw new Error("Invalid reference byte count");
    if (reference.source !== undefined && typeof reference.source !== "string")
      throw new Error("Reference source must be text");
    if (reference.source?.includes("://")) {
      const url = new URL(reference.source);
      if (url.username || url.password)
        throw new Error("Reference URLs cannot contain credentials");
    }
  }
  return rule;
}

class WorkspacePolicy {
  root;
  rules = [];
  sources = [];
  constructor(root) {
    this.root = root;
  }
  add(rule, source) {
    this.rules.push({ rule: validateRule(rule), source, matches: glob(rule.pattern) });
  }
  hasKeepDescendant(path, afterIndex = -1) {
    return this.rules.some(({ rule }, index) => {
      if (index <= afterIndex)
        return false;
      if (rule.action !== "keep")
        return false;
      const prefix = rule.pattern.replace(/^\//, "").split(/[?*]/, 1)[0];
      return !prefix || prefix.startsWith(`${path}/`);
    });
  }
  requiresTraversal(path) {
    return this.rules.some(({ rule }) => {
      if (rule.action === "omit")
        return false;
      const prefix = rule.pattern.replace(/^\//, "").split(/[?*]/, 1)[0];
      return !prefix || prefix.startsWith(`${path}/`);
    });
  }
  decide(path, kind, defaultExcludedReason) {
    const local = policyPath(path);
    const selected = this.rules.filter((item) => item.matches.test(local)).at(-1);
    const protectedPath = defaultExcludedReason === "credential-file" || local.split("/").includes(".git");
    if (selected && protectedPath && selected.rule.action !== "omit")
      throw new Error(`Policy cannot include protected path ${local}`);
    if (selected) {
      if (kind === "directory" && selected.rule.action !== "keep" && this.hasKeepDescendant(local, this.rules.indexOf(selected))) {
        throw new Error(`Policy directory ${local} conflicts with a nested keep rule; keep the parent and classify its children explicitly`);
      }
      return {
        path: local,
        kind,
        action: selected.rule.action,
        source: selected.source,
        reason: selected.rule.reason ?? "explicit policy rule",
        explicit: true,
        ...selected.rule.rebuild ? { rebuild: selected.rule.rebuild } : {},
        ...selected.rule.reference ? { reference: selected.rule.reference } : {}
      };
    }
    const container = kind === "directory" && !protectedPath && this.requiresTraversal(local);
    return {
      path: local,
      kind,
      action: defaultExcludedReason && !container ? "omit" : "keep",
      source: { file: "built-in", rule: 0, pattern: container ? "explicit-policy-parent" : "*" },
      reason: container ? "parent of an explicit policy path" : defaultExcludedReason ?? "selected workspace state",
      explicit: false
    };
  }
}
function readPolicyInput(path) {
  const descriptor = openSync18(path, constants6.O_RDONLY | constants6.O_NOFOLLOW | constants6.O_NONBLOCK);
  try {
    const before = fstatSync12(descriptor, { bigint: true });
    if (!before.isFile() || before.size > 1024n * 1024n)
      throw new Error("Policy input exceeds 1MiB or is not a regular file");
    const buffer = Buffer.alloc(Number(before.size) + 1);
    let offset = 0;
    let count = 0;
    while (offset < buffer.length && (count = readSync12(descriptor, buffer, offset, buffer.length - offset, null)))
      offset += count;
    const after = fstatSync12(descriptor, { bigint: true });
    const current = lstatSync6(path, { bigint: true });
    if (before.size !== BigInt(offset) || before.size !== after.size || before.ino !== current.ino || before.dev !== current.dev || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
      throw new Error("Policy configuration changed during capture");
    return buffer.subarray(0, offset);
  } finally {
    closeSync18(descriptor);
  }
}
function loadPolicy(root) {
  const policy = new WorkspacePolicy(resolve12(root));
  for (const ignoreName of [".agentgoignore", ".capsuleignore"]) {
    const ignore = join31(policy.root, ignoreName);
    if (isExternalConfigLink(policy.root, ignore) || !existsSync7(ignore))
      continue;
    const bytes = readPolicyInput(ignore);
    policy.sources.push({ path: ignoreName, sha256: createHash14("sha256").update(bytes).digest("hex") });
    bytes.toString("utf8").split(/\r?\n/).forEach((line, index) => {
      const value = line.trim();
      if (!value || value.startsWith("#"))
        return;
      const keep = value.startsWith("!");
      const pattern = keep ? value.slice(1) : value;
      policy.add({ pattern, action: keep ? "keep" : "omit" }, { file: ignoreName, rule: index + 1, pattern });
    });
  }
  for (const configName of [".agentgo-policy.json", ".capsule-policy.json"]) {
    const configuration = join31(policy.root, configName);
    if (isExternalConfigLink(policy.root, configuration) || !existsSync7(configuration))
      continue;
    const bytes = readPolicyInput(configuration);
    const parsed = JSON.parse(bytes.toString("utf8"));
    if (parsed.version !== 1 || !Array.isArray(parsed.rules))
      throw new Error("Expected policy version 1 and rules array");
    policy.sources.push({ path: configName, sha256: createHash14("sha256").update(bytes).digest("hex") });
    parsed.rules.forEach((rule, index) => policy.add(rule, { file: configName, rule: index + 1, pattern: rule.pattern }));
  }
  return policy;
}
function fingerprintFile(path) {
  const descriptor = openSync18(path, constants6.O_RDONLY | constants6.O_NOFOLLOW | constants6.O_NONBLOCK);
  try {
    const before = fstatSync12(descriptor, { bigint: true });
    if (!before.isFile())
      throw new Error("Policy fingerprints require regular files");
    const hash = createHash14("sha256");
    const buffer = Buffer.allocUnsafe(256 * 1024);
    let count;
    while (count = readSync12(descriptor, buffer, 0, buffer.length, null))
      hash.update(buffer.subarray(0, count));
    const after = fstatSync12(descriptor, { bigint: true });
    const pathState = lstatSync6(path, { bigint: true });
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs || after.ino !== pathState.ino || after.dev !== pathState.dev)
      throw new Error("Policy source changed while fingerprinting");
    return { sha256: hash.digest("hex"), bytes: Number(before.size) };
  } finally {
    closeSync18(descriptor);
  }
}
function pathAllocation(root, path, validateLinks = true, known, prune) {
  const local = policyPath(path);
  const allocation = known?.get(local);
  if (allocation)
    return allocation;
  const parent = policyFile(root, posix.dirname(local));
  const absolute = join31(parent, posix.basename(local));
  const state = lstatSync6(absolute);
  if (state.isSymbolicLink()) {
    if (validateLinks)
      assertContainedLink(root, absolute, readlinkSync2(absolute));
    return { logicalBytes: 0, physicalBytes: 0, files: 0 };
  }
  if (state.isDirectory()) {
    if (prune?.(local))
      return { logicalBytes: 0, physicalBytes: 0, files: 0, allocationIncomplete: true };
    try {
      return readdirSync4(absolute).reduce((total, name) => {
        const child = pathAllocation(root, posix.join(path, name), validateLinks, known, prune);
        return {
          logicalBytes: total.logicalBytes + child.logicalBytes,
          physicalBytes: total.physicalBytes + child.physicalBytes,
          files: total.files + child.files,
          ...total.allocationIncomplete || child.allocationIncomplete ? { allocationIncomplete: true } : {}
        };
      }, { logicalBytes: 0, physicalBytes: 0, files: 0 });
    } catch (error) {
      if (validateLinks || !["EACCES", "EPERM"].includes(error.code ?? ""))
        throw error;
      return { logicalBytes: 0, physicalBytes: 0, files: 0, allocationIncomplete: true };
    }
  }
  return { logicalBytes: state.isFile() ? state.size : 0, physicalBytes: state.blocks * 512, files: state.isFile() ? 1 : 0 };
}
function capturedFingerprint(root, item) {
  const actual = fingerprintFile(policyFile(root, item.path));
  if (item.sha256 && item.sha256 !== actual.sha256)
    throw new Error(`Declared fingerprint differs for ${item.path}`);
  return { path: policyPath(item.path), ...actual };
}
function createPolicyManifest(root, decisions, policy = loadPolicy(root), known) {
  const manifest = { kind: "policy-manifest", version: 1, sources: policy.sources, entries: [], rebuilds: [] };
  const contracts = new Map;
  for (const decision of decisions) {
    const allocation = pathAllocation(root, decision.path, decision.action !== "omit", known);
    const entry = { path: decision.path, kind: decision.kind, action: decision.action, source: decision.source, reason: decision.reason, ...allocation };
    if (decision.action === "rebuild") {
      if (decision.kind !== "file" && decision.kind !== "directory")
        throw new Error("Rebuild paths must be regular files or directories");
      const declared = decision.rebuild;
      const contract = {
        id: declared.id,
        argv: declared.argv,
        cwd: policyPath(declared.cwd ?? "."),
        paths: [decision.path],
        locks: declared.locks.map((item) => capturedFingerprint(root, item)),
        outputs: declared.outputs.map((item) => capturedFingerprint(root, item))
      };
      const previous = contracts.get(contract.id);
      if (previous) {
        if (JSON.stringify({ ...previous, paths: [] }) !== JSON.stringify({ ...contract, paths: [] }))
          throw new Error(`Conflicting rebuild id ${contract.id}`);
        previous.paths.push(decision.path);
      } else
        contracts.set(contract.id, contract);
      entry.rebuild = { id: contract.id };
    }
    if (decision.action === "reference") {
      if (decision.kind !== "file")
        throw new Error(`Reference policy needs a regular file ${decision.path}`);
      const actual = fingerprintFile(policyFile(root, decision.path));
      const declared = decision.reference;
      if (declared.sha256 && declared.sha256 !== actual.sha256 || declared.bytes !== undefined && declared.bytes !== actual.bytes)
        throw new Error(`Reference fingerprint differs for ${decision.path}`);
      entry.reference = { ...declared, expectedPath: decision.path, ...actual };
    }
    if (decision.reason === "external-symlink" && !decision.explicit)
      (manifest.skippedExternalSymlinks ??= []).push(entry.path);
    manifest.entries.push(entry);
  }
  manifest.rebuilds = [...contracts.values()];
  return validatePolicyManifest(manifest);
}
function verifyReference(root, entry) {
  if (!entry.reference)
    throw new Error("Expected a reference entry");
  const path = policyFile(root, entry.reference.expectedPath);
  if (!existsSync7(path)) {
    if (entry.reference.missing === "error")
      throw new Error(`Required reference is missing ${entry.path}`);
    return { path: entry.path, status: "deferred" };
  }
  const actual = fingerprintFile(path);
  if (actual.sha256 !== entry.reference.sha256 || actual.bytes !== entry.reference.bytes)
    throw new Error(`Reference content differs ${entry.path}`);
  return { path: entry.path, status: "verified" };
}
function validatePolicyManifest(value) {
  const manifest = value;
  if (!manifest || manifest.kind !== "policy-manifest" || manifest.version !== 1 || !Array.isArray(manifest.sources) || !Array.isArray(manifest.entries) || !Array.isArray(manifest.rebuilds))
    throw new Error("Unsupported policy manifest");
  if (manifest.skippedExternalSymlinks !== undefined) {
    if (!Array.isArray(manifest.skippedExternalSymlinks))
      throw new Error("Invalid skipped external symlink list");
    for (const path of manifest.skippedExternalSymlinks)
      policyPath(path);
  }
  for (const source of manifest.sources) {
    policyPath(source.path);
    if (!/^[a-f0-9]{64}$/.test(source.sha256))
      throw new Error("Invalid policy source hash");
  }
  const paths = new Set;
  for (const entry of manifest.entries) {
    const path = policyPath(entry.path);
    if (path === "." || paths.has(path) || !actions.has(entry.action) || !["file", "directory", "link", "special"].includes(entry.kind))
      throw new Error("Invalid policy manifest entry");
    paths.add(path);
    if (![entry.logicalBytes, entry.physicalBytes, entry.files].every((number) => Number.isSafeInteger(number) && number >= 0))
      throw new Error("Invalid policy allocation");
    if (entry.reference) {
      if (entry.action !== "reference" || entry.kind !== "file" || policyPath(entry.reference.expectedPath) !== path || !/^[a-f0-9]{64}$/.test(entry.reference.sha256) || !Number.isSafeInteger(entry.reference.bytes) || entry.reference.bytes < 0 || !["error", "defer"].includes(entry.reference.missing))
        throw new Error("Invalid reference manifest");
    }
  }
  const ids = new Set;
  for (const contract of manifest.rebuilds) {
    if (!Array.isArray(contract.paths) || !contract.paths.length || ids.has(contract.id))
      throw new Error("Invalid rebuild contract identity");
    ids.add(contract.id);
    validateRule({ pattern: contract.paths[0], action: "rebuild", rebuild: contract });
    for (const path of contract.paths) {
      if (policyPath(path) === "." || !manifest.entries.some((entry) => entry.path === path && entry.action === "rebuild" && entry.rebuild?.id === contract.id))
        throw new Error("Rebuild path lacks a matching decision");
    }
    for (const fingerprint of [...contract.locks, ...contract.outputs]) {
      if (!/^[a-f0-9]{64}$/.test(fingerprint.sha256) || !Number.isSafeInteger(fingerprint.bytes) || fingerprint.bytes < 0)
        throw new Error("Rebuild fingerprints require captured hash and size");
    }
    for (const lock of contract.locks) {
      if (contract.paths.some((path) => lock.path === path || lock.path.startsWith(`${path}/`)))
        throw new Error("Rebuild locks must be kept outside omitted rebuild paths");
    }
    for (const output of contract.outputs) {
      if (!contract.paths.some((path) => output.path === path || output.path.startsWith(`${path}/`)))
        throw new Error("Rebuild output must belong to a declared rebuild path");
    }
  }
  for (const entry of manifest.entries) {
    if (entry.action === "rebuild" && (!entry.rebuild || !ids.has(entry.rebuild.id)))
      throw new Error("Rebuild decision has no contract");
    if (entry.action === "reference" && !entry.reference)
      throw new Error("Reference decision has no fingerprint");
  }
  return manifest;
}

// src/json-admission.ts
function validateNativeStream(bytes, harness, continuation = false) {
  getHarnessAdapter(harness).validateSegment(bytes, continuation);
}

// src/distribution.ts
function assertDistributionRef(name) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name) || /^[a-f0-9]{64}$/.test(name) || /\.(?:lock|tmp)$/i.test(name))
    throw new Error("Invalid distribution ref");
}
function incomingStore(target, root) {
  assertHash(root);
  return new Store(join32(target.root, "incoming", root));
}
function hasVerified(store, id) {
  try {
    store.verifiedPath(id);
    return true;
  } catch (error) {
    if (error.code === "ENOENT")
      return false;
    throw error;
  }
}
function record3(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function validateLinks(links) {
  for (const [path, target] of links) {
    const components = path.split("/").slice(0, -1);
    let pending = target.split("/");
    let expansions = 0;
    while (pending.length) {
      const component = pending.shift();
      if (!component || component === ".")
        continue;
      if (component === "..") {
        if (!components.length)
          throw new Error("Symbolic link escapes tree");
        components.pop();
        continue;
      }
      components.push(component);
      const nested = links.get(components.join("/"));
      if (nested !== undefined) {
        if (++expansions > 40)
          throw new Error("Cyclic or excessively nested symbolic link");
        components.pop();
        pending = nested.split("/").concat(pending);
      }
    }
  }
}
function examine(store, root, seal) {
  assertHash(root);
  const parent = seal ? store.image(root).parent : undefined;
  const base = parent ? seal?.graph(parent) : undefined;
  const roles = new Map;
  const objects = new Set;
  const checked = new Set;
  const images = new Set;
  function known(role, id) {
    return roles.get(role)?.get(id) ?? seal?.role(base?.root, role, id);
  }
  function remember(role, id, value = "") {
    let group = roles.get(role);
    if (!group)
      roles.set(role, group = new Map);
    group.set(id, value);
  }
  function add(id) {
    if (!base?.has(id))
      objects.add(id);
  }
  const verified = (id) => {
    assertHash(id);
    if (checked.has(id) || base?.has(id))
      return;
    store.verify(id);
    checked.add(id);
    objects.add(id);
  };
  const json = (id) => {
    assertHash(id);
    if (statSync8(store.objectPath(id)).size > MAX_SESSION_RECORD_BYTES)
      throw new Error("Distribution JSON object exceeds 64 MiB");
    add(id);
    return store.json(id);
  };
  const view = (id, inherited) => {
    if (inherited ? inherited.has(id) || roles.get("view")?.has(id) : known("view", id) !== undefined)
      return;
    verified(id);
    validateViewStream(fileBuffers(store.objectPath(id)));
    remember("view", id);
  };
  const plane = (tree, workspace) => {
    const planeRole = workspace ? "workspace" : "plane";
    if (known(planeRole, tree) !== undefined)
      return;
    const links = new Map;
    let entries = 0;
    const walk = (id, parent, depth) => {
      if (depth > 256)
        throw new Error("Tree exceeds distribution depth limit");
      const saved = known("tree", id);
      if (saved !== undefined) {
        const summary = JSON.parse(saved);
        if (depth + summary.depth > 256)
          throw new Error("Tree exceeds distribution depth limit");
        if (!parent && workspace && summary.git)
          throw new Error("Git metadata belongs in the separate Git plane");
        entries += summary.count;
        if (entries > 1e6)
          throw new Error("Tree exceeds distribution entry limit");
        for (const [path, target] of summary.links)
          links.set(parent ? parent + "/" + path : path, target);
        return summary;
      }
      const node = json(id);
      if (node?.kind !== "tree" || !Array.isArray(node.entries))
        throw new Error("Invalid tree");
      if (node.mode !== undefined && (!Number.isInteger(node.mode) || node.mode < 0 || node.mode > 511))
        throw new Error("Invalid directory mode");
      const names = new Set;
      const summary = { count: node.entries.length, depth: 0, git: false, links: [] };
      for (const entry of node.entries) {
        if (++entries > 1e6)
          throw new Error("Tree exceeds distribution entry limit");
        assertName(entry.name);
        if (names.has(entry.name))
          throw new Error("Duplicate tree entry");
        names.add(entry.name);
        if (entry.name.toLowerCase() === ".git") {
          summary.git = true;
          if (workspace && !parent)
            throw new Error("Git metadata belongs in the separate Git plane");
        }
        const path = parent ? parent + "/" + entry.name : entry.name;
        if (entry.kind === "tree") {
          const child = walk(entry.id, path, depth + 1);
          summary.count += child.count;
          summary.depth = Math.max(summary.depth, child.depth + 1);
          if (child.overflow || summary.links.length + child.links.length > 1024)
            summary.overflow = true;
          if (!summary.overflow)
            for (const [local, target] of child.links)
              summary.links.push([entry.name + "/" + local, target]);
        } else if (entry.kind === "link") {
          if (typeof entry.target !== "string" || !entry.target || entry.target.startsWith("/") || /[\\\0]/.test(entry.target) || /^[a-z]:/i.test(entry.target) || Buffer.byteLength(entry.target) > 4096)
            throw new Error("Invalid symbolic link target");
          links.set(path, entry.target);
          if (summary.links.length < 1024)
            summary.links.push([entry.name, entry.target]);
          else
            summary.overflow = true;
        } else if (entry.kind === "file") {
          assertHash(entry.id);
          if (known("file", entry.id) !== undefined)
            continue;
          const file = json(entry.id);
          if (file?.kind !== "file" || !Array.isArray(file.chunks) || !Number.isInteger(file.mode) || file.mode < 0 || file.mode > 511)
            throw new Error("Invalid file");
          for (const chunk of file.chunks)
            verified(chunk);
          remember("file", entry.id);
        } else
          throw new Error("Unknown tree entry kind");
      }
      if (!summary.overflow)
        remember("tree", id, JSON.stringify(summary));
      return summary;
    };
    walk(tree, "", 0);
    validateLinks(links);
    remember(planeRole, tree);
  };
  for (let id = root;id !== undefined && id !== base?.root; ) {
    assertHash(id);
    if (images.has(id))
      throw new Error("Cyclic image history");
    images.add(id);
    const image = json(id);
    if (image?.kind !== "image" || image.version !== 1 || !isHarness2(image.harness) || image.nativeExtensions !== undefined && (!Array.isArray(image.nativeExtensions) || image.nativeExtensions.length > nativeExtensions.length || !image.nativeExtensions.every((x) => nativeExtensions.includes(x))) || typeof image.harnessVersion !== "string" || typeof image.cwd !== "string" || !image.cwd || !Array.isArray(image.native) || !image.native.length || !record3(image.view) || !Array.isArray(image.view.messages) || !Array.isArray(image.notes) || !image.notes.every((note) => typeof note === "string") || !image.redactions || !Number.isSafeInteger(image.redactions.count) || image.redactions.count < 0 || !Array.isArray(image.redactions.excluded))
      throw new Error("Invalid distribution image");
    validateHiddenUserRows(image.view);
    if (image.externalServices !== undefined)
      validateExternalServices(image.externalServices);
    if (image.platform !== undefined && (!record3(image.platform) || ![image.platform.os, image.platform.arch].every((value) => typeof value === "string" && /^[a-z0-9_]{1,24}$/.test(value))))
      throw new Error("Invalid source platform");
    if (!image.redactions.excluded.every((path) => typeof path === "string") || image.leafId !== undefined && typeof image.leafId !== "string")
      throw new Error("Invalid image metadata");
    if (image.resources !== undefined && typeof image.resourceRoot !== "string")
      throw new Error("Invalid resource root");
    if (image.branch !== undefined && (typeof image.branch !== "string" || !image.branch))
      throw new Error("Invalid image branch");
    plane(image.workspace, true);
    if (image.artifacts !== undefined)
      plane(image.artifacts, false);
    if (image.resources !== undefined)
      plane(image.resources, false);
    if (image.git !== undefined)
      plane(image.git, false);
    if (image.policy !== undefined && known("policy", image.policy) === undefined) {
      validatePolicyManifest(json(image.policy));
      remember("policy", image.policy);
    }
    view(image.view.header);
    view(image.view.model);
    for (let i = 0;i < image.view.messages.length; i += 512) {
      const page = image.view.messages.slice(i, i + 512);
      for (const id of page)
        assertHash(id);
      const inherited = base && seal?.inheritedRoleIds(base.root, "view", page);
      for (const id of page)
        view(id, inherited);
    }
    const nativeRoles = image.native.map((_, i) => image.harness + (i ? "-tail" : "-head"));
    const framed = image.native.every((segment, i) => {
      if (known(nativeRoles[i], segment) !== undefined)
        return true;
      const path = store.objectPath(segment), size = statSync8(path).size;
      if (!size)
        return false;
      const fd = openSync19(path, "r"), end = Buffer.alloc(1);
      try {
        return readSync13(fd, end, 0, 1, size - 1) === 1 && end[0] === 10;
      } finally {
        closeSync19(fd);
      }
    });
    let individuallyAdmitted = false;
    if (framed && getHarnessAdapter(image.harness).admission === "segment") {
      try {
        for (let i = 0;i < image.native.length; i++) {
          const segment = image.native[i], role = nativeRoles[i];
          if (known(role, segment) !== undefined)
            continue;
          verified(segment);
          validateNativeStream(fileBuffers(store.objectPath(segment)), image.harness, i > 0);
          remember(role, segment);
        }
        individuallyAdmitted = true;
      } catch (error) {
        if (image.native.length === 1)
          throw error;
      }
    }
    if (!individuallyAdmitted) {
      const native = function* () {
        for (const segment of image.native) {
          verified(segment);
          yield* fileBuffers(store.objectPath(segment));
        }
      };
      validateNativeStream(native(), image.harness);
    }
    id = image.parent;
  }
  return { root, base: base?.root, size: (base?.size ?? 0) + objects.size, added: objects, roles };
}
function validateDistributionGraph(store, root) {
  return examine(store, root).added;
}
function hasVerifiedGraph(store, root) {
  assertHash(root);
  return !!readSeal(store.root)?.graph(root);
}
function verifiedGraph(store, root) {
  assertHash(root);
  const seal = readSeal(store.root);
  const known = seal?.graph(root);
  if (known)
    return known;
  const delta = examine(store, root, seal);
  sealDelta(store.root, delta, (id) => store.objectPath(id));
  const graph = readSeal(store.root)?.graph(root);
  if (!graph)
    throw new Error("Graph proof changed during publication; retry");
  return graph;
}
function incomingView(target, root) {
  const incoming = incomingStore(target, root);
  const proof = readSeal(target.root);
  return new class extends Store {
    objectPath(id) {
      const path = target.objectPath(id);
      return proof?.path(id, path) ?? (existsSync8(path) ? path : incoming.objectPath(id));
    }
  }(target.root);
}
function incomingGraph(target, root) {
  return validateDistributionGraph(incomingView(target, root), root);
}
function publishIncoming(target, root, ref, expected, inventory) {
  return withStoreActivity(target.root, () => publishIncomingActive(target, root, ref, expected, inventory));
}
function publishIncomingActive(target, root, ref, expected, inventory) {
  if (expected !== undefined && ref === undefined)
    throw new Error("Expected version requires a target ref");
  if (ref !== undefined)
    assertDistributionRef(ref);
  if (expected !== undefined && expected !== null)
    assertHash(expected);
  const union = incomingView(target, root);
  const seal = readSeal(target.root);
  const known = seal?.graph(root);
  const delta = known ? undefined : examine(union, root, seal);
  const size = known?.size ?? delta.size;
  if (inventory) {
    if (inventory.count !== size)
      throw new Error("Offered graph count differs from admitted graph");
    const prior = inventory.base ? seal?.graph(inventory.base) : undefined;
    if (inventory.base && !prior)
      throw new Error("Offered graph base was not confirmed");
    const expectedIds = known ? known.ids(inventory.base) : function* () {
      for (const id of delta.added)
        if (!prior?.has(id))
          yield id;
      if (delta.base)
        yield* seal.graph(delta.base).ids(inventory.base);
    }();
    let count = 0;
    for (const id of expectedIds) {
      if (!inventory.offered.has(id))
        throw new Error("Missing object in offered inventory");
      count++;
    }
    if (count !== inventory.offered.size)
      throw new Error("Unexpected object in offered inventory");
  }
  target.commitGraph(root, ref, expected, () => {
    if (delta) {
      const incoming = incomingStore(target, root);
      for (const id of delta.added) {
        const path = target.objectPath(id);
        if (existsSync8(path))
          continue;
        mkdirSync7(dirname11(path), { recursive: true });
        try {
          linkSync3(incoming.objectPath(id), path);
        } catch (error) {
          if (error.code !== "EEXIST")
            throw error;
          target.verify(id);
        }
      }
      sealDelta(target.root, delta, (id) => target.objectPath(id));
    }
    if (!hasVerifiedGraph(target, root))
      throw new Error("Verified graph changed before publication");
  });
  return { image: root, reachableObjects: size };
}

// src/inspect.ts
import { createHash as createHash16 } from "node:crypto";

// src/dsh-authored-view.ts
import { createHash as createHash15 } from "node:crypto";
function* dshAuthoredView(store, image, db) {
  db.exec("CREATE TABLE surface(seq INTEGER PRIMARY KEY,position INTEGER UNIQUE,author TEXT,digest TEXT); CREATE INDEX surface_user ON surface(digest,author)");
  const index = db.prepare("INSERT INTO surface VALUES(?,?,?,?)"), position = db.prepare("SELECT position FROM surface WHERE seq=?");
  const remove = db.prepare("DELETE FROM surface WHERE position BETWEEN ? AND ?");
  const hash = (text) => createHash15("sha256").update(text).digest("hex");
  const text = (content) => typeof content === "string" ? content : Array.isArray(content) ? content.filter((b) => b?.type === "text").map((b) => b.text).join("") : undefined;
  const bytes = function* () {
    for (const id of image.native)
      yield* verifiedObjectBuffers(store.objectPath(id), id);
  };
  let end = 0;
  for (const row of jsonLines(bytes())) {
    if (!row.surfaceOp)
      continue;
    let order = ++end;
    if (row.surfaceOp !== "append") {
      const a = position.get(row.surfaceOp.startSeq), b = position.get(row.surfaceOp.endSeq);
      if (!a || !b || Number(a.position) > Number(b.position))
        throw new Error("Cannot resolve DSH teaching surface replacement");
      order = Number(a.position);
      remove.run(a.position, b.position);
    }
    const message = row.data?.message ?? row.data;
    const value = row.type === "user/message" ? text(message?.content) : undefined;
    const author = row.type === "user/message" && message?.source?.kind === "user" ? "user" : "host";
    index.run(row.seq, order, author, value === undefined ? null : hash(value));
  }
  const authors = db.prepare("SELECT DISTINCT author FROM surface WHERE digest=?");
  for (const id of image.view.messages) {
    const row = store.json(id);
    if (row.role === "user") {
      const value = text(row.content);
      if (value === undefined)
        throw new Error("Unsupported DSH teaching user content");
      const possible = authors.all(hash(value));
      if (!possible.some((record) => record.author === "user"))
        continue;
      if (possible.some((record) => record.author !== "user"))
        throw new Error("Ambiguous DSH user and runtime-context provenance");
    }
    yield { id, message: row };
  }
}

// src/inspect.ts
function* treePaths(store, tree, prefix = "") {
  for (const entry of store.json(tree).entries) {
    const path = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.kind === "tree")
      yield* treePaths(store, entry.id, path);
    else
      yield { path, kind: entry.kind, value: entry.kind === "link" ? entry.target : entry.id };
  }
}
function* visibleConversation(store, image) {
  if (image.harness === "dsh") {
    const db = new DatabaseSync("");
    try {
      db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048");
      yield* dshAuthoredView(store, image, db);
    } finally {
      db.close();
    }
    return;
  }
  for (const id of image.view.messages)
    yield { id, message: store.json(id) };
}
function* codexNativeTurns(store, image) {
  const native = function* () {
    for (const id of image.native)
      yield* verifiedObjectBuffers(store.objectPath(id), id);
  };
  let turn;
  for (const row of jsonLines(native())) {
    const payload = row.payload;
    if (row.type === "event_msg" && payload.type === "user_message") {
      if (turn)
        yield turn.digest("hex");
      turn = createHash16("sha256").update(JSON.stringify([payload.message, payload.images, payload.local_images]));
    } else if (turn && row.type === "response_item" && payload.role !== "user" && payload.role !== "developer" && payload.role !== "system") {
      turn.update(`
`).update(JSON.stringify(payload));
    } else if (turn && row.type === "event_msg" && ["task_complete", "turn_complete", "turn_aborted"].includes(payload.type)) {
      yield turn.digest("hex");
      turn = undefined;
    }
  }
  if (turn)
    yield turn.digest("hex");
}
function summarize(store, image) {
  const turns = [], tools = Object.create(null);
  const conversions = Object.create(null);
  let current;
  const header = store.json(image.view.header);
  const systemPrompt = header.effectiveSystem ?? header.systemPrompt ?? header.system ?? null;
  const promptHash = createHash16("sha256").update(JSON.stringify(systemPrompt));
  for (const { id, message } of visibleConversation(store, image)) {
    if (message.role === "system" && header.effectiveSystem === undefined)
      promptHash.update(`
`).update(JSON.stringify(message.content));
    const texts = typeof message.content === "string" ? [message.content] : Array.isArray(message.content) ? message.content.flatMap((block) => block && typeof block === "object" && !Array.isArray(block) && typeof block.text === "string" ? [block.text] : []) : [];
    for (const text of texts)
      if (text.startsWith("[Capsule environment handoff]") || text.startsWith("[Agent Go environment handoff generated by the local restore engine]")) {
        const lines = text.split(`
`), start = lines.indexOf("Tool dialect mapping");
        if (start >= 0)
          for (const mapping of lines.slice(start + 1)) {
            if (!/^[\w./-]+ -> (?:[\w./-]+(?:, [\w./-]+)*|historical record only)$/.test(mapping))
              break;
            conversions[mapping] = (conversions[mapping] ?? 0) + 1;
          }
      }
    if (image.harness !== "codex" && message.role === "user") {
      if (current)
        turns.push(current.digest("hex"));
      current = createHash16("sha256");
    }
    current?.update(id);
    if (message.role === "assistant" && Array.isArray(message.content))
      for (const block of message.content) {
        if (block && typeof block === "object" && !Array.isArray(block) && block.type === "toolCall" && typeof block.name === "string") {
          tools[block.name] = (tools[block.name] ?? 0) + 1;
        }
      }
  }
  if (current)
    turns.push(current.digest("hex"));
  if (image.harness === "codex")
    for (const fingerprint of codexNativeTurns(store, image))
      turns.push(fingerprint);
  const workspace = new Map([...treePaths(store, image.workspace)].map((item) => [item.path, item.kind + " " + item.value]));
  const skills = new Map([...workspace].filter(([path]) => /(^|\/)skills\//.test(path)).map(([p, v]) => ["workspace/" + p, v]));
  if (image.resources)
    for (const item of treePaths(store, image.resources)) {
      if (/(^|\/)skills\//.test(item.path))
        skills.set("resources/" + item.path, item.kind + " " + item.value);
    }
  const systemPromptDigest = promptHash.digest("hex");
  return { turns, tools, conversions, workspace, skills, systemPromptDigest };
}
function inspectImage(store, selector) {
  return withStoreActivity(store.root, () => {
    const id = store.resolve(selector), closure = validateDistributionGraph(store, id), image = store.image(id);
    const data = summarize(store, image);
    return {
      ...image,
      id,
      objects: closure.size,
      turns: data.turns.length,
      tools: data.tools,
      recordedToolMappings: data.conversions,
      workspaceFiles: data.workspace.size,
      skills: [...data.skills.keys()].sort(),
      systemPromptDigest: data.systemPromptDigest
    };
  });
}
function changes(a, b) {
  return {
    added: [...b.keys()].filter((p) => !a.has(p)).sort(),
    removed: [...a.keys()].filter((p) => !b.has(p)).sort(),
    modified: [...b.keys()].filter((p) => a.has(p) && a.get(p) !== b.get(p)).sort()
  };
}
function diffImages(store, left, right) {
  return withStoreActivity(store.root, () => {
    const from = store.resolve(left), to = store.resolve(right);
    validateDistributionGraph(store, from);
    validateDistributionGraph(store, to);
    const first = store.image(from), last = store.image(to), a = summarize(store, first), b = summarize(store, last);
    const lineage = (root) => {
      const ids = [];
      for (let id = root;id; id = store.image(id).parent)
        ids.push(id);
      return ids;
    };
    const sourceAncestors = new Set(lineage(from)), commonAncestor = lineage(to).find((id) => sourceAncestors.has(id)) ?? null;
    const matches = new Map;
    for (const turn of a.turns)
      matches.set(turn, (matches.get(turn) ?? 0) + 1);
    let added = 0;
    for (const turn of b.turns) {
      const n = matches.get(turn) ?? 0;
      if (n)
        matches.set(turn, n - 1);
      else
        added++;
    }
    return {
      from,
      to,
      lineage: {
        commonAncestor,
        fromParent: first.parent ?? null,
        toParent: last.parent ?? null,
        workflow: last.workflow ?? null
      },
      turns: { before: a.turns.length, after: b.turns.length, added, removed: [...matches.values()].reduce((s, n) => s + n, 0) },
      tools: { before: a.tools, after: b.tools },
      recordedToolMappings: { before: a.conversions, after: b.conversions },
      systemPromptChanged: a.systemPromptDigest !== b.systemPromptDigest,
      contextHeaderChanged: first.view.header !== last.view.header,
      skills: changes(a.skills, b.skills),
      workspace: changes(a.workspace, b.workspace)
    };
  });
}

// src/share-audit.ts
function readDenyTerms(file) {
  const text = readFileSync3(file, "utf8");
  const terms = text.trimStart().startsWith("[") ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean);
  return validateTerms(terms);
}
function validateTerms(terms) {
  if (!Array.isArray(terms) || terms.length > 1024 || !terms.every((t) => typeof t === "string" && t.length > 0 && t.length <= 4096))
    throw new Error("Deny terms must be a list of at most 1024 nonempty strings of up to 4096 characters");
  return terms;
}
var privateFile = /(?:^|\/)(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|ecdsa|ed25519)(?:\.pub)?|credentials(?:\.[^/]*)?|auth\.json|[^/]*\.(?:pem|p12|pfx|key)|(?:[^/]*[-_.])?(?:private|secret)(?:[-_.][^/]*)?)(?:$|\/)/i;
var checks = [
  ["credential", /\b(?:Bearer\s+(?!\[|<|redacted\b)[A-Za-z0-9._~+\/=-]{12,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----)/i],
  ["personal-path", /(?:\/(?:Users|home)\/(?!shared(?:\/|$))[^/\s"\\]+|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+)/i],
  ["host-path", /(?:\b[\w.-]+@[\w.-]+:\/|\bfile:\/\/(?!localhost\/)[\w.-]+\/)/],
  ["git-remote", /(?:\b(?:git|ssh):\/\/[^\s]+|\b(?:[\w.-]+@)[\w.-]+:[\w./~-]+|(?:^|\s)url\s*=\s*https?:\/\/\S+|https?:\/\/[^\s"'<>]+\.git\b)/i]
];
function highEntropy(text, known) {
  for (const [candidate] of text.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9_+-]{28,}(?![A-Za-z0-9_-])/g)) {
    if (known.has(candidate) || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(candidate))
      continue;
    if (!/[a-zA-Z]/.test(candidate) || !/\d/.test(candidate) && !(candidate.length >= 32 && /[a-z]/.test(candidate) && /[A-Z]/.test(candidate)))
      continue;
    const freq = new Map;
    for (const c of candidate)
      freq.set(c, (freq.get(c) ?? 0) + 1);
    let entropy = 0;
    for (const n of freq.values()) {
      const p = n / candidate.length;
      entropy -= p * Math.log2(p);
    }
    if (entropy >= (/^[a-f0-9]+$/i.test(candidate) ? 3.45 : 4.15))
      return true;
  }
  return false;
}
function auditShare(store, selector, options = {}) {
  return withStoreActivity(store.root, () => {
    const root = store.resolve(selector), graph = validateDistributionGraph(store, root);
    const terms = validateTerms(options.denyTerms ?? []);
    const findings = [], counts = Object.create(null);
    const structural = new Set, files = new Set, seenMetadata = new Set, seenNative = new Set;
    const add = (where, rule, termIndex) => {
      counts[rule] = (counts[rule] ?? 0) + 1;
      if (findings.length < 1000)
        findings.push({ ...where, rule, ...termIndex === undefined ? {} : { termIndex } });
    };
    const inspectText = (text, where) => {
      for (const [rule, rx] of checks)
        if (rx.test(text))
          add(where, rule);
      if (highEntropy(text, graph))
        add(where, "high-entropy");
      terms.forEach((term, i) => {
        if (text.includes(term))
          add(where, "deny-term", i + 1);
      });
    };
    const inspectValue = (value, where) => {
      const pending = [value];
      while (pending.length) {
        const next = pending.pop();
        if (typeof next === "string")
          inspectText(next, where);
        else if (next && typeof next === "object")
          for (const [key, item] of Object.entries(next)) {
            inspectText(key, where);
            pending.push(item);
          }
      }
    };
    const meta = (id, plane) => {
      if (!seenMetadata.has(id)) {
        seenMetadata.add(id);
        inspectValue(store.json(id), { plane, object: id });
      }
    };
    const overlap = Math.max(256, ...terms.map((t) => t.length));
    for (let id = root;id; ) {
      const image = store.image(id);
      const { workflow, ...manifest } = image;
      inspectValue(manifest, { plane: "image", object: id });
      if (workflow) {
        const { source, ...rest } = workflow;
        if (!/^[a-f0-9]{64}$/.test(source))
          add({ plane: "lineage", object: id }, "invalid-source-digest");
        terms.forEach((term, i) => {
          if (source.includes(term))
            add({ plane: "lineage", object: id }, "deny-term", i + 1);
        });
        inspectValue(rest, { plane: "lineage", object: id });
      }
      if (image.policy)
        meta(image.policy, "policy");
      meta(image.view.header, "context");
      meta(image.view.model, "model");
      for (const message of image.view.messages)
        meta(message, "message");
      const nativeKey = image.native.join("/");
      if (!seenNative.has(nativeKey)) {
        seenNative.add(nativeKey);
        const segments = image.native;
        function* bytes() {
          for (const segment of segments)
            yield* fileBuffers(store.objectPath(segment));
        }
        for (const row of jsonLines(bytes()))
          inspectValue(row, { object: id, plane: "native" });
      }
      for (const [plane, tree] of [["workspace", image.workspace], ["resources", image.resources], ["artifacts", image.artifacts], ["git", image.git]]) {
        if (!tree)
          continue;
        const nodes = [tree];
        while (nodes.length) {
          const nodeId = nodes.pop();
          if (structural.has(nodeId))
            continue;
          structural.add(nodeId);
          const node = store.json(nodeId);
          inspectValue(node, { plane: plane + "-metadata", object: nodeId });
          if (node.kind === "tree") {
            for (const entry of node.entries)
              if (entry.id)
                nodes.push(entry.id);
          }
        }
        for (const item of treePaths(store, tree)) {
          const hidden = privateFile.test(item.path) || terms.some((term) => item.path.includes(term)) || checks.some(([, pattern]) => pattern.test(item.path)) || highEntropy(item.path, graph);
          const location = { plane, object: item.kind === "file" ? item.value : tree, ...hidden ? {} : { path: item.path } };
          if (hidden)
            add(location, "sensitive-name");
          inspectText(item.path, location);
          if (item.kind === "link") {
            inspectText(item.value, location);
            continue;
          }
          const interpretation = /\.(jsonl|ndjson)$/i.test(item.path) ? "jsonl" : /\.json$/i.test(item.path) ? "json" : "raw";
          const fileKey = item.value + ":" + interpretation;
          if (files.has(fileKey))
            continue;
          files.add(fileKey);
          const file = store.json(item.value), decoder = new StringDecoder2("utf8");
          function* content() {
            for (const chunk of file.chunks)
              yield* fileBuffers(store.objectPath(chunk));
          }
          let tail = "", opaque = false;
          for (const bytes of content()) {
            if (!opaque && (bytes.includes(0) || bytes.subarray(0, 2).equals(Buffer.from([31, 139]))))
              opaque = true;
            const text = tail + decoder.write(bytes);
            if (text.includes("�"))
              opaque = true;
            inspectText(text, location);
            tail = text.slice(-overlap);
          }
          const end = decoder.end();
          if (end.includes("�"))
            opaque = true;
          inspectText(tail + end, location);
          if (!opaque && /\.(?:json|jsonl|ndjson)$/i.test(item.path)) {
            try {
              if (/\.(?:jsonl|ndjson)$/i.test(item.path)) {
                for (const record of jsonLines(content()))
                  inspectValue(record, location);
              } else {
                const parts = [], decode = new StringDecoder2("utf8");
                let size = 0;
                for (const bytes of content()) {
                  size += bytes.length;
                  if (size > 8 * 1024 ** 2)
                    throw new Error("JSON review size");
                  parts.push(decode.write(bytes));
                }
                parts.push(decode.end());
                inspectValue(JSON.parse(parts.join("")), location);
              }
            } catch {
              add(location, "unreviewable-json");
            }
          }
          if (opaque)
            add(location, "opaque-file");
        }
      }
      id = image.parent;
    }
    return { image: root, passed: findings.length === 0, scannedObjects: graph.size, scannedFiles: files.size, counts, findings };
  });
}
function requirePublicShare(store, root, options = {}) {
  const report = auditShare(store, root, options);
  if (!report.passed)
    throw new Error("Public sharing blocked: " + JSON.stringify(report));
}

// src/bundle.ts
import { randomUUID as randomUUID11 } from "node:crypto";
import { closeSync as closeSync23, createReadStream as createReadStream2, fsyncSync as fsyncSync4, linkSync as linkSync4, openSync as openSync23, unlinkSync as unlinkSync6 } from "node:fs";
import { dirname as dirname13, join as join36 } from "node:path";

// src/binary-frames.ts
import { createHash as createHash19, randomUUID as randomUUID10 } from "node:crypto";
import { closeSync as closeSync22, lstatSync as lstatSync9, mkdirSync as mkdirSync9, openSync as openSync22, unlinkSync as unlinkSync5 } from "node:fs";
import { join as join35 } from "node:path";

// src/file-stream.ts
import { createHash as createHash18, randomUUID as randomUUID9 } from "node:crypto";
import { constants as constants7, openSync as openSync21, closeSync as closeSync21, readSync as readSync14, writeSync as writeSync5, fstatSync as fstatSync13, lstatSync as lstatSync8, renameSync as renameSync4, unlinkSync as unlinkSync4, existsSync as existsSync10, chmodSync as chmodSync2 } from "node:fs";
import { dirname as dirname12, join as join34 } from "node:path";
import { TextDecoder as TextDecoder2 } from "node:util";

// src/stat-cache.ts
import { createHash as createHash17 } from "node:crypto";
import { closeSync as closeSync20, existsSync as existsSync9, lstatSync as lstatSync7, mkdirSync as mkdirSync8, openSync as openSync20, realpathSync as realpathSync11 } from "node:fs";
import { join as join33 } from "node:path";
var filename = ".source-stat-cache-v1.sqlite";
var racyWindowNs = 1000000000n;
var fileCaptureRevision = "963b92500afd3ab33ad113866673502416218aeed277f230abb90d6556fb780a";
var hash3 = (text) => createHash17("sha256").update(text).digest("hex");
var columns = ["dev", "ino", "size", "mtimeNs", "ctimeNs", "mode"];
var sameFileStat = (left, right) => columns.every((key) => left[key] === right[key]);
var schema2 = `CREATE TABLE IF NOT EXISTS stat_cache (
  root_id TEXT NOT NULL, relative_path TEXT NOT NULL,
  dev TEXT NOT NULL, ino TEXT NOT NULL, size TEXT NOT NULL, mtime_ns TEXT NOT NULL, ctime_ns TEXT NOT NULL, mode TEXT NOT NULL,
  policy_fingerprint TEXT NOT NULL, file_node_sha256 TEXT NOT NULL, chunk_ids_digest TEXT NOT NULL,
  redactions INTEGER NOT NULL, observed_ms INTEGER NOT NULL,
  PRIMARY KEY(root_id, relative_path)
) WITHOUT ROWID`;
function sqliteFailure(error) {
  const code = error?.code;
  return typeof code === "string" && (code.startsWith("SQLITE_") || code.startsWith("ERR_SQLITE"));
}

class SourceStatCache {
  store;
  mode;
  witness;
  stats = { hits: 0, misses: 0, racy: 0, sourceBytesRead: 0, sourceBytesReused: 0, sourceLogicalBytes: 0 };
  opened = false;
  db;
  lookup;
  writes = [];
  constructor(store, mode) {
    this.store = store;
    this.mode = mode;
  }
  openForTree() {
    if (this.opened)
      return;
    this.opened = true;
    const { store, mode } = this;
    if (mode === "off")
      return;
    const path = join33(store.root, filename);
    if (mode === "estimate" && !existsSync9(path))
      return;
    if (mode === "save") {
      mkdirSync8(store.root, { recursive: true, mode: 448 });
      try {
        closeSync20(openSync20(path, "wx", 384));
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
      }
    }
    if (!lstatSync7(path).isFile())
      throw new Error("Source stat index must be a regular file");
    let db;
    try {
      db = new DatabaseSync(path);
      db.exec("PRAGMA busy_timeout=30000");
      if (mode === "save")
        db.exec(schema2);
      else
        db.exec("PRAGMA query_only=ON");
      this.lookup = db.prepare("SELECT * FROM stat_cache WHERE root_id=? AND policy_fingerprint IN (?,?,?,?)");
      this.db = db;
    } catch (error) {
      db?.close();
      if (!sqliteFailure(error))
        throw error;
      this.stats.unavailable = "index-read";
    }
  }
  tree(root, scope, policySources) {
    this.openForTree();
    const absolute = realpathSync11(root);
    const state = lstatSync7(absolute, { bigint: true });
    const rootId = hash3(JSON.stringify([absolute, String(state.dev), String(state.ino), scope]));
    const policies = [0, 1, 2, 3].map((transform) => hash3(JSON.stringify([fileCaptureRevision, scope, policySources, transform])));
    const rows = new Map;
    if (this.lookup && !this.stats.unavailable)
      try {
        for (const record of this.lookup.iterate(rootId, ...policies)) {
          const row = record;
          rows.set(row.relative_path, row);
        }
      } catch (error) {
        if (!sqliteFailure(error))
          throw error;
        rows.clear();
        this.stats.unavailable = "index-read";
      }
    const ids = new Set;
    for (const row of rows.values())
      if (typeof row.file_node_sha256 === "string" && /^[a-f0-9]{64}$/.test(row.file_node_sha256))
        ids.add(row.file_node_sha256);
    const verified = ids.size ? this.store.verifiedFilesForCapture(ids) : undefined;
    return { root: rootId, policies, rows, verified };
  }
  reuse(key, path, state, transform, report) {
    this.stats.sourceLogicalBytes += Number(state.size);
    const row = key.rows.get(path);
    if (row && row.policy_fingerprint === key.policies[transform] && row.dev === String(state.dev) && row.ino === String(state.ino) && row.size === String(state.size) && row.mtime_ns === String(state.mtimeNs) && row.ctime_ns === String(state.ctimeNs) && row.mode === String(state.mode) && Number.isSafeInteger(row.observed_ms) && Number.isSafeInteger(row.redactions) && row.redactions >= 0 && /^[a-f0-9]{64}$/.test(row.file_node_sha256) && /^[a-f0-9]{64}$/.test(row.chunk_ids_digest)) {
      const earliest = BigInt(row.observed_ms) * 1000000n - racyWindowNs;
      if (state.mtimeNs >= earliest || state.ctimeNs >= earliest || Date.now() < row.observed_ms)
        this.stats.racy++;
      else if (key.verified?.(row.file_node_sha256)) {
        report.count += row.redactions;
        this.stats.hits++;
        this.stats.sourceBytesReused += Number(state.size);
        return row.file_node_sha256;
      }
    }
    this.stats.misses++;
    return;
  }
  captured(key, path, state, transform, node, file, redactions, at) {
    if (!this.db || this.mode !== "save" || this.stats.unavailable)
      return;
    const earliest = BigInt(at) * 1000000n - racyWindowNs;
    if (state.mtimeNs >= earliest || state.ctimeNs >= earliest)
      return;
    this.writes.push({ root: key.root, policy: key.policies[transform], path, state, node, chunks: hash3(file.chunks.join(`
`)), redactions, at });
  }
  commit() {
    if (!this.db || !this.writes.length || this.stats.unavailable)
      return;
    let transaction = false;
    try {
      this.db.exec("BEGIN IMMEDIATE");
      transaction = true;
      const insert = this.db.prepare("INSERT OR REPLACE INTO stat_cache VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)");
      for (const w of this.writes) {
        insert.run(w.root, w.path, ...columns.map((c) => String(w.state[c])), w.policy, w.node, w.chunks, w.redactions, w.at);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      if (transaction)
        this.db.exec("ROLLBACK");
      if (!sqliteFailure(error))
        throw error;
      this.stats.unavailable = "index-write";
    }
  }
  close() {
    this.db?.close();
  }
}
function withSourceStatCache(store, mode, operation) {
  const run = (selected) => {
    const cache = new SourceStatCache(store, selected);
    try {
      const result = operation(cache);
      cache.commit();
      return result;
    } finally {
      cache.close();
    }
  };
  if (mode === "estimate")
    return existsSync9(join33(store.root, ".gc-guard.sqlite")) ? withStoreActivity(store.root, () => run("estimate")) : run("off");
  return run(mode);
}

// src/cdc.ts
var CDC_MIN_BYTES = 256 * 1024;
var CDC_TARGET_BYTES = 1024 * 1024;
var CDC_MAX_BYTES = 4 * 1024 * 1024;
var gear = new Uint32Array(256);
var seed = 2654435769;
for (let index = 0;index < gear.length; index++) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  gear[index] = seed >>> 0;
}
function* contentDefinedChunks(source) {
  const chunk = Buffer.allocUnsafe(CDC_MAX_BYTES);
  let length = 0;
  let hash = 0;
  for (const input of source) {
    let begin = 0;
    for (let index = 0;index < input.length; index++) {
      hash = (hash << 1) + gear[input[index]] >>> 0;
      length++;
      if (length < CDC_MIN_BYTES)
        continue;
      const mask = length < CDC_TARGET_BYTES ? 2097151 : 524287;
      if ((hash & mask) !== 0 && length < CDC_MAX_BYTES)
        continue;
      const end = index + 1;
      chunk.set(input.subarray(begin, end), length - (end - begin));
      yield chunk.subarray(0, length);
      length = 0;
      hash = 0;
      begin = end;
    }
    if (begin < input.length)
      chunk.set(input.subarray(begin), length - (input.length - begin));
  }
  if (length)
    yield chunk.subarray(0, length);
}

// src/stream-sanitizer.ts
var OVERLAP = 512;
var BATCH_UNITS = 32 * 1024;
var credentialKey = /^(api[_-]?key|access[_-]?token|refresh[_-]?token|password|authorization|secret)$/i;
var tokenCharacter = /^[A-Za-z0-9_-]$/;
var bearerCharacter = /^[A-Za-z0-9._~+/=-]$/;
var secretStart = /\bsk-[A-Za-z0-9_-]{20,}|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/gi;
var privateEnd = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/i;
function* units(source, json, report, redactFields) {
  let inString = false;
  let escape = "";
  let key = "";
  let keyOverflow = false;
  let possibleKey;
  let sensitiveValue = false;
  let redactValue = false;
  let valueStarted = false;
  for (const block of source)
    for (const character of block) {
      if (!json) {
        yield { decoded: character, raw: character };
        continue;
      }
      if (!inString) {
        if (character === '"') {
          inString = true;
          escape = "";
          key = "";
          keyOverflow = false;
          redactValue = sensitiveValue && redactFields;
          sensitiveValue = false;
          valueStarted = false;
          yield { decoded: character, raw: character };
        } else {
          if (character === ":" && possibleKey !== undefined) {
            sensitiveValue = credentialKey.test(possibleKey);
            possibleKey = undefined;
          } else if (!/\s/.test(character)) {
            sensitiveValue = false;
            possibleKey = undefined;
          }
          yield { decoded: character, raw: character };
        }
        continue;
      }
      if (!escape && character === '"') {
        inString = false;
        if (!keyOverflow)
          try {
            possibleKey = JSON.parse(`"${key}"`);
          } catch {
            possibleKey = undefined;
          }
        else
          possibleKey = undefined;
        yield { decoded: character, raw: character };
        continue;
      }
      if (!keyOverflow) {
        key += character;
        if (key.length > 256) {
          key = "";
          keyOverflow = true;
        }
      }
      if (redactValue && !valueStarted) {
        report.count++;
        valueStarted = true;
        yield { decoded: "[REDACTED]", raw: "[REDACTED]" };
      }
      if (!escape && character === "\\") {
        escape = "\\";
        continue;
      }
      if (escape) {
        escape += character;
        if (escape === "\\u" || escape.startsWith("\\u") && escape.length < 6)
          continue;
        if (!redactValue) {
          let decoded;
          try {
            decoded = JSON.parse(`"${escape}"`);
          } catch {
            decoded = escape;
          }
          yield { decoded, raw: escape };
        }
        escape = "";
      } else if (!redactValue)
        yield { decoded: character, raw: character };
    }
  if (escape && !redactValue)
    yield { decoded: escape, raw: escape };
}
function* sanitizeText(source, report, json = false, redactFields = true) {
  let pending = [];
  let mode = "normal";
  let previous = "";
  let previousBoundary = false;
  function remember(selected) {
    if (!selected.length)
      return;
    previous = (previous + selected.map((unit) => unit.decoded).join("")).slice(-128);
    previousBoundary = json && selected.at(-1).raw === '"';
  }
  function* drain(final) {
    if (final && mode === "private" && !pending.length)
      throw new Error("Unterminated private key cannot be safely captured");
    while (pending.length) {
      const text = pending.map((unit) => unit.decoded).join("");
      const boundary = (offset) => {
        let size = 0;
        let index = 0;
        while (index < pending.length && size < offset)
          size += pending[index++].decoded.length;
        return index;
      };
      if (mode === "private") {
        const ending = privateEnd.exec(text);
        const closingQuote = json ? pending.findIndex((unit) => unit.raw === '"') : -1;
        if (closingQuote >= 0 && (!ending || closingQuote < boundary(ending.index + ending[0].length))) {
          throw new Error("Unterminated private key cannot be safely captured within a JSON string");
        }
        if (ending) {
          pending.splice(0, boundary(ending.index + ending[0].length));
          mode = "normal";
          previous = "-";
          previousBoundary = false;
          continue;
        }
        if (final)
          throw new Error("Unterminated private key cannot be safely captured");
        pending = pending.slice(-OVERLAP);
        return;
      }
      if (mode === "api" || mode === "bearer") {
        const allowed = mode === "api" ? tokenCharacter : bearerCharacter;
        let consumed = 0;
        while (consumed < pending.length && allowed.test(pending[consumed].decoded))
          consumed++;
        if (consumed === pending.length) {
          pending = [];
          return;
        }
        pending.splice(0, consumed);
        mode = "normal";
        previous = "x";
        previousBoundary = false;
        continue;
      }
      const prefix = previous;
      const candidate = prefix + text;
      secretStart.lastIndex = prefix.length;
      let match = secretStart.exec(candidate);
      while (match && match[0].startsWith("-----")) {
        const start = boundary(match.index - prefix.length);
        const opensAtBoundary = json && (start > 0 ? pending[start - 1].raw === '"' : previousBoundary);
        const literal = opensAtBoundary ? undefined : quotedPemMarker(candidate, match.index, match[0].length, final);
        if (literal === "pending" && !final && text.length - (match.index - prefix.length) < OVERLAP) {
          const selected = pending.splice(0, start);
          remember(selected);
          if (selected.length)
            yield selected.map((unit) => unit.raw).join("");
          return;
        }
        const closing = literal && literal !== "pending" ? boundary(literal.closing - prefix.length + 1) - 1 : -1;
        if (!literal || literal === "pending" || json && pending[closing]?.raw === '"')
          break;
        match = secretStart.exec(candidate);
      }
      if (match && match.index >= prefix.length) {
        const start = boundary(match.index - prefix.length);
        const end = boundary(match.index - prefix.length + match[0].length);
        if (start)
          yield pending.slice(0, start).map((unit) => unit.raw).join("");
        yield "[REDACTED]";
        report.count++;
        const lower = match[0].toLowerCase();
        const kind = lower.startsWith("sk-") ? "api" : lower.startsWith("bearer") ? "bearer" : "private";
        const reachesEnd = end === pending.length;
        pending.splice(0, end);
        previous = "x";
        previousBoundary = false;
        if (kind === "private" || reachesEnd)
          mode = kind;
        continue;
      }
      const whitespacePrefix = /\bBearer\s*$/i.exec(text);
      const pemPrefix = /-----BEGIN [A-Z0-9 ]*$/i.exec(text);
      if ((whitespacePrefix?.[0].length ?? 0) > OVERLAP || (pemPrefix?.[0].length ?? 0) > OVERLAP) {
        throw new Error("Credential prefix exceeds streaming lookahead budget");
      }
      let count = final ? pending.length : Math.max(0, pending.length - OVERLAP);
      if (count && count < pending.length && /[\uD800-\uDBFF]$/.test(pending[count - 1].raw) && /^[\uDC00-\uDFFF]/.test(pending[count].raw))
        count--;
      if (!count)
        return;
      const selected = pending.splice(0, count);
      remember(selected);
      yield selected.map((unit) => unit.raw).join("");
    }
  }
  for (const unit of units(source, json, report, redactFields)) {
    pending.push(unit);
    if (pending.length >= BATCH_UNITS)
      yield* drain(false);
  }
  yield* drain(true);
}
function* relocateTextChunks(source, mappings) {
  const ordered = [...mappings].filter(([from]) => from.length).sort((a, b) => b[0].length - a[0].length);
  if (!ordered.length) {
    yield* source;
    return;
  }
  const expression = new RegExp(ordered.map(([from]) => from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const overlap = Math.max(...ordered.map(([from]) => from.length)) + 2;
  let pending = "";
  function consume(final) {
    let cutoff = final ? pending.length : Math.max(0, pending.length - overlap);
    if (cutoff && /[\uD800-\uDBFF]/.test(pending[cutoff - 1]))
      cutoff--;
    let cursor = 0;
    let output = "";
    expression.lastIndex = 0;
    for (let match = expression.exec(pending);match && match.index < cutoff; match = expression.exec(pending)) {
      const next = pending[match.index + match[0].length];
      output += pending.slice(cursor, match.index);
      output += !next || /[/\\\s"'`)\]},:;]/.test(next) ? ordered.find(([from]) => from === match[0])[1] : match[0];
      cursor = match.index + match[0].length;
    }
    const consumed = Math.max(cursor, cutoff);
    output += pending.slice(cursor, consumed);
    pending = pending.slice(consumed);
    return output;
  }
  for (const block of source) {
    pending += block;
    const output = consume(false);
    if (output)
      yield output;
  }
  const output = consume(true);
  if (output)
    yield output;
}

// src/file-stream.ts
var READ_BYTES = 64 * 1024;
var SMALL_TEXT_BYTES = 64 * 1024;
function* descriptorChunks(descriptor, io) {
  const buffer = Buffer.allocUnsafe(READ_BYTES);
  let position = 0;
  for (;; ) {
    const count = readSync14(descriptor, buffer, 0, buffer.length, position);
    if (!count)
      return;
    position += count;
    if (io)
      io.sourceBytesRead += count;
    yield buffer.subarray(0, count);
  }
}
function unchanged(path, descriptor, before) {
  const after = fstatSync13(descriptor, { bigint: true });
  const current = lstatSync8(path, { bigint: true });
  if (!sameFileStat(before, after) || !sameFileStat(after, current) || !current.isFile())
    throw new Error(`File changed during capture ${path}`);
}
function utf8(source) {
  const decoder = new TextDecoder2("utf-8", { fatal: true, ignoreBOM: true });
  try {
    for (const bytes of source) {
      if (bytes.includes(0))
        return false;
      decoder.decode(bytes, { stream: true });
    }
    decoder.decode();
    return true;
  } catch {
    return false;
  }
}
function* decode(source) {
  const decoder = new TextDecoder2("utf-8", { fatal: true, ignoreBOM: true });
  for (const bytes of source) {
    const text = decoder.decode(bytes, { stream: true });
    if (text)
      yield text;
  }
  const tail = decoder.decode();
  if (tail)
    yield tail;
}
function* encode(source) {
  for (const text of source)
    if (text)
      yield Buffer.from(text);
}
function scrubGitConfigText(text) {
  let count = 0;
  let credentialSection = false;
  const lines = text.split(`
`).filter((line) => {
    const section = line.match(/^\s*\[([^\]]+)\]/);
    if (section)
      credentialSection = /^credential(?:\s|$)/i.test(section[1]);
    if (credentialSection || /^\s*(extraheader|sshcommand|password|token|apikey)\s*=/i.test(line)) {
      count++;
      return false;
    }
    return true;
  });
  const urls = lines.join(`
`).replace(/(https?:\/\/)[^\s/@]+@/g, (_match, protocol) => {
    count++;
    return protocol;
  });
  const result = scrubText(urls);
  return { text: result.text, count: count + result.count };
}
function* gitConfigLines(source, report) {
  let pending = "";
  let credentialSection = false;
  function process2(line) {
    const section = line.match(/^\s*\[([^\]]+)\]/);
    if (section)
      credentialSection = /^credential(?:\s|$)/i.test(section[1]);
    if (credentialSection || /^\s*(extraheader|sshcommand|password|token|apikey)\s*=/i.test(line)) {
      report.count++;
      return;
    }
    return line.replace(/(https?:\/\/)[^\s/@]+@/g, (_match, protocol) => {
      report.count++;
      return protocol;
    });
  }
  for (const block of source) {
    pending += block;
    for (let newline = pending.indexOf(`
`);newline >= 0; newline = pending.indexOf(`
`)) {
      if (newline > READ_BYTES)
        throw new Error("Git config line exceeds streaming parser budget");
      const line = process2(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      if (line !== undefined)
        yield `${line}
`;
    }
    if (pending.length > READ_BYTES)
      throw new Error("Git config line exceeds streaming parser budget");
  }
  if (pending) {
    const line = process2(pending);
    if (line !== undefined)
      yield line;
  }
}
function hashFile2(path, expected, io) {
  const descriptor = openSync21(path, constants7.O_RDONLY | (constants7.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync13(descriptor, { bigint: true });
    if (!before.isFile())
      throw new Error(`Expected regular file ${path}`);
    if (expected && !sameFileStat(expected, before))
      throw new Error(`File changed during capture ${path}`);
    const digest = createHash18("sha256");
    let observed = 0;
    for (const bytes of descriptorChunks(descriptor, io)) {
      observed += bytes.length;
      if (expected && observed > Number(expected.size))
        throw new Error(`File grew during capture ${path}`);
      digest.update(bytes);
    }
    if (expected && observed !== Number(expected.size))
      throw new Error(`File changed during capture ${path}`);
    unchanged(path, descriptor, before);
    return digest.digest("hex");
  } finally {
    closeSync21(descriptor);
  }
}
function* readFileChunks(path) {
  const descriptor = openSync21(path, constants7.O_RDONLY | (constants7.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync13(descriptor, { bigint: true });
    if (!before.isFile())
      throw new Error(`Expected regular file ${path}`);
    yield* descriptorChunks(descriptor);
    unchanged(path, descriptor, before);
  } finally {
    closeSync21(descriptor);
  }
}
function snapshotFile(store, path, report, options = {}) {
  const descriptor = openSync21(path, constants7.O_RDONLY | (constants7.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync13(descriptor, { bigint: true });
    if (!before.isFile())
      throw new Error(`Expected regular file ${path}`);
    if (options.expected && !sameFileStat(options.expected, before))
      throw new Error(`File changed during capture ${path}`);
    const readExactly = () => {
      const bytes = Buffer.alloc(Number(before.size));
      let offset = 0;
      for (const chunk of descriptorChunks(descriptor, options.io)) {
        if (offset + chunk.length > bytes.length)
          throw new Error(`File grew during capture ${path}`);
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      if (offset !== bytes.length)
        throw new Error(`File changed during capture ${path}`);
      return bytes;
    };
    const captured = options.sourceWitness && before.size <= 1024n * 1024n ? readExactly() : undefined;
    const input = () => captured ? [captured] : descriptorChunks(descriptor, options.io);
    const text = utf8(input());
    unchanged(path, descriptor, before);
    let source = input();
    if (text && before.size <= BigInt(SMALL_TEXT_BYTES)) {
      const bytes = captured ?? readExactly();
      const original = bytes.toString("utf8");
      let clean = options.gitConfig ? scrubGitConfigText(original) : scrubText(original);
      if (options.json)
        try {
          const result = scrubJson(JSON.parse(original));
          clean = result.count ? { text: `${JSON.stringify(result.value, null, 2)}
`, count: result.count } : { text: original, count: 0 };
        } catch {
          const counter = { count: 0 };
          clean = { text: [...sanitizeText([original], counter, true)].join(""), count: counter.count };
        }
      const additional = { count: 0 };
      clean = { text: [...sanitizeText([clean.text], additional, options.json, false)].join(""), count: clean.count + additional.count };
      report.count += clean.count;
      source = [Buffer.from(clean.text)];
    } else if (text) {
      let strings = decode(source);
      if (options.gitConfig)
        strings = gitConfigLines(strings, report);
      source = encode(sanitizeText(strings, report, options.json));
    }
    const chunks = [];
    for (const chunk of contentDefinedChunks(source))
      chunks.push(store.put(chunk));
    unchanged(path, descriptor, before);
    if (captured && options.sourceWitness)
      options.sourceWitness.sha256 = createHash18("sha256").update(captured).digest("hex");
    return { kind: "file", mode: Number(before.mode & 0o777n), chunks };
  } finally {
    closeSync21(descriptor);
  }
}
function* verifiedObject(store, id) {
  const path = store.objectPath(id);
  const descriptor = openSync21(path, constants7.O_RDONLY | (constants7.O_NOFOLLOW ?? 0));
  try {
    const before = fstatSync13(descriptor, { bigint: true });
    const digest = createHash18("sha256");
    for (const bytes of descriptorChunks(descriptor)) {
      digest.update(bytes);
      yield bytes;
    }
    unchanged(path, descriptor, before);
    if (digest.digest("hex") !== id)
      throw new Error(`Corrupt object ${id}`);
  } finally {
    closeSync21(descriptor);
  }
}
function* fileChunks(store, file) {
  for (const id of file.chunks)
    yield* verifiedObject(store, id);
}
function relocateFileNode(store, id, mappings) {
  const file = store.json(id);
  if (!mappings.length || !utf8(fileChunks(store, file)))
    return id;
  const source = encode(relocateTextChunks(decode(fileChunks(store, file)), mappings));
  const chunks = [];
  for (const chunk of contentDefinedChunks(source))
    chunks.push(store.put(chunk));
  return store.putJson({ ...file, chunks });
}
function restoreFile(store, file, path, mappings = []) {
  const temporary = join34(dirname12(path), `.agent-go-file-${randomUUID9()}`);
  const descriptor = openSync21(temporary, "wx", 384);
  let closed = false;
  try {
    let chunks = fileChunks(store, file);
    if (mappings.length && utf8(chunks))
      chunks = encode(relocateTextChunks(decode(fileChunks(store, file)), mappings));
    else
      chunks = fileChunks(store, file);
    for (const bytes of chunks) {
      let offset = 0;
      while (offset < bytes.length) {
        const count = writeSync5(descriptor, bytes, offset, bytes.length - offset);
        if (!count)
          throw new Error("Unable to write restored file");
        offset += count;
      }
    }
    closeSync21(descriptor);
    closed = true;
    if (existsSync10(path))
      throw new Error("Restored file destination appeared concurrently");
    chmodSync2(temporary, file.mode);
    renameSync4(temporary, path);
  } catch (error) {
    if (!closed)
      closeSync21(descriptor);
    if (existsSync10(temporary))
      unlinkSync4(temporary);
    throw error;
  }
}

// src/binary-frames.ts
var MAX_FRAME = 128 * 1024;
function hashField(value) {
  if (typeof value !== "string")
    throw new Error("Expected object id");
  assertHash(value);
  return value;
}
function countField(value) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid frame length or count");
  return value;
}

class FrameReader {
  receivedBytes = 0;
  input;
  pending = Buffer.alloc(0);
  constructor(input) {
    this.input = input[Symbol.asyncIterator]();
  }
  async available() {
    while (!this.pending.length) {
      const next = await this.input.next();
      if (next.done)
        return false;
      this.receivedBytes += next.value.byteLength;
      this.pending = Buffer.from(next.value.buffer, next.value.byteOffset, next.value.byteLength);
    }
    return true;
  }
  async* body(length) {
    while (length > 0) {
      if (!await this.available())
        throw new Error("Truncated binary stream");
      const take = Math.min(this.pending.length, length);
      const bytes = this.pending.subarray(0, take);
      this.pending = this.pending.subarray(take);
      length -= take;
      yield bytes;
    }
  }
  async small(length) {
    if (length > MAX_FRAME)
      throw new Error("Control frame is too large");
    const bytes = Buffer.allocUnsafe(length);
    let offset = 0;
    for await (const part of this.body(length))
      offset += part.copy(bytes, offset);
    return bytes;
  }
  async frame(expected) {
    const size = (await this.small(4)).readUInt32BE();
    const bytes = await this.small(size);
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || Array.isArray(value) || typeof value !== "object")
      throw new Error("Invalid control frame");
    if (value.op === "error")
      throw new Error(typeof value.message === "string" ? value.message : "Remote transfer failed");
    if (expected && value.op !== expected)
      throw new Error(`Expected ${expected} frame`);
    return value;
  }
  async end() {
    if (await this.available())
      throw new Error("Unexpected trailing bytes");
  }
}
async function writeFrame(write, value) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MAX_FRAME)
    throw new Error("Control frame is too large");
  const prefix = Buffer.allocUnsafe(4);
  prefix.writeUInt32BE(bytes.length);
  await write(prefix);
  await write(bytes);
}
async function writeObject(write, store, id) {
  const path = store.verifiedPath(id);
  const size = countField(lstatSync9(path).size);
  await writeFrame(write, { op: "object", id, size });
  const digest = createHash19("sha256");
  let total = 0;
  for (const part of readFileChunks(path)) {
    digest.update(part);
    total += part.length;
    if (total > size)
      throw new Error("Object changed during transfer");
    await write(part);
  }
  if (total !== size || digest.digest("hex") !== id)
    throw new Error("Object changed during transfer");
  return total;
}
async function readObject(reader, stage, id, size, alreadyPresent = false) {
  const directory = join35(stage.root, "tmp");
  mkdirSync9(directory, { recursive: true, mode: 448 });
  const path = join35(directory, `wire-${randomUUID10()}.tmp`);
  const fd = alreadyPresent ? undefined : openSync22(path, "wx", 384);
  try {
    const digest = createHash19("sha256");
    for await (const part of reader.body(size)) {
      digest.update(part);
      if (fd !== undefined)
        writeAll(fd, part);
    }
    if (digest.digest("hex") !== id)
      throw new Error(`Object hash mismatch: ${id}`);
    if (fd !== undefined)
      stage.putFile(path, id);
  } finally {
    if (fd !== undefined) {
      closeSync22(fd);
      unlinkSync5(path);
    }
  }
}

// src/bundle.ts
var CAPSULE_MAGIC = Buffer.from("CAPSULE1", "ascii");
var LEGACY_AGB_MAGIC = Buffer.from(`AGB1\r
\x1A
`, "ascii");
async function createBundle(store, imageOrRef, output, baseRef, options = {}) {
  return withStoreActivity(store.root, () => createBundleActive(store, imageOrRef, output, baseRef, options));
}
async function createBundleActive(store, imageOrRef, output, baseRef, options = {}) {
  const image = store.resolve(imageOrRef);
  if (options.public)
    requirePublicShare(store, image, options);
  const graph = validateDistributionGraph(store, image);
  const base = baseRef === undefined ? null : store.resolve(baseRef);
  const baseGraph = base ? validateDistributionGraph(store, base) : new Set;
  const ids = [...graph].filter((id) => !baseGraph.has(id)).sort();
  const format = options.format ?? (output.toLowerCase().endsWith(".agb") ? "agb" : "capsule");
  const magic = format === "agb" ? LEGACY_AGB_MAGIC : CAPSULE_MAGIC;
  const temp = join36(dirname13(output), `.capsule-${randomUUID11()}.bundle.tmp`);
  const fd = openSync23(temp, "wx", 384);
  const write = (bytes) => writeAll(fd, bytes);
  let transferredBytes = 0;
  try {
    write(magic);
    await writeFrame(write, { version: 1, image, base, objects: ids.length });
    for (const id of ids)
      transferredBytes += await writeObject(write, store, id);
    fsyncSync4(fd);
    linkSync4(temp, output);
  } finally {
    closeSync23(fd);
    unlinkSync6(temp);
  }
  return { image, base, format, transferredObjects: ids.length, transferredBytes, reachableObjects: graph.size };
}
async function unbundle(store, input, options = {}) {
  return withStoreActivity(store.root, () => unbundleActive(store, input, options));
}
async function unbundleActive(store, input, options = {}) {
  if (options.ref !== undefined)
    assertDistributionRef(options.ref);
  if (options.expected !== undefined && !options.ref)
    throw new Error("Expected version requires a target ref");
  const expected = options.expected !== undefined ? options.expected : options.ref ? store.readRef(options.ref) : undefined;
  const file = createReadStream2(input, { highWaterMark: 64 * 1024 });
  const reader = new FrameReader(file);
  try {
    const signature = await reader.small(CAPSULE_MAGIC.length);
    const format = signature.equals(CAPSULE_MAGIC) ? "capsule" : signature.equals(LEGACY_AGB_MAGIC) ? "agb" : undefined;
    if (!format)
      throw new Error("Unknown bundle format");
    const header = await reader.frame();
    if (header.version !== 1)
      throw new Error("Unknown bundle version");
    const image = hashField(header.image);
    if (options.expectedImage !== undefined && (image !== options.expectedImage || header.base !== null))
      throw new Error("Static Hub requires a full bundle matching the advertised image");
    const base = header.base === null ? null : hashField(header.base);
    const count = countField(header.objects);
    const baseGraph = base ? validateDistributionGraph(store, base) : new Set;
    const stage = incomingStore(store, image);
    const inventory = new Set;
    let previous = "", transferredBytes = 0;
    for (let n = 0;n < count; n++) {
      const frame = await reader.frame("object");
      const id = hashField(frame.id);
      const size = countField(frame.size);
      if (id <= previous || baseGraph.has(id))
        throw new Error("Unexpected bundle inventory order or base object");
      previous = id;
      inventory.add(id);
      await readObject(reader, stage, id, size, hasVerified(store, id) || hasVerified(stage, id));
      transferredBytes += size;
    }
    await reader.end();
    const graph = incomingGraph(store, image);
    for (const id of graph) {
      if (!baseGraph.has(id) && !inventory.delete(id))
        throw new Error("Incomplete bundle inventory");
    }
    if (inventory.size)
      throw new Error("Bundle contains objects outside its image");
    const result = publishIncoming(store, image, options.ref, expected);
    return { ...result, format, base, transferredBytes, transferredObjects: count };
  } finally {
    file.destroy();
  }
}

// src/dsh-inbox.ts
import { copyFileSync as copyFileSync2, existsSync as existsSync11, lstatSync as lstatSync12, mkdirSync as mkdirSync10, mkdtempSync as mkdtempSync6, readFileSync as readFileSync6, readdirSync as readdirSync5, realpathSync as realpathSync13, renameSync as renameSync6, rmSync as rmSync9, watch, writeFileSync as writeFileSync10 } from "node:fs";
import { basename as basename9, dirname as dirname15, join as join39, resolve as resolve13 } from "node:path";

// src/harnesses/dsh/profile-lock.ts
import { lstatSync as lstatSync10, readFileSync as readFileSync4 } from "node:fs";
import { join as join37 } from "node:path";
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}
function dshDesktopRunning(home) {
  const path = join37(home, "profiles", "desktop", "lock");
  if (!lstatSync10(path, { throwIfNoEntry: false })?.isFile())
    return false;
  let text;
  try {
    text = readFileSync4(path, "utf8").trim();
  } catch (e) {
    if (e.code === "ENOENT")
      return false;
    throw e;
  }
  return !!text && /^\d+$/.test(text) && Number.isSafeInteger(+text) && +text > 0 && alive(+text);
}

// src/integration-files.ts
import { lstatSync as lstatSync11, readFileSync as readFileSync5, realpathSync as realpathSync12, renameSync as renameSync5, rmSync as rmSync8, writeFileSync as writeFileSync9 } from "node:fs";
import { randomUUID as randomUUID12 } from "node:crypto";
import { dirname as dirname14, join as join38 } from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";
var name = "agent-capsule";
var packageRoot = realpathSync12(fileURLToPath3(new URL("..", import.meta.url)));
function registration(status, reason) {
  return { status, restartRequired: status === "installed", ...reason ? { reason } : {} };
}
function read(path) {
  const info = lstatSync11(path, { throwIfNoEntry: false });
  if (!info)
    return;
  if (!info.isFile())
    throw new Error("Expected a regular file: " + path);
  return readFileSync5(path, "utf8");
}
function writeAtomic(path, text) {
  const temp = join38(dirname14(path), ".capsule-" + randomUUID12());
  try {
    writeFileSync9(temp, text, { flag: "wx", mode: lstatSync11(path, { throwIfNoEntry: false })?.mode ?? 384 });
    renameSync5(temp, path);
  } finally {
    rmSync8(temp, { force: true });
  }
}
function json(value) {
  return JSON.stringify(value, null, 2) + `
`;
}
function object5(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected an object in " + label);
  return value;
}

// src/dsh-inbox.ts
import { setTimeout as delay } from "node:timers/promises";
function dshProfile(value) {
  if (value !== "desktop" && value !== "web")
    throw new Error("Choose the DSH desktop or web profile.");
  return value;
}
var dshJobId = /^session-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
var physicalHome = (home) => existsSync11(home) ? realpathSync13(home) : resolve13(home);
var inbox = (home) => join39(physicalHome(home), "capsule-imports");
function profileInbox(home, profile) {
  return profile === "desktop" ? inbox(home) : join39(inbox(home), "profiles", dshProfile(profile));
}
function jobLocation(job) {
  if (basename9(dirname15(job)) !== "pending")
    throw new Error("Invalid DSH import queue path");
  const root = dirname15(dirname15(resolve13(job)));
  if (basename9(root) === "capsule-imports")
    return { home: dirname15(root), profile: "desktop" };
  if (basename9(dirname15(root)) === "profiles" && basename9(dirname15(dirname15(root))) === "capsule-imports")
    return { home: dirname15(dirname15(dirname15(root))), profile: dshProfile(basename9(root)) };
  throw new Error("Invalid DSH import queue path");
}
function dshReceiptPath(job) {
  jobLocation(job);
  return join39(dirname15(dirname15(job)), "receipts", basename9(job) + ".json");
}
function saveDshProfile(home, profile) {
  const root = inbox(home);
  mkdirSync10(root, { recursive: true, mode: 448 });
  writeAtomic(join39(root, "receiver.json"), JSON.stringify({ version: 1, profile: dshProfile(profile) }) + `
`);
}
function configuredDshProfile(home) {
  const selected = join39(inbox(home), "receiver.json");
  if (!existsSync11(selected))
    return;
  if (!lstatSync12(selected).isFile())
    throw new Error("DSH receiver selection must be a regular file");
  const value = JSON.parse(readFileSync6(selected, "utf8"));
  if (value.version !== 1)
    throw new Error("Unknown DSH receiver selection version");
  return dshProfile(value.profile);
}
function selectDshProfile(home, explicit) {
  if (explicit !== undefined)
    return dshProfile(explicit);
  const configured = configuredDshProfile(home);
  if (configured)
    return configured;
  const live = dshLiveProfiles(home);
  if (live.length > 1)
    throw new Error("Multiple DSH profiles are running. Choose --dsh-profile desktop or web.");
  return live[0] ?? "desktop";
}
function submitDshImport(home, id, workspace, native, cross, profile = "desktop") {
  dshProfile(profile);
  if (!dshJobId.test(id))
    throw new Error("Invalid DSH import identity");
  const queue = join39(profileInbox(home, profile), "pending");
  mkdirSync10(queue, { recursive: true, mode: 448 });
  const stage = mkdtempSync6(join39(queue, ".stage-")), job = join39(queue, id);
  try {
    copyFileSync2(native, join39(stage, "session.jsonl"));
    writeFileSync10(join39(stage, "request.json"), JSON.stringify({ version: 1, profile, home: physicalHome(home), workspace, cross, submittedAt: Date.now() }), { mode: 384 });
    renameSync6(stage, job);
  } finally {
    rmSync9(stage, { recursive: true, force: true });
  }
  return job;
}
function hasLiveListener(home, profile) {
  const listeners = join39(profileInbox(home, profile), "listeners");
  if (!existsSync11(listeners))
    return false;
  for (const entry of readdirSync5(listeners, { withFileTypes: true })) {
    const match = /^([1-9]\d*)-[A-Za-z0-9]+$/.exec(entry.name);
    if (!entry.isDirectory() || !match)
      continue;
    const pid = Number(match[1]);
    if (!Number.isSafeInteger(pid) || pid > 2147483647)
      continue;
    const marker = join39(listeners, entry.name, "listener.json");
    if (existsSync11(marker)) {
      try {
        const value = JSON.parse(readFileSync6(marker, "utf8"));
        if (value.profile !== profile || value.home !== physicalHome(home))
          continue;
      } catch {
        continue;
      }
    } else if (profile !== "desktop")
      continue;
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      if (error.code === "EPERM")
        return true;
      if (error.code === "ESRCH")
        rmSync9(join39(listeners, entry.name), { recursive: true, force: true });
    }
  }
  return false;
}
function dshLiveProfiles(home) {
  return ["desktop", "web"].filter((profile) => hasLiveListener(home, profile));
}
async function importReceipt(job, id, workspace) {
  const receipt = dshReceiptPath(job), { home, profile } = jobLocation(job);
  const deadline = performance.now() + (hasLiveListener(home, profile) || profile === "desktop" && dshDesktopRunning(home) ? 3000 : 0);
  for (;; ) {
    if (existsSync11(receipt)) {
      const result = JSON.parse(readFileSync6(receipt, "utf8"));
      if (result.sessionId !== id || result.workspace !== workspace && !(result.status === "failed" && result.workspace === "") || dshProfile(result.profile ?? "desktop") !== profile)
        throw new Error("DSH import receipt does not match its destination profile, session and workspace");
      return { ...result, profile };
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0)
      break;
    await delay(Math.min(75, remaining));
  }
  return { status: "queued", sessionId: id, workspace, profile };
}

// src/desktop-restore.ts
import { constants as constants11, copyFileSync as copyFileSync4, cpSync as cpSync2, linkSync as linkSync6, lstatSync as lstatSync19, mkdirSync as mkdirSync15, mkdtempSync as mkdtempSync9, realpathSync as realpathSync20, renameSync as renameSync9, rmSync as rmSync12, writeFileSync as writeFileSync14 } from "node:fs";
import { basename as basename13, dirname as dirname21, join as join50, resolve as resolve21 } from "node:path";

// src/workspace-checkpoint.ts
import { createHash as createHash23 } from "node:crypto";
import { existsSync as existsSync14, lstatSync as lstatSync16, readdirSync as readdirSync8, readFileSync as readFileSync8, realpathSync as realpathSync17 } from "node:fs";

// src/observation-file.ts
import { closeSync as closeSync24, constants as constants8, fstatSync as fstatSync14, ftruncateSync as ftruncateSync3, mkdirSync as mkdirSync11, openSync as openSync24, readSync as readSync15, writeSync as writeSync6 } from "node:fs";
import { dirname as dirname16 } from "node:path";
var safeOpen = constants8.O_NOFOLLOW | constants8.O_NONBLOCK;
var receiptLimit = 4096;
function readObservation(path, limit, exact = false) {
  const fd = openSync24(path, constants8.O_RDONLY | safeOpen);
  try {
    const s = fstatSync14(fd);
    if (!s.isFile() || s.nlink !== 1 || s.size > limit || exact && s.size !== limit)
      return;
    const data = Buffer.allocUnsafe(s.size);
    for (let at = 0;at < data.length; ) {
      const n = readSync15(fd, data, at, data.length - at, at);
      if (!n)
        return;
      at += n;
    }
    return data;
  } finally {
    closeSync24(fd);
  }
}
function readReceipt(path) {
  const bytes = readObservation(path, receiptLimit);
  return bytes && JSON.parse(bytes.toString("utf8"));
}
function writeObservation(path, bytes) {
  const flags = constants8.O_WRONLY | constants8.O_CREAT | safeOpen;
  let fd;
  try {
    fd = openSync24(path, flags, 384);
  } catch (error) {
    if (error.code !== "ENOENT")
      throw error;
    mkdirSync11(dirname16(path), { recursive: true, mode: 448 });
    fd = openSync24(path, flags, 384);
  }
  try {
    const s = fstatSync14(fd);
    if (!s.isFile() || s.nlink !== 1)
      return false;
    for (let at = 0;at < bytes.length; ) {
      const n = writeSync6(fd, bytes, at, bytes.length - at, at);
      if (!n)
        return false;
      at += n;
    }
    if (s.size > bytes.length)
      ftruncateSync3(fd, bytes.length);
    return true;
  } finally {
    closeSync24(fd);
  }
}
function writeReceipt(path, value) {
  const json = Buffer.from(JSON.stringify(value));
  if (json.length > receiptLimit)
    return;
  const record = Buffer.alloc(receiptLimit, 32);
  json.copy(record);
  writeObservation(path, record);
}

// src/workspace-checkpoint.ts
import { join as join43 } from "node:path";

// src/workspace-delta.ts
import { createHash as createHash20 } from "node:crypto";
import { lstatSync as lstatSync13, realpathSync as realpathSync14 } from "node:fs";
import { join as join40 } from "node:path";
var fields = 7;
var limit3 = 32768;
var maxStampBytes = limit3 * fields * 8;
var hash4 = (bytes) => createHash20("sha256").update(bytes).digest("hex");
function pack(a, i, s) {
  a[i++] = s.dev;
  a[i++] = s.ino;
  a[i++] = s.mode;
  a[i++] = s.size;
  a[i++] = s.mtimeNs;
  a[i++] = s.ctimeNs;
  a[i] = s.nlink;
}

class WorkspaceFileStamps {
  paths = [];
  blocks = [];
  shape = createHash20("sha256");
  prefix = new BigUint64Array(fields);
  shapeId;
  observe(path, state) {
    if (state.isDirectory() || path === ".git" || path.startsWith(".git/")) {
      pack(this.prefix, 0, state);
      this.shape.update(Buffer.from(this.prefix.buffer));
      return true;
    }
    const i = this.paths.length;
    if (i >= limit3)
      return false;
    if (i % 256 === 0)
      this.blocks.push(new BigUint64Array(fields * 256));
    pack(this.blocks[i >>> 8], i % 256 * fields, state);
    this.paths.push(path);
    this.prefix[0] = state.mode;
    this.prefix[1] = state.size;
    this.shape.update(Buffer.from(this.prefix.buffer, 0, 16));
    return true;
  }
  finish(names) {
    this.shapeId = this.shape.update(names).digest("hex");
  }
  get layout() {
    return this.shapeId;
  }
  bytes() {
    return Buffer.concat(this.blocks.map((x) => Buffer.from(x.buffer)), this.paths.length * fields * 8);
  }
  changes(previous, cutoff) {
    if (previous.length !== this.paths.length * fields * 8)
      return;
    const changed = [];
    for (let i = 0;i < this.paths.length; i++) {
      const block = this.blocks[i >>> 8], offset = i % 256 * fields, start = i * fields * 8;
      const row = Buffer.from(block.buffer, offset * 8, fields * 8);
      if (block[offset + 4] < cutoff && block[offset + 5] < cutoff && previous.subarray(start, start + row.length).equals(row))
        continue;
      changed.push(i);
      if (changed.length > 32)
        return;
    }
    return changed;
  }
  matches(i, s) {
    const a = new BigUint64Array(fields);
    pack(a, 0, s);
    return this.blocks[i >>> 8].subarray(i % 256 * fields, (i % 256 + 1) * fields).every((v, j) => v === a[j]);
  }
}
function readFileStamps(path, fileCount) {
  const size = fileCount * fields * 8;
  if (!Number.isSafeInteger(size) || size < 0 || size > maxStampBytes)
    return;
  return readObservation(path, size, true);
}
function patchWorkspace(store, cwd, tree, stats, changed, cache) {
  const read = (id) => ({ tree: store.json(id), children: new Map });
  const root = read(tree);
  const targets = [];
  for (const i of changed) {
    const path = stats.paths[i], names = path.split("/");
    let node = root;
    for (const name of names.slice(0, -1)) {
      let child = node.children.get(name);
      if (!child) {
        const entry = node.tree.entries.find((e) => e.name === name);
        if (entry?.kind !== "tree" || !entry.id)
          return;
        child = read(entry.id);
        node.children.set(name, child);
      }
      node = child;
    }
    const entry = node.tree.entries.find((e) => e.name === names.at(-1));
    if (entry?.kind !== "file" || !entry.id)
      return;
    const absolute = join40(cwd, path);
    if (realpathSync14(absolute) !== absolute)
      return;
    const state = lstatSync13(absolute, { bigint: true });
    if (!state.isFile() || !stats.matches(i, state))
      throw new Error("Workspace changed during incremental capture");
    targets.push({ entry, absolute, state });
  }
  const report = { count: 0 };
  let bytes = 0;
  for (const { entry, absolute, state } of targets) {
    const witness = cache.witness?.source(absolute, state);
    const sourceWitness = witness ? {} : undefined;
    const file = snapshotFile(store, absolute, report, { expected: state, json: /\.(json|jsonl|ndjson)$/i.test(absolute), io: cache.stats, sourceWitness });
    entry.id = store.putJson(file);
    if (sourceWitness?.sha256 && entry.id === hash4(canonical(file)))
      witness(sourceWitness.sha256);
    bytes += Number(state.size);
  }
  function publish(node) {
    for (const entry of node.tree.entries) {
      const child = node.children.get(entry.name);
      if (child)
        entry.id = publish(child);
    }
    return store.putJson(node.tree);
  }
  return { id: publish(root), files: targets.length, bytes, redactions: report.count };
}

// src/tree.ts
import { createHash as createHash21 } from "node:crypto";
import { execFileSync as execFileSync3 } from "node:child_process";
import { chmodSync as chmodSync3, existsSync as existsSync12, lstatSync as lstatSync14, mkdirSync as mkdirSync12, readdirSync as readdirSync6, readlinkSync as readlinkSync3, realpathSync as realpathSync15, statSync as statSync9, symlinkSync } from "node:fs";
import { basename as basename10, dirname as dirname17, join as join41, relative as relative4, resolve as resolve14 } from "node:path";
var ephemeralDirectories = new Set([
  ".venv",
  "venv",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  ".next",
  ".nuxt",
  "dist",
  "build",
  "target"
]);
var excludedDirectories = new Set([".git", ".agenti"]);
var excludedFiles = new Set(["auth.json", "credentials.json", ".DS_Store", "session.lock"]);
var gitOptions = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] };
function workspaceGit(workspace) {
  if (!existsSync12(join41(workspace, ".git")) && !process.env.GIT_DIR && !process.env.GIT_WORK_TREE)
    return null;
  const query = (...args) => execFileSync3("git", ["-c", "core.fsmonitor=false", "-C", workspace, "rev-parse", ...args], gitOptions).replace(/\n$/, "");
  try {
    const fields = ["--show-toplevel", "--absolute-git-dir", "--git-common-dir"];
    let paths = query(...fields).split(`
`);
    if (paths.length !== fields.length)
      paths = fields.map((field) => query(field));
    const [root, directory, common] = paths;
    return { root: realpathSync15(root), directory: realpathSync15(directory), common: realpathSync15(resolve14(workspace, common)) };
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error("Git executable or repository path is unavailable. Fix Git access or use cap pack --workspace-mode none to keep the session.");
    if (existsSync12(join41(workspace, ".git")))
      throw new Error("Unable to read workspace Git metadata. Fix Git access or use cap pack --workspace-mode none to keep the session.");
    return null;
  }
}
function readGitSelection(root, includeEphemeral = false) {
  return execFileSync3("git", [
    "-c",
    "core.fsmonitor=false",
    "-C",
    root,
    "ls-files",
    "-t",
    "--stage",
    "--cached",
    "--others",
    "--exclude-standard",
    ...includeEphemeral ? [] : [...ephemeralDirectories].map((name) => "--exclude=" + name + "/"),
    "-z"
  ], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 ** 2 });
}
function selectedPaths(absoluteRoot, scope, layout, observed, includeEphemeral = false) {
  if (scope !== "workspace")
    return;
  const git = layout === undefined ? workspaceGit(absoluteRoot) : layout;
  if (!git || git.root !== realpathSync15(absoluteRoot))
    return;
  const output = (observed ?? readGitSelection(absoluteRoot, includeEphemeral)).toString("utf8");
  const selected = new Set;
  for (const record of output.split("\x00")) {
    if (!record)
      continue;
    let file;
    if (record.startsWith("? "))
      file = record.slice(2);
    else {
      const separator = record.indexOf("\t");
      if (separator < 0)
        throw new Error("Unexpected Git index record");
      if (record.slice(2, 8) === "160000")
        throw new Error("Git submodules require their own agent image capture");
      file = record.slice(separator + 1);
    }
    selected.add(file);
    for (let dir = dirname17(file);dir !== "." && !selected.has(dir); dir = dirname17(dir))
      selected.add(dir);
  }
  return selected;
}
function exclusionReason(name, scope) {
  if (excludedDirectories.has(name))
    return name === ".git" && scope === "workspace" ? "git-metadata-separate" : "built-in-directory";
  if (scope === "resources" && name === "sessions")
    return "resource-sessions";
  if (name === ".env" || name.startsWith(".env.") && name !== ".env.example" || name === "auth.json" || name === "credentials.json")
    return "credential-file";
  if (excludedFiles.has(name))
    return "built-in-file";
  if (scope === "git" && (["worktrees", "gitdir", "commondir"].includes(name) || name.endsWith(".lock") || name.endsWith(".sample")))
    return "git-runtime-file";
}
function treeReason(local, kind, scope, selected, options) {
  const name = basename10(local);
  const protectedReason = exclusionReason(name, scope);
  if (protectedReason)
    return protectedReason;
  if (scope !== "git" && !options.includeEphemeral && !selected?.has(local)) {
    const parts = local.split("/");
    if (kind !== "directory")
      parts.pop();
    if (parts.some((part) => ephemeralDirectories.has(part)))
      return "ephemeral-directory";
  }
  if (selected && !selected.has(local))
    return "git-selection";
}
function selectedLink(root, path, local, options) {
  const target = readlinkSync3(path);
  if (containedLink(root, path, target))
    return portableLinkTarget(root, path, target);
  if (options.strictSymlinks)
    throw new Error("External symbolic link " + local + " (Symbolic link escapes destination)");
  return;
}
var omittedLink = (local) => ({
  path: local,
  kind: "link",
  action: "omit",
  explicit: false,
  source: { file: "built-in", rule: 0, pattern: "*" },
  reason: "external-symlink"
});
function omittedAllocation(root, decision, options) {
  if (decision.reason === "ephemeral-directory" && decision.kind === "directory")
    return { logicalBytes: 0, physicalBytes: 0, files: 0, allocationIncomplete: true };
  return pathAllocation(root, decision.path, false, undefined, decision.action === "omit" ? (path) => basename10(path) === ".git" || !options.includeEphemeral && ephemeralDirectories.has(basename10(path)) : undefined);
}
function planTree(root, largeFileBytes, scope, options = {}) {
  const absoluteRoot = resolve14(root);
  const selected = selectedPaths(absoluteRoot, scope, undefined, undefined, options.includeEphemeral);
  const files = [];
  const excluded = [];
  const policy = scope === "workspace" ? loadPolicy(absoluteRoot) : undefined;
  const decisions = [];
  const skippedExternalSymlinks = [];
  let directories = 0;
  let links = 0;
  const visit = (directory) => {
    const total = { logicalBytes: 0, physicalBytes: 0, files: 0 };
    for (const name of readdirSync6(directory).sort()) {
      const path = join41(directory, name);
      const local = relative4(absoluteRoot, path).split("\\").join("/");
      const state = lstatSync14(path);
      const kind = state.isSymbolicLink() ? "link" : state.isDirectory() ? "directory" : state.isFile() ? "file" : "special";
      const reason = treeReason(local, kind, scope, selected, options);
      let decision = policy?.decide(local, kind, reason) ?? {
        path: local,
        kind,
        action: reason ? "omit" : "keep",
        explicit: false,
        source: { file: "built-in", rule: 0, pattern: name },
        reason: reason ?? "default-keep"
      };
      if (decision.action === "keep" && kind === "link" && selectedLink(absoluteRoot, path, local, options) === undefined) {
        decision = omittedLink(local);
        skippedExternalSymlinks.push(local);
      }
      const row = { ...decision, logicalBytes: 0, physicalBytes: 0, files: 0 };
      decisions.push(row);
      let allocation;
      if (decision.action !== "keep") {
        excluded.push({ path: local, reason: decision.reason });
        allocation = omittedAllocation(absoluteRoot, decision, options);
      } else {
        assertName(name);
        if (kind === "directory") {
          directories++;
          allocation = visit(path);
        } else if (kind === "file") {
          files.push({ path: local, bytes: state.size });
          allocation = { logicalBytes: state.size, physicalBytes: state.blocks * 512, files: 1 };
        } else if (kind === "link") {
          links++;
          allocation = { logicalBytes: 0, physicalBytes: 0, files: 0 };
        } else
          throw new Error(`Unsupported file type ${local}`);
      }
      Object.assign(row, allocation);
      total.logicalBytes += allocation.logicalBytes;
      total.physicalBytes += allocation.physicalBytes;
      total.files += allocation.files;
      if (allocation.allocationIncomplete)
        total.allocationIncomplete = true;
    }
    return total;
  };
  visit(absoluteRoot);
  return {
    root: absoluteRoot,
    scope,
    selectedBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files,
    directories,
    links,
    excluded,
    decisions,
    skippedExternalSymlinks,
    selectedPhysicalBytes: decisions.filter((entry) => entry.action === "keep" && entry.kind === "file").reduce((sum, entry) => sum + entry.physicalBytes, 0),
    largeFiles: files.filter((file) => file.bytes >= largeFileBytes)
  };
}
function snapshotTree(store, root, report, scope = "workspace", include, cache, git, selection, children) {
  const absoluteRoot = resolve14(root);
  const selected = selectedPaths(absoluteRoot, scope, git, selection, report.includeEphemeral);
  const policy = scope === "workspace" ? loadPolicy(absoluteRoot) : undefined;
  const decisions = [];
  const key = cache?.tree(absoluteRoot, scope, policy?.sources ?? []);
  const allocations = policy && !include ? new Map : undefined;
  const visit = (directory, prefix = "", directoryStat = statSync9(directory, { bigint: true })) => {
    const total = { logicalBytes: 0, physicalBytes: 0, files: 0 };
    const account = (path, allocation) => {
      allocations.set(path, allocation);
      total.logicalBytes += allocation.logicalBytes;
      total.physicalBytes += allocation.physicalBytes;
      total.files += allocation.files;
      if (allocation.allocationIncomplete)
        total.allocationIncomplete = true;
    };
    const entries = [];
    const known = children?.(prefix);
    const names = (known ? known.filter((name) => lstatSync14(join41(directory, name), { throwIfNoEntry: false })) : readdirSync6(directory)).sort();
    cache?.witness?.directory(directory, directoryStat, names);
    for (const name of names) {
      const path = join41(directory, name);
      const local = (prefix ? prefix + "/" + name : name).replaceAll("\\", "/");
      if (include && !include(local))
        continue;
      const before = lstatSync14(path, { bigint: true });
      if (allocations && before.isFile()) {
        account(local, { logicalBytes: Number(before.size), physicalBytes: Number(before.blocks) * 512, files: 1 });
      }
      const kind = before.isSymbolicLink() ? "link" : before.isDirectory() ? "directory" : before.isFile() ? "file" : "special";
      const reason = treeReason(local, kind, scope, selected, report);
      if (policy) {
        const decision = policy.decide(local, kind, reason);
        decisions.push(decision);
        if (decision.action !== "keep") {
          if (allocations && !before.isFile())
            account(local, omittedAllocation(absoluteRoot, decision, report));
          report.excluded.push(local);
          continue;
        }
      } else if (reason) {
        report.excluded.push(local);
        continue;
      }
      assertName(name);
      if (before.isSymbolicLink()) {
        const target = selectedLink(absoluteRoot, path, local, report);
        if (target === undefined) {
          const label = scope === "workspace" ? local : scope === "git" ? ".git/" + local : "resources/" + local;
          (report.skippedExternalSymlinks ??= []).push(label);
          report.excluded.push(local);
          if (policy)
            decisions[decisions.length - 1] = omittedLink(local);
          if (allocations)
            account(local, { logicalBytes: 0, physicalBytes: 0, files: 0 });
          continue;
        }
        if (allocations)
          account(local, { logicalBytes: 0, physicalBytes: 0, files: 0 });
        entries.push({ name, kind: "link", target });
      } else if (before.isDirectory()) {
        entries.push({ name, kind: "tree", id: visit(path, local, before) });
        if (allocations)
          account(local, allocations.get(local));
      } else if (before.isFile()) {
        const json = /\.(json|jsonl|ndjson)$/i.test(name);
        const gitConfig = scope === "git" && name.startsWith("config");
        const transform = Number(json) + 2 * Number(gitConfig);
        const prior = report.count;
        let id = key && cache?.reuse(key, local, before, transform, report);
        if (!id) {
          const observed = Date.now();
          const witness = cache?.witness?.source(path, before);
          const sourceWitness = witness ? {} : undefined;
          const file = snapshotFile(store, path, report, { json, gitConfig, expected: before, io: cache?.stats, sourceWitness });
          id = store.putJson(file);
          if (sourceWitness?.sha256 && id === createHash21("sha256").update(canonical(file)).digest("hex")) {
            witness(sourceWitness.sha256);
          }
          if (key)
            cache?.captured(key, local, before, transform, id, file, report.count - prior, observed);
        }
        entries.push({ name, kind: "file", id });
      } else
        throw new Error(`Unsupported file type ${local}`);
    }
    const after = prefix ? lstatSync14(directory, { bigint: true }) : statSync9(directory, { bigint: true });
    if (!after.isDirectory() || !sameFileStat(directoryStat, after))
      throw new Error(`Directory changed during capture ${directory}`);
    if (prefix)
      allocations?.set(prefix, total);
    return store.putJson({ kind: "tree", mode: Number(directoryStat.mode & 0o777n), entries });
  };
  const tree = visit(absoluteRoot);
  if (policy && !include) {
    const manifest = createPolicyManifest(absoluteRoot, decisions, policy, allocations);
    for (const contract of manifest.rebuilds)
      for (const lock of contract.locks) {
        const decision = decisions.find((entry) => entry.path === lock.path);
        if (!decision || decision.action !== "keep")
          throw new Error(`Rebuild lock must be kept in the image ${lock.path}`);
      }
    report.policyManifest = manifest;
  }
  return tree;
}
function snapshotGit(store, workspace, report, cache, layout) {
  if (!existsSync12(join41(workspace, ".git")))
    return;
  const decision = loadPolicy(workspace).decide(".git", "directory", "git-metadata-separate");
  if (decision.explicit && decision.action === "omit")
    return;
  const git = layout === undefined ? workspaceGit(workspace) : layout;
  if (!git)
    throw new Error("Unable to read workspace Git metadata");
  const { directory, common } = git;
  if (existsSync12(join41(common, "objects/info/alternates")))
    throw new Error("Git alternate object stores must be made self-contained before capture");
  if (common === directory)
    return snapshotTree(store, common, report, "git", undefined, cache);
  const privateRef = /^(?:logs\/)?refs\/(?:bisect|worktree|rewritten)(?:\/|$)/;
  const shared = snapshotTree(store, common, report, "git", (path) => path !== "logs/HEAD" && !privateRef.test(path), cache);
  const local = snapshotTree(store, directory, report, "git", undefined, cache);
  function overlay(sharedId, localId, prefix) {
    const base = store.json(sharedId);
    const current = store.json(localId);
    const merged = new Map(base.entries.map((entry) => [entry.name, entry]));
    for (const entry of current.entries) {
      const path = prefix + entry.name;
      const previous = merged.get(entry.name);
      if (previous?.kind === "tree" && entry.kind === "tree" && ["refs", "logs", "logs/refs"].includes(path)) {
        merged.set(entry.name, { ...entry, id: overlay(previous.id, entry.id, path + "/") });
      } else {
        merged.set(entry.name, entry);
      }
    }
    return store.putJson({ ...current, entries: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, "en")) });
  }
  return overlay(shared, local, "");
}
function restoreTree(store, treeId, root, mappings = [], deferredModes, relocateFile) {
  const modes = deferredModes ?? [];
  const links = [];
  const visit = (id, directory) => {
    mkdirSync12(directory);
    const tree = store.json(id);
    if (tree.mode !== undefined) {
      if (!Number.isInteger(tree.mode) || tree.mode < 0 || tree.mode > 511)
        throw new Error("Invalid directory mode");
      modes.push([directory, tree.mode]);
    }
    for (const entry of tree.entries) {
      assertName(entry.name);
      const path = join41(directory, entry.name);
      if (!inside(root, path))
        throw new Error("Tree path escapes destination");
      if (entry.kind === "tree")
        visit(entry.id, path);
      else if (entry.kind === "link") {
        if (!entry.target || !inside(root, resolve14(dirname17(path), entry.target)))
          throw new Error("Symbolic link escapes destination");
        links.push({ path, target: entry.target });
      } else {
        const file = store.json(entry.id);
        restoreFile(store, file, path, !relocateFile || relocateFile(relative4(root, path)) ? mappings : []);
      }
    }
  };
  visit(treeId, root);
  for (const link of links) {
    if (existsSync12(link.path))
      throw new Error("Duplicate symbolic link");
    symlinkSync(link.target, link.path);
  }
  for (const link of links)
    assertContainedLink(root, link.path, link.target);
  if (!deferredModes)
    for (const [path, mode] of modes.reverse())
      chmodSync3(path, mode);
}

// src/workspace-observation.ts
import { createHash as createHash22 } from "node:crypto";
import { spawnSync as spawnSync2 } from "node:child_process";
import { fileURLToPath as fileURLToPath4 } from "node:url";
import { existsSync as existsSync13, lstatSync as lstatSync15, readdirSync as readdirSync7, realpathSync as realpathSync16 } from "node:fs";
import { endianness } from "node:os";
import { join as join42 } from "node:path";
function observeWorkspace(root, layout, sinceMs, stopAtEphemeral = false) {
  const absolute = realpathSync16(root);
  if (layout && (layout.root !== absolute || layout.directory !== join42(absolute, ".git") || layout.common !== layout.directory))
    return;
  if (!layout && existsSync13(join42(absolute, ".git")))
    return;
  if (process.platform === "darwin") {
    const observer = fileURLToPath4(new URL("../lib/workspace-stat-darwin", import.meta.url));
    if (existsSync13(observer)) {
      const args = sinceMs === undefined ? [absolute] : [absolute, String(sinceMs)];
      if (stopAtEphemeral) {
        if (sinceMs === undefined)
          args.push("");
        args.push(...ephemeralDirectories);
      }
      const run = spawnSync2(observer, args, { encoding: "utf8", maxBuffer: 64 * 1024, timeout: 30000 });
      if (!run.error && run.status === 0) {
        const end = run.stdout.indexOf(`
`) + 1;
        const match = /^([0-9a-f]{64}) (\d+) (\d+) (\d+) (\d+)\n$/.exec(run.stdout.slice(0, end));
        if (match) {
          const [observedFiles, observedDirectories, logicalBytes, newestChangeMs] = match.slice(2).map(Number);
          if ([observedFiles, observedDirectories, logicalBytes, newestChangeMs].every(Number.isSafeInteger)) {
            const result = { digest: "darwin-fts-v1/" + match[1], observedFiles, observedDirectories, logicalBytes, newestChangeMs };
            const tail = run.stdout.slice(end);
            if (!tail)
              return result;
            const parts = tail.split("\x00");
            if (sinceMs !== undefined && parts.shift() === "paths" && parts.pop() === "" && parts.length <= 32 && parts.every((path) => path === absolute || path.startsWith(absolute + "/")))
              return { ...result, recent: parts };
            return;
          }
        }
      }
      if (run.status === 4 || run.status === 5 || run.status === 6)
        return;
    }
  }
  return walkWorkspace(absolute, sinceMs, stopAtEphemeral);
}
function walkWorkspace(absolute, sinceMs, stopAtEphemeral) {
  const cutoff = sinceMs === undefined ? undefined : BigInt(sinceMs) * 1000000n;
  let recent = cutoff === undefined ? undefined : [];
  let recentBytes = 0n;
  function collect(path, state) {
    if (!recent || cutoff === undefined || state.mtimeNs < cutoff && state.ctimeNs < cutoff)
      return;
    if (state.isFile())
      recentBytes += state.size;
    if (recent.length >= 32 || recentBytes > 1024n * 1024n)
      recent = undefined;
    else
      recent.push(path);
  }
  let fileStamps = new WorkspaceFileStamps;
  function remember(path, state) {
    if (fileStamps && !fileStamps.observe(path, state))
      fileStamps = undefined;
  }
  const names = createHash22("sha256"), stats = createHash22("sha256");
  const packed = new BigUint64Array(7 * 256);
  const bytes = Buffer.from(packed.buffer);
  let fields = 0, newest = 0n, observedFiles = 0, observedDirectories = 0, logicalBytes = 0;
  const append = (s) => {
    packed[fields++] = s.dev;
    packed[fields++] = s.ino;
    packed[fields++] = s.mode;
    packed[fields++] = s.size;
    packed[fields++] = s.mtimeNs;
    packed[fields++] = s.ctimeNs;
    packed[fields++] = s.nlink;
    if (s.mtimeNs > newest)
      newest = s.mtimeNs;
    if (s.ctimeNs > newest)
      newest = s.ctimeNs;
    if (fields === packed.length) {
      stats.update(bytes);
      fields = 0;
    }
  };
  const walk = (directory, relative, before) => {
    if (!before.isDirectory())
      return false;
    remember(relative, before);
    append(before);
    observedDirectories++;
    collect(directory, before);
    const children = readdirSync7(directory).sort();
    if (children.some((name) => name.includes("�")))
      return false;
    names.update(relative + "\x00" + children.join("\x00") + "\x00\x00");
    for (const name of children) {
      const path = join42(directory, name), s = lstatSync15(path, { bigint: true });
      if (s.isDirectory()) {
        if (stopAtEphemeral && ephemeralDirectories.has(name))
          return false;
        if (!walk(path, relative ? relative + "/" + name : name, s))
          return false;
      } else if (s.isFile()) {
        remember(relative ? relative + "/" + name : name, s);
        collect(path, s);
        append(s);
        observedFiles++;
        logicalBytes += Number(s.size);
      } else
        return false;
    }
    return sameFileStat(before, lstatSync15(directory, { bigint: true }));
  };
  try {
    if (!walk(absolute, "", lstatSync15(absolute, { bigint: true })))
      return;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP", "EACCES", "EPERM"].includes(error.code ?? ""))
      return;
    throw error;
  }
  if (!Number.isSafeInteger(logicalBytes))
    return;
  if (fields)
    stats.update(bytes.subarray(0, fields * 8));
  const nameDigest = names.digest();
  fileStamps?.finish(nameDigest);
  const digest = createHash22("sha256").update("workspace-observation-v2/" + endianness() + "/").update(nameDigest).update(stats.digest()).digest("hex");
  return { digest, fileStamps, ...recent ? { recent } : {}, observedFiles, observedDirectories, logicalBytes, newestChangeMs: Number((newest + 999999n) / 1000000n) };
}

// src/workspace-checkpoint.ts
var hash5 = (data) => createHash23("sha256").update(data).digest("hex");
var revision;
function captureRevision() {
  return revision ??= hash5(JSON.stringify([fileCaptureRevision, ...["tree.ts", "workspace-delta.ts", "workspace-observation.ts", "workspace-checkpoint.ts"].map((name) => hash5(readFileSync8(new URL("../src/" + name, import.meta.url))))]));
}
function capturedTotals(stats) {
  return { files: stats.hits + stats.misses, bytes: stats.sourceLogicalBytes };
}
function totalDifference(start, end) {
  return { files: end.files - start.files, bytes: end.bytes - start.bytes };
}
var numeric = (x) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
function validCounts(value) {
  return !!value && [value.files, value.bytes, value.count, value.excluded].every(numeric);
}
function gitPaths(cwd, paths) {
  const directory = join43(cwd, ".git");
  return paths.filter((path) => path === directory || path.startsWith(directory + "/"));
}
function stateValue(state) {
  return [state.dev, state.ino, state.mode, state.size, state.nlink, state.ctimeNs, state.mtimeNs].join("/");
}
var directoryValue = (state, names) => stateValue(state) + "/dir/" + hash5(JSON.stringify(names));
var fileValue = (state, digest) => stateValue(state) + "/source/" + digest;

class CapturedWindow {
  values = new Map;
  cutoff;
  bytes = 0n;
  constructor(sinceMs) {
    this.cutoff = BigInt(sinceMs) * 1000000n;
  }
  needs(state) {
    return this.values.size < 32 && (state.mtimeNs >= this.cutoff || state.ctimeNs >= this.cutoff);
  }
  directory(path, state, names) {
    if (this.needs(state))
      this.values.set(path, directoryValue(state, names));
  }
  source(path, state) {
    if (!this.needs(state) || this.bytes + state.size > 1024n * 1024n)
      return;
    this.bytes += state.size;
    return (digest) => {
      this.values.set(path, fileValue(state, digest));
    };
  }
  covered(paths) {
    const values = paths.map((path) => this.values.get(path));
    if (values.some((value) => value === undefined))
      return;
    return { paths: hash5(JSON.stringify(paths)), contents: hash5(JSON.stringify(values)) };
  }
  proof(paths, cwd) {
    const complete = this.covered(paths);
    return complete && { ...complete, git: this.covered(gitPaths(cwd, paths)) };
  }
}

class WorkspaceCheckpoint {
  store;
  path;
  key;
  cwd;
  layout;
  first;
  gitInventory;
  selection;
  recordedAt;
  prior;
  witness;
  checked;
  constructor(store, path, key, cwd, layout, first, gitInventory, selection, recordedAt, prior) {
    this.store = store;
    this.path = path;
    this.key = key;
    this.cwd = cwd;
    this.layout = layout;
    this.first = first;
    this.gitInventory = gitInventory;
    this.selection = selection;
    this.recordedAt = recordedAt;
    this.prior = prior;
    if (first.newestChangeMs >= recordedAt - 1000)
      this.witness = new CapturedWindow(recordedAt - 1000);
  }
  static observe(store, cwd, layout, ref, expected) {
    if (existsSync14(join43(cwd, ".capsule-policy.json")) || existsSync14(join43(cwd, ".capsuleignore")) || existsSync14(join43(cwd, ".agentgo-policy.json")) || existsSync14(join43(cwd, ".agentgoignore")))
      return;
    try {
      const started = Date.now();
      const revision = captureRevision();
      const key = hash5(JSON.stringify([revision, realpathSync17(cwd), ref, layout, process.platform, process.arch]));
      const path = join43(store.root, "observations", "workspaces", key + ".json");
      let prior;
      if (expected)
        try {
          const row = readReceipt(path);
          if (row) {
            const { entry, digest } = row;
            if (entry && digest === hash5(JSON.stringify(entry)) && entry.key === key && entry.image === expected && numeric(entry.recordedAt) && entry.recordedAt <= started && validCounts(entry.workspace) && validCounts(entry.git))
              prior = entry;
          }
        } catch {}
      const first = observeWorkspace(cwd, layout, prior?.window ? prior.recordedAt - 1000 : undefined, true);
      if (!first)
        return;
      const inventory = layout ? readGitSelection(cwd) : undefined;
      return new WorkspaceCheckpoint(store, path, key, cwd, layout, first, inventory, inventory ? hash5(inventory) : "", started, prior);
    } catch {
      return;
    }
  }
  checkWindow(entry, io) {
    const cutoff = entry.recordedAt - 1000;
    if (this.first.newestChangeMs < cutoff)
      return true;
    if (!entry.window)
      return false;
    return this.checkPaths(this.first.recent, entry.window, io);
  }
  checkPaths(paths, proof, io) {
    if (!paths || !proof || hash5(JSON.stringify(paths)) !== proof.paths)
      return false;
    const values = [];
    let sourceBytes = 0n;
    for (const path of paths) {
      if (realpathSync17(path) !== path)
        return false;
      const state = lstatSync16(path, { bigint: true });
      if (state.isDirectory()) {
        values.push(directoryValue(state, readdirSync8(path).sort()));
        if (!sameFileStat(state, lstatSync16(path, { bigint: true })))
          return false;
      } else if (state.isFile()) {
        io.racy++;
        sourceBytes += state.size;
        if (sourceBytes > 1024n * 1024n)
          return false;
        values.push(fileValue(state, hashFile2(path, state, io)));
      } else
        return false;
    }
    return hash5(JSON.stringify(values)) === proof.contents;
  }
  get stampPath() {
    return join43(this.store.root, "observations", "file-stamps", this.key);
  }
  read(expected, cache) {
    const entry = this.prior;
    if (!expected || !entry || entry.image !== expected || entry.selection !== this.selection)
      return;
    let image, changed;
    const stamps = this.first.fileStamps;
    try {
      if (entry.observation === this.first.digest) {
        if (!this.checkWindow(entry, cache.stats))
          return;
      } else {
        if (!entry.files || !stamps || entry.workspace.count || entry.files.layout !== stamps.layout)
          return;
        if (entry.window && !this.checkPaths(this.first.recent && gitPaths(this.cwd, this.first.recent), entry.window.git, cache.stats))
          return;
        const prior = readFileStamps(this.stampPath, stamps.paths.length);
        if (!prior || hash5(prior) !== entry.files.sha256)
          return;
        changed = stamps.changes(prior, BigInt(entry.recordedAt - 1000) * 1000000n);
        if (!changed?.length)
          return;
      }
      if (!hasVerifiedGraph(this.store, expected))
        return;
      this.store.verifiedPath(expected);
      image = this.store.image(expected);
      if (image.cwd !== this.cwd || image.workspaceMode && image.workspaceMode !== "full" || entry.workspace.excluded + entry.git.excluded > image.redactions.excluded.length || entry.workspace.count + entry.git.count > image.redactions.count)
        return;
    } catch {
      return;
    }
    let patch;
    if (changed && stamps) {
      cache.witness = this.witness;
      patch = patchWorkspace(this.store, this.cwd, image.workspace, stamps, changed, cache);
      if (!patch)
        return;
      this.checked = observeWorkspace(this.cwd, this.layout, this.witness ? this.recordedAt - 1000 : undefined, true);
      if (this.checked?.digest !== this.first.digest || this.layout && hash5(readGitSelection(this.cwd)) !== this.selection)
        throw new Error("Workspace changed during incremental capture");
    }
    const excluded = image.redactions.excluded;
    return {
      image,
      patch,
      workspace: entry.workspace,
      git: entry.git,
      workspaceExcluded: excluded.slice(0, entry.workspace.excluded),
      gitExcluded: entry.git.excluded ? excluded.slice(-entry.git.excluded) : []
    };
  }
  remember(image, workspace, git) {
    const racy = this.first.newestChangeMs >= this.recordedAt - 1000;
    if (racy && !this.witness || !hasVerifiedGraph(this.store, image))
      return;
    const final = this.checked ?? observeWorkspace(this.cwd, this.layout, racy ? this.recordedAt - 1000 : undefined, true);
    if (!final || final.digest !== this.first.digest || !this.checked && this.layout && hash5(readGitSelection(this.cwd)) !== this.selection)
      return;
    const window = racy && final.recent ? this.witness?.proof(final.recent, this.cwd) : undefined;
    if (racy && !window)
      return;
    const entry = {
      key: this.key,
      image,
      observation: final.digest,
      selection: this.selection,
      recordedAt: this.recordedAt,
      workspace,
      git,
      ...window ? { window } : {}
    };
    const stamps = final.fileStamps;
    if (stamps?.layout && stamps.paths.length >= 128) {
      const bytes = stamps.bytes();
      if (writeObservation(this.stampPath, bytes))
        entry.files = { layout: stamps.layout, sha256: hash5(bytes) };
    }
    writeReceipt(this.path, { entry, digest: hash5(JSON.stringify(entry)) });
  }
}

// src/codex-receiver.ts
import { createHash as createHash24 } from "node:crypto";
import { readFileSync as readFileSync9 } from "node:fs";
import { join as join44 } from "node:path";
import { parse as parse2 } from "smol-toml";
function configuredProvider(home) {
  let text;
  try {
    text = readFileSync9(join44(home, "config.toml"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT")
      return "openai";
    throw error;
  }
  let config;
  try {
    config = parse2(text);
  } catch {
    throw new Error("Cannot read Codex config.toml. Repair its TOML syntax and retry the import.");
  }
  const profile = typeof config.profile === "string" ? config.profile : undefined;
  const named = profile && typeof config.profiles === "object" && config.profiles !== null && Object.hasOwn(config.profiles, profile) ? config.profiles[profile] : undefined;
  const provider = (named && typeof named === "object" && "model_provider" in named ? named.model_provider : undefined) ?? config.model_provider ?? "openai";
  if (typeof provider !== "string" || !provider.trim())
    throw new Error("Codex config.toml needs a nonempty model_provider identifier.");
  return provider;
}
function object6(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function chatEvent(item) {
  if (!Array.isArray(item.content))
    return;
  const parts = item.content.filter(object6);
  if (item.type === "AgentMessage") {
    const message = parts.filter((p) => p.type === "Text" && typeof p.text === "string").map((p) => p.text).join("");
    return message ? { type: "agent_message", message, ...item.phase ? { phase: item.phase } : {} } : undefined;
  }
  if (item.type !== "UserMessage")
    return;
  let offset = 0;
  const elements = [];
  const texts = [];
  for (const part of parts) {
    if (part.type !== "text" || typeof part.text !== "string")
      continue;
    for (const el of Array.isArray(part.text_elements) ? part.text_elements : []) {
      if (object6(el) && object6(el.byte_range) && typeof el.byte_range.start === "number" && typeof el.byte_range.end === "number")
        elements.push({ ...el, byte_range: { start: offset + el.byte_range.start, end: offset + el.byte_range.end } });
    }
    texts.push(part.text);
    offset += Buffer.byteLength(part.text);
  }
  const images = parts.filter((p) => p.type === "image" && typeof p.image_url === "string").map((p) => p.image_url);
  const local_images = parts.filter((p) => p.type === "local_image" && typeof p.path === "string").map((p) => p.path);
  if (!texts.join("") && !images.length && !local_images.length)
    return;
  return { type: "user_message", message: texts.join(""), text_elements: elements, images, local_images };
}
function* codexReceiverRows(rows, home, changes) {
  const provider = configuredProvider(home);
  let header;
  let paginated = false;
  const counts = new Map;
  function shouldEmit(event, derived) {
    if (!["user_message", "agent_message"].includes(String(event.type)))
      return true;
    const value = [event.message, event.phase ?? "", event.images ?? [], event.local_images ?? []];
    const key = String(event.type) + createHash24("sha256").update(JSON.stringify(value)).digest("hex");
    const difference = counts.get(key) ?? 0;
    const next = difference + (derived ? 1 : -1);
    if (next === 0)
      counts.delete(key);
    else
      counts.set(key, next);
    return derived ? difference >= 0 : difference <= 0;
  }
  for (const row of rows) {
    const payload = row.payload;
    if (!header) {
      if (row.type !== "session_meta" || !object6(payload))
        throw new Error("Codex Desktop import needs a rollout header.");
      header = payload;
      paginated = header.history_mode === "paginated";
      if (paginated)
        changes.push("Materialized the Codex conversation as file-backed chat history for the new session.");
      if (header.model_provider !== provider || header.source !== "cli")
        changes.push("Registered the imported conversation with the receiving Codex provider " + provider + " as an interactive thread.");
      yield { ...row, payload: { ...header, model_provider: provider, source: "cli", ...paginated ? { history_mode: "legacy" } : {} } };
      continue;
    }
    if (row.type === "event_msg" && object6(payload)) {
      if (paginated && (payload.type === "task_started" || payload.type === "turn_started"))
        counts.clear();
      if (paginated && !shouldEmit(payload, false))
        continue;
      const rebind = typeof header.forked_from_id === "string" && payload.thread_id === header.forked_from_id;
      const settings = payload.type === "thread_settings_applied" && object6(payload.thread_settings) ? payload.thread_settings : undefined;
      yield rebind || settings ? { ...row, payload: {
        ...payload,
        ...rebind ? { thread_id: header.id } : {},
        ...settings ? { thread_settings: { ...settings, model_provider_id: provider } } : {}
      } } : row;
      if (paginated && payload.type === "item_completed" && object6(payload.item)) {
        const event = chatEvent(payload.item);
        if (event && shouldEmit(event, true))
          yield { ...row, payload: event };
      }
    } else
      yield row;
  }
}

// src/attach.ts
import { constants as constants9, chmodSync as chmodSync4, copyFileSync as copyFileSync3, cpSync, linkSync as linkSync5, lstatSync as lstatSync17, mkdirSync as mkdirSync13, readdirSync as readdirSync9, readlinkSync as readlinkSync4, realpathSync as realpathSync18, renameSync as renameSync7, rmdirSync, symlinkSync as symlinkSync2, unlinkSync as unlinkSync7 } from "node:fs";
import { basename as basename11, dirname as dirname18, join as join45, relative as relative5, resolve as resolve15 } from "node:path";

// src/workspace-mode.ts
var scaffolding = ["AGENTS.md", "CLAUDE.md", ".agents/skills", ".pi/skills", ".dsh/skills", ".claude/skills"];
function workspaceFilter(mode, include = []) {
  if (!["full", "skeleton", "none"].includes(mode))
    throw new Error("Unknown workspace mode");
  if (include.length && mode !== "skeleton")
    throw new Error("--include requires skeleton mode");
  for (const path of include)
    for (const part of path.split("/")) {
      assertName(part);
      if (part.toLowerCase() === ".git")
        throw new Error("Skeleton paths cannot include Git metadata");
    }
  const paths = [...scaffolding, ...include];
  return (path) => mode === "full" || mode === "skeleton" && paths.some((p) => p === path || path.startsWith(p + "/") || p.startsWith(path + "/"));
}
var skillRoots = ["skills", ".agents/skills", ".pi/skills", ".dsh/skills", ".claude/skills"];
function skillsOnly(path) {
  return skillRoots.some((p) => p === path || p.startsWith(path + "/") || path.startsWith(p + "/"));
}
var projectMetadata = ["AGENTS.md", "CLAUDE.md", ...skillRoots.slice(1)];
function metadataChildren(prefix, includeTopLevelSkills = false) {
  if (skillRoots.some((path) => path === prefix || prefix.startsWith(path + "/")))
    return;
  const start = prefix ? prefix + "/" : "";
  const roots = includeTopLevelSkills ? [...projectMetadata, "skills"] : projectMetadata;
  return [...new Set(roots.filter((path) => path.startsWith(start)).map((path) => path.slice(start.length).split("/")[0]))];
}
function filterTree(store, id, accept, mappings = [], prefix = "") {
  const node = store.json(id);
  const entries = [];
  for (const entry of node.entries) {
    const path = prefix ? prefix + "/" + entry.name : entry.name;
    if (!accept(path))
      continue;
    if (entry.kind === "tree")
      entries.push({ ...entry, id: filterTree(store, entry.id, accept, mappings, path) });
    else if (entry.kind === "file" && mappings.length)
      entries.push({ ...entry, id: relocateFileNode(store, entry.id, mappings) });
    else
      entries.push(entry);
  }
  return store.putJson({ ...node, entries });
}
function skillResources(store, project, resource, keepInstructions = false) {
  const folders = new Map;
  const trees = new Map;
  function tree(id) {
    let node = trees.get(id);
    if (!node) {
      node = store.json(id);
      trees.set(id, node);
    }
    return node;
  }
  function read(root, path) {
    let current = root;
    for (const name of path.split("/")) {
      const entry = tree(current).entries.find((item) => item.name === name);
      if (!entry || entry.kind !== "tree")
        return;
      current = entry.id;
    }
    for (const entry of tree(current).entries)
      if (entry.kind === "tree")
        folders.set(entry.name, entry);
  }
  for (const path of skillRoots)
    if (resource)
      read(resource, path);
  for (const path of skillRoots.slice(1))
    read(project, path);
  const entries = [];
  if (keepInstructions) {
    for (const name of ["AGENTS.md", "CLAUDE.md"]) {
      const find = (id) => tree(id).entries.find((e) => e.name === name && e.kind === "file");
      const entry = find(project) ?? (resource ? find(resource) : undefined);
      if (entry)
        entries.push(entry);
    }
  }
  if (folders.size) {
    const id = store.putJson({ kind: "tree", entries: [...folders.values()].sort((a, b) => a.name < b.name ? -1 : 1) });
    entries.push({ name: "skills", kind: "tree", id });
  }
  return entries.length ? store.putJson({ kind: "tree", entries }) : undefined;
}

// src/attach.ts
var stat = (path) => lstatSync17(path, { throwIfNoEntry: false });
function realDirectory(path) {
  if (!stat(path)?.isDirectory() || realpathSync18(path) !== path)
    throw new Error("Expected an existing directory without symlink traversal: " + path);
}
function directories(root, path, create) {
  let current = root;
  for (const part of relative5(root, path).split("/").filter(Boolean)) {
    current = join45(current, part);
    const state = stat(current);
    if (!state && create)
      mkdirSync13(current, { mode: 448 });
    else if (!state?.isDirectory())
      throw new Error("Resource path must be a directory: " + current);
  }
}
function bootstrapResources(resources, workspace, harness, receiver, sourceHarness) {
  const added = [];
  const nativeRoots = harness === "claude" ? [".claude/skills"] : harness === "codex" ? [".agents/skills"] : [harness === "dsh" ? ".dsh/skills" : ".pi/skills", ".agents/skills"];
  const projectSkills = harness === "claude" ? ".claude/skills" : ".agents/skills";
  for (const name of ["AGENTS.md", "CLAUDE.md"]) {
    if (receiver && stat(join45(receiver, name)))
      continue;
    if (resources && stat(join45(resources, name))?.isFile() && !stat(join45(workspace, name)))
      copyFileSync3(join45(resources, name), join45(workspace, name), constants9.COPYFILE_EXCL);
    if (stat(join45(workspace, name))?.isFile())
      added.push(name);
  }
  if (sourceHarness && sourceHarness !== harness && (harness === "claude" || sourceHarness === "claude")) {
    const [sourceName, destinationName] = harness === "claude" ? ["AGENTS.md", "CLAUDE.md"] : ["CLAUDE.md", "AGENTS.md"];
    const origin = join45(workspace, sourceName), target = join45(workspace, destinationName);
    if (stat(origin)?.isFile() && !stat(target) && !(receiver && stat(join45(receiver, destinationName)))) {
      copyFileSync3(origin, target, constants9.COPYFILE_EXCL);
      added.push(destinationName);
    }
  }
  const roots = [
    ...skillRoots.slice(1).map((prefix) => ({ base: workspace, prefix })),
    ...resources ? skillRoots.map((prefix) => ({ base: resources, prefix })) : []
  ];
  for (const { base, prefix } of roots) {
    const source = join45(base, prefix);
    if (!stat(source)?.isDirectory())
      continue;
    directories(base, source, false);
    for (const name of readdirSync9(source).sort()) {
      const skill = join45(source, name);
      if (!stat(skill)?.isDirectory() || !stat(join45(skill, "SKILL.md"))?.isFile())
        continue;
      if (receiver && nativeRoots.some((p) => stat(join45(receiver, p, name))))
        continue;
      const active = nativeRoots.find((p) => stat(join45(workspace, p, name)));
      if (active) {
        const path = join45(active, name);
        if (!added.includes(path))
          added.push(path);
        continue;
      }
      const path = join45(projectSkills, name);
      directories(workspace, join45(workspace, projectSkills), true);
      const validate = (dir) => {
        for (const child of readdirSync9(dir)) {
          const source = join45(dir, child), state = lstatSync17(source);
          if (state.isDirectory())
            validate(source);
          else if (state.isSymbolicLink())
            assertContainedLink(skill, source, readlinkSync4(source));
          else if (!state.isFile())
            throw new Error("Unsupported skill resource");
        }
      };
      validate(skill);
      cpSync(skill, join45(workspace, path), { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
      added.push(path);
    }
  }
  return added;
}
function overlay(staged, target, sidecar, policy, bootstrap, modes) {
  if (!["fail", "backup", "skip-workspace"].includes(policy))
    throw new Error("Invalid attach conflict policy");
  realDirectory(target);
  if (lstatSync17(staged).dev !== lstatSync17(target).dev)
    throw new Error("Choose an attach state directory on the project filesystem for atomic backups and installation");
  const source = join45(staged, "workspace");
  const receipt = { policy, added: [], backedUp: [], skipped: [] };
  const ops = [];
  const lock = join45(target, ".agent-go-attach.lock");
  mkdirSync13(lock, { mode: 448 });
  let held = true;
  const release = () => {
    if (held) {
      rmdirSync(lock);
      held = false;
    }
  };
  const backups = [], added = [];
  const undo = (container) => {
    for (const op of added)
      if (op.dir)
        chmodSync4(join45(target, op.local), 448);
    for (const op of [...added].reverse()) {
      const dest = join45(target, op.local);
      if (op.dir)
        rmdirSync(dest);
      else
        unlinkSync7(dest);
    }
    for (const local of [...backups].reverse())
      renameSync7(join45(container, "backups", local), join45(target, local));
  };
  try {
    const inspect = (prefix) => {
      for (const name of readdirSync9(join45(source, prefix)).sort()) {
        const local = join45(prefix, name);
        if (name.toLowerCase() === ".git" || name === ".agent-go-attach.lock")
          throw new Error("Reserved overlay path " + local);
        if (policy === "skip-workspace" && !bootstrap.some((path) => path === local || local.startsWith(path + "/") || path.startsWith(local + "/"))) {
          receipt.skipped.push(local);
          continue;
        }
        const item = lstatSync17(join45(source, local)), dest = stat(join45(target, local));
        if (dest && item.isDirectory() !== dest.isDirectory())
          throw new Error("Attach file/directory conflict: " + local);
        if (dest && !item.isDirectory() && policy !== "backup")
          throw new Error("Attach conflict: " + local);
        if (!dest || !item.isDirectory())
          ops.push({ local, dir: item.isDirectory(), exists: !!dest });
        if (item.isDirectory())
          inspect(local);
      }
    };
    inspect("");
    for (const op of ops) {
      const src = join45(source, op.local), dest = join45(target, op.local);
      directories(target, dirname18(dest), false);
      if (op.exists) {
        const backup = join45(staged, "backups", op.local);
        mkdirSync13(dirname18(backup), { recursive: true, mode: 448 });
        renameSync7(dest, backup);
        backups.push(op.local);
        receipt.backedUp.push(op.local);
      }
      if (op.dir)
        mkdirSync13(dest, { mode: 448 });
      else if (lstatSync17(src).isSymbolicLink())
        symlinkSync2(readlinkSync4(src), dest);
      else
        linkSync5(src, dest);
      added.push(op);
      receipt.added.push(op.local);
    }
    for (const op of added)
      if (!op.dir && lstatSync17(join45(target, op.local)).isSymbolicLink())
        assertContainedLink(target, join45(target, op.local), readlinkSync4(join45(target, op.local)));
    for (const op of [...added].reverse())
      if (op.dir)
        chmodSync4(join45(target, op.local), modes.get(join45(source, op.local)) ?? lstatSync17(join45(source, op.local)).mode & 511);
    return { receipt, release, rollback: (published = false) => undo(published ? sidecar : staged) };
  } catch (error) {
    try {
      undo(staged);
    } finally {
      release();
    }
    throw error;
  }
}
function attachRoot(path, sidecar, store) {
  const target = realpathSync18(resolve15(path));
  realDirectory(target);
  const physical = (path) => {
    const parent = dirname18(path);
    return stat(path) ? realpathSync18(path) : join45(physical(parent), basename11(path));
  };
  sidecar = physical(resolve15(sidecar));
  store = physical(resolve15(store));
  if (inside(target, sidecar) || inside(sidecar, target) || inside(target, store) || inside(store, target) || inside(sidecar, store) || inside(store, sidecar))
    throw new Error("Attach project, state directory and Store must be disjoint");
  return target;
}

// src/platform.ts
import { createHash as createHash25 } from "node:crypto";
function platformTransition(source) {
  const target = { os: process.platform, arch: process.arch };
  const changed = !!source && (target.os !== source.os || target.arch !== source.arch);
  const notice = changed ? `[Capsule host change] This workspace moved from ${source.os}/${source.arch} to ${target.os}/${target.arch}. Commands run with the receiving host's executables, environment and permissions.` : undefined;
  return { source: source ?? null, target, changed, ...notice ? { notice } : {} };
}
function* appendPlatformNotice(rows, notice, harness, image, todos) {
  const checklist = todos?.length ? "Current checkpoint tasks: " + JSON.stringify(todos) : undefined;
  if (!notice && !checklist) {
    yield* rows;
    return;
  }
  const text = [notice, checklist].filter(Boolean).join(`
`);
  const content = [{ type: "text", text }];
  const digest = createHash25("sha256").update(image).update("\x00").update(text).digest("hex");
  const id = "capsule-context-" + digest.slice(0, 32);
  let leaf = null, lastClaude;
  let seq = 0, turn = 0, time = 0, taskState;
  for (const row of rows) {
    yield row;
    if (harness === "pi" && row.type !== "session" && typeof row.id === "string")
      leaf = row.id;
    if (harness === "claude" && !row.isSidechain && typeof row.uuid === "string")
      lastClaude = row;
    if (harness === "dsh") {
      if (typeof row.seq === "number")
        seq = row.seq + 1;
      if (typeof row.time === "number")
        time = row.time;
      const data = row.data;
      if (row.type === "turn/start") {
        turn = Number(data.turn);
        taskState = undefined;
      }
      if (row.type === "todo/write")
        taskState = data?.todos;
    }
  }
  const timestamp = "2000-01-01T00:00:00.000Z";
  if (harness === "pi") {
    yield { type: "custom_message", id, parentId: leaf, timestamp, customType: "capsule:checkpoint", display: false, content };
  } else if (harness === "codex") {
    if (notice)
      yield { timestamp, type: "response_item", payload: { type: "message", role: "developer", content: [{ type: "input_text", text: notice }] } };
    if (checklist)
      yield { timestamp, type: "response_item", payload: {
        type: "message",
        role: "user",
        content: [{ type: "input_text", text: `<environment_context>
` + checklist + `
</environment_context>` }]
      } };
  } else if (harness === "claude") {
    if (!lastClaude)
      throw new Error("Cannot add receiver context to a Claude transcript without a main branch");
    const uuid = [digest.slice(0, 8), digest.slice(8, 12), "8" + digest.slice(13, 16), "a" + digest.slice(17, 20), digest.slice(20, 32)].join("-");
    yield {
      type: "user",
      uuid,
      parentUuid: lastClaude.uuid,
      sessionId: lastClaude.sessionId,
      cwd: lastClaude.cwd,
      version: lastClaude.version,
      timestamp,
      isSidechain: false,
      isMeta: true,
      userType: "external",
      message: { role: "user", content }
    };
  } else {
    turn++;
    const step = 1;
    const event = (type, data) => ({ type, data, seq: seq++, time });
    yield event("turn/start", { turn });
    yield event("step/start", { turn, step });
    yield { ...event("user/message", { id, role: "user", source: { kind: "plugin:capsule", form: "notice", summary: "Imported checkpoint context" }, content }), surfaceOp: "append" };
    yield event("step/end", { turn, step });
    if (taskState !== undefined)
      yield event("todo/write", { todos: taskState });
    yield event("turn/end", { turn, reason: { kind: "completed" } });
  }
}

// src/image.ts
import { createHash as createHash28, randomUUID as randomUUID13 } from "node:crypto";
import { lstatSync as lstatSync18, realpathSync as realpathSync19, rmdirSync as rmdirSync2, chmodSync as chmodSync5, closeSync as closeSync26, existsSync as existsSync15, mkdirSync as mkdirSync14, mkdtempSync as mkdtempSync8, openSync as openSync26, readFileSync as readFileSync12, renameSync as renameSync8, rmSync as rmSync11, writeFileSync as writeFileSync13 } from "node:fs";
import { homedir as homedir6, tmpdir as tmpdir8 } from "node:os";
import { dirname as dirname20, isAbsolute as isAbsolute9, join as join48, resolve as resolve20 } from "node:path";

// src/adapter.ts
import { mkdtempSync as mkdtempSync7, readFileSync as readFileSync10, rmSync as rmSync10 } from "node:fs";
import { tmpdir as tmpdir7 } from "node:os";
import { join as join46, resolve as resolve16 } from "node:path";
function captureSessionSpool(harness, runtime, session, leafId, caller) {
  const adapter = getHarnessAdapter(harness);
  if (caller && !adapter.caller)
    throw new Error("Unsupported active caller in " + adapter.id);
  const directory = mkdtempSync7(join46(tmpdir7(), "agent-go-capture-"));
  try {
    const original = resolve16(session);
    const input = caller ? adapter.caller.checkpoint(original, directory, caller) : original;
    const checkpoint = typeof input === "string" ? undefined : input;
    const selected = typeof input === "string" ? input : input.path;
    if (checkpoint)
      assertStamp(original, checkpoint.sourceStamp);
    const spool = adapter.parse({ session: selected, directory, original, leafId, runtime, checkpoint });
    if (checkpoint)
      assertStamp(original, checkpoint.sourceStamp);
    return spool;
  } catch (error) {
    rmSync10(directory, { recursive: true, force: true });
    throw error;
  }
}
function captureSession(harness, runtime, session, leafId) {
  const spool = captureSessionSpool(harness, runtime, session, leafId);
  try {
    if (spool.artifactsPath)
      throw new Error("Use the streaming save API to capture session artifact files");
    return {
      harness,
      harnessVersion: spool.harnessVersion,
      ...spool.nativeExtensions ? { nativeExtensions: spool.nativeExtensions } : {},
      native: readFileSync10(spool.nativePath, "utf8"),
      context: {
        ...JSON.parse(readFileSync10(spool.headerPath, "utf8")),
        messages: [...rowsFromFile(spool.messagesPath)]
      },
      ...spool.messagePositionsPath ? { messagePositions: [...rowsFromFile(spool.messagePositionsPath)] } : {},
      model: JSON.parse(readFileSync10(spool.modelPath, "utf8")),
      notes: spool.notes,
      ...leafId ? { leafId } : {}
    };
  } finally {
    rmSync10(spool.directory, { recursive: true, force: true });
  }
}

// src/context-spool.ts
import { closeSync as closeSync25, openSync as openSync25, writeFileSync as writeFileSync12 } from "node:fs";
import { StringDecoder as StringDecoder3 } from "node:string_decoder";
class JsonReader {
  decoder = new StringDecoder3("utf8");
  input;
  text = "";
  index = 0;
  ended = false;
  constructor(path) {
    this.input = fileBuffers(path);
  }
  peek() {
    while (this.index === this.text.length && !this.ended) {
      const next = this.input.next();
      this.text = next.done ? this.decoder.end() : this.decoder.write(next.value);
      this.index = 0;
      this.ended = Boolean(next.done);
    }
    return this.text[this.index] ?? "";
  }
  take() {
    const value = this.peek();
    if (value)
      this.index++;
    return value;
  }
  whitespace() {
    while (this.peek() && /\s/.test(this.peek()))
      this.take();
  }
  expect(value) {
    this.whitespace();
    if (this.take() !== value)
      throw new Error(`Invalid context JSON, expected ${value}`);
  }
  value() {
    this.whitespace();
    const parts = [];
    let part = "";
    let bytes = 0;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    let started = false;
    const flush = () => {
      bytes += Buffer.byteLength(part);
      if (bytes > MAX_SESSION_RECORD_BYTES)
        throw new Error("Context value exceeds 64 MiB streaming record bound");
      parts.push(part);
      part = "";
    };
    while (this.peek()) {
      const character = this.peek();
      if (started && !quoted && depth === 0 && /[\s,\]}:]/.test(character))
        break;
      this.take();
      part += character;
      started = true;
      if (quoted) {
        if (escaped)
          escaped = false;
        else if (character === "\\")
          escaped = true;
        else if (character === '"')
          quoted = false;
      } else if (character === '"')
        quoted = true;
      else if (character === "[" || character === "{")
        depth++;
      else if (character === "]" || character === "}")
        depth--;
      if (part.length >= 64 * 1024)
        flush();
    }
    flush();
    return JSON.parse(parts.join(""));
  }
  close() {
    this.input.return?.();
  }
}
function spoolContextFile(source, headerPath, messagesPath) {
  const reader = new JsonReader(source);
  const output = openSync25(messagesPath, "wx", 384);
  const head = Object.create(null);
  let messages = false;
  try {
    reader.expect("{");
    reader.whitespace();
    while (reader.peek() !== "}") {
      const key = reader.value();
      if (typeof key !== "string")
        throw new Error("Context key must be a string");
      reader.expect(":");
      if (key === "messages") {
        if (messages)
          throw new Error("Context has duplicate messages arrays");
        messages = true;
        reader.expect("[");
        reader.whitespace();
        while (reader.peek() !== "]") {
          writeAll(output, JSON.stringify(reader.value()) + `
`);
          reader.whitespace();
          if (reader.peek() === "]")
            break;
          reader.expect(",");
          reader.whitespace();
          if (reader.peek() === "]")
            throw new Error("Invalid context JSON trailing comma");
        }
        reader.expect("]");
      } else {
        head[key] = reader.value();
        boundedJson(head, "View header");
      }
      reader.whitespace();
      if (reader.peek() === "}")
        break;
      reader.expect(",");
      reader.whitespace();
      if (reader.peek() === "}")
        throw new Error("Invalid context JSON trailing comma");
    }
    reader.expect("}");
    reader.whitespace();
    if (reader.peek())
      throw new Error("Context JSON has trailing content");
    if (!messages)
      throw new Error("Capture view must contain a messages array");
    writeFileSync12(headerPath, boundedJson(head, "View header"), { flag: "wx", mode: 384 });
  } finally {
    closeSync25(output);
    reader.close();
  }
}

// src/dialect-stream.ts
import { createHash as createHash26 } from "node:crypto";

// src/tool-paths.ts
import { isAbsolute as isAbsolute7, resolve as resolve17 } from "node:path";
import { fileURLToPath as fileURLToPath5 } from "node:url";
function relocateBuiltinPaths(source, name, args, cwd, bindings) {
  const fields = harnessDialects[source].pathFields(name);
  let result = args;
  const audit = [];
  for (const key of fields) {
    const original = args[key];
    if (typeof original !== "string")
      continue;
    let path = original;
    if (source === "pi") {
      path = path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, " ");
      if (path.startsWith("@"))
        path = path.slice(1);
    }
    const homeRelative = path === "~" || path.startsWith("~/");
    if (homeRelative) {
      if (!bindings.sourceHome)
        return { args, audit, unavailable: "Source home binding was not captured; historical home-relative tool path is not executable in the target." };
      path = resolve17(bindings.sourceHome, path === "~" ? "." : path.slice(2));
      if (!bindings.pathMappings?.some(([root]) => inside(root, path)))
        return { args, audit, unavailable: "Source home-relative tool path is outside the captured workspace/resources; target HOME was not substituted." };
    }
    if (source === "pi" && path.startsWith("file://"))
      path = fileURLToPath5(path);
    const absolute = isAbsolute7(path) ? resolve17(path) : resolve17(bindings.sourceCwd ?? cwd, path);
    if (bindings.sourceHome && inside(bindings.sourceHome, absolute) && !bindings.pathMappings?.some(([from, to]) => inside(from, absolute) || inside(to, absolute))) {
      return { args, audit, unavailable: "Historical tool path is inside the source home but outside captured workspace/resources; no target home path was substituted." };
    }
    const mapped = relocateText(absolute, bindings.pathMappings ?? []);
    if (mapped !== original) {
      if (result === args)
        result = { ...args };
      result[key] = mapped;
      audit.push(`Resolved ${source}.${name} ${key} using captured workspace/home bindings.`);
    }
  }
  return { args: result, audit };
}

// src/codex-patch.ts
function parseCodexPatch(input) {
  let lines = input.trim().replaceAll(`\r
`, `
`).split(`
`);
  if (lines.length >= 4 && ["<<EOF", "<<'EOF'", '<<"EOF"'].includes(lines[0]) && lines.at(-1).endsWith("EOF"))
    lines = lines.slice(1, -1);
  if (lines.shift()?.trim() !== "*** Begin Patch" || lines.pop()?.trim() !== "*** End Patch")
    throw new Error("Invalid Codex patch envelope");
  const marker = "*** Environment ID: ";
  const first = lines[0]?.trimStart();
  const environmentId = first?.startsWith(marker) ? first.slice(marker.length).trim() : undefined;
  if (environmentId !== undefined) {
    if (!environmentId)
      throw new Error("Empty Codex patch environment ID");
    lines.shift();
  }
  const files = [];
  for (let i = 0;i < lines.length; ) {
    const head = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(lines[i++].trim());
    if (!head)
      throw new Error("Unknown Codex patch file header");
    const [, kind, path] = head;
    if (kind === "Delete") {
      files.push({ kind, path });
      continue;
    }
    if (kind === "Add") {
      let content = "";
      while (i < lines.length && lines[i].startsWith("+"))
        content += lines[i++].slice(1) + `
`;
      files.push({ kind, path, content });
      continue;
    }
    const move = lines[i]?.startsWith("*** Move to: ") ? lines[i++].slice(13) : undefined;
    const chunks = [];
    while (i < lines.length && !lines[i].startsWith("*** ")) {
      if (lines[i] === "") {
        i++;
        continue;
      }
      const line = lines[i], marker = line === "@@" || line.startsWith("@@ ");
      if (!marker && chunks.length)
        throw new Error("Codex update requires another @@ marker");
      if (marker)
        i++;
      const chunk = { before: [], after: [], eof: false, ...marker && line.length > 3 ? { anchor: line.slice(3) } : {} };
      while (i < lines.length) {
        const diff = lines[i], prefix = diff[0];
        if (diff === "*** End of File") {
          chunk.eof = true;
          i++;
          break;
        }
        if (diff !== "" && prefix !== " " && prefix !== "+" && prefix !== "-")
          break;
        i++;
        if (prefix !== "+")
          chunk.before.push(diff.slice(1));
        if (prefix !== "-")
          chunk.after.push(diff.slice(1));
      }
      if (!chunk.before.length && !chunk.after.length)
        throw new Error("Empty Codex patch hunk");
      chunks.push(chunk);
    }
    if (!chunks.length)
      throw new Error("Empty Codex file update");
    files.push({ kind: "Update", path, move, chunks });
  }
  if (!files.length)
    throw new Error("Empty Codex patch");
  return { files, environmentId };
}
var CODEX_PATCH_PROGRAM = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const files = JSON.parse(process.argv[1]);
const readText = file => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));
const normalize = line => line.trim()
  .replace(/[‐‑‒–—―−]/gu, '-').replace(/[‘’‚‛]/gu, "'").replace(/[“”„‟]/gu, '"')
  .replace(/[\u00a0\u2002-\u200a\u202f\u205f\u3000]/gu, ' ');
function search(lines, pattern, start, eof) {
  if (!pattern.length) return start;
  if (pattern.length > lines.length) return -1;
  const from = eof ? lines.length - pattern.length : start;
  for (const fold of [x=>x, x=>x.trimEnd(), x=>x.trim(), normalize]) {
    for (let i=from; i+pattern.length<=lines.length; i++) {
      if (pattern.every((line,j)=>fold(line)===fold(lines[i+j]))) return i;
    }
  }
  return -1;
}
function updated(file) {
  const lines = readText(file.path).split('\n');
  if(lines.at(-1)==='') lines.pop();
  const replacements = [];
  let cursor = 0;
  for (const chunk of file.chunks) {
    if (chunk.anchor !== undefined) {
      const found = search(lines,[chunk.anchor],cursor,false);
      if (found<0) throw Error('Missing section context');
      cursor = found+1;
    }
    let before=chunk.before, after=chunk.after;
    if (!before.length) {
      replacements.push({at:lines.length-(lines.at(-1)===''?1:0),count:0,after});
      continue;
    }
    let at=search(lines,before,cursor,chunk.eof);
    if (at<0 && before.at(-1)==='') {
      before=before.slice(0,-1);
      if (after.at(-1)==='') after=after.slice(0,-1);
      at=search(lines,before,cursor,chunk.eof);
    }
    if (at<0) throw Error('Missing edit context');
    replacements.push({at,count:before.length,after});
    cursor=at+before.length;
  }
  replacements.sort((a,b)=>a.at-b.at);
  let output=lines;
  for (const {at,count,after} of replacements.reverse())
    output=output.slice(0,at).concat(after,output.slice(at+count));
  if (output.at(-1)!=='') output.push('');
  return output.join('\n');
}
// Codex verifies readable deletion targets and update contexts before the
// write phase. I/O failures during the subsequent ordered writes can be partial.
for (const file of files) {
  if (file.kind==='Delete') readText(file.path);
  if (file.kind==='Update') updated(file);
}
for (const file of files) {
  if (file.kind==='Delete') {
    fs.unlinkSync(file.path);
    continue;
  }
  const destination=file.move??file.path;
  const text=file.kind==='Add'?file.content:updated(file);
  if(file.kind==='Add'||file.move) fs.mkdirSync(path.dirname(destination),{recursive:true});
  fs.writeFileSync(destination,text);
  if(file.move) fs.unlinkSync(file.path);
}
`.trim();

// src/tool-dialects.ts
import { isAbsolute as isAbsolute8, resolve as resolve18 } from "node:path";

// src/tool-dialects-edit.ts
var PI_EDIT_PROGRAM = `
/**
 * Portable simultaneous edit algorithm derived from Pi 90ed3e3 edit-diff.ts.
 * MIT License
 *
 * Copyright (c) 2025 Mario Zechner
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
/**
 * Shared diff computation utilities for the edit and similar tools.
 */
function normalizeToLF(text) {
    return text.replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n");
}
/**
 * Apply replacements matched in \`normalizeToLF(originalContent)\` to \`originalContent\` itself.
 * Text outside the replaced ranges keeps its bytes, including its line endings. Line breaks in
 * the new text get the line ending of the line where the replaced range starts. The result,
 * normalized to LF, equals the replacements applied to the normalized content.
 */
function applyReplacementsToOriginal(originalContent, replacements) {
    // Only CRLF changes length when normalizing: the LF of the n-th CRLF (at original offset p) is at
    // p - n in the normalized text. Adding the number of CRLFs before a normalized offset gives the
    // original offset, and a range that covers that LF covers the whole CRLF.
    let crlfBefore = 0;
    let nextCrlf = originalContent.indexOf("\\r\\n");
    const toOriginal = (offset) => {
        while (nextCrlf !== -1 && nextCrlf - crlfBefore < offset) {
            crlfBefore++;
            nextCrlf = originalContent.indexOf("\\r\\n", nextCrlf + 2);
        }
        return offset + crlfBefore;
    };
    const parts = [];
    let endsWithCr = false;
    const push = (part) => {
        if (part.length === 0)
            return;
        // A CR before a seam and an LF after it would merge into one CRLF line break, for example a kept
        // lone CR followed by inserted text that starts with LF, or both sides of a deleted range. Adding
        // an LF turns the CR into a CRLF of its own, so the written file has the line breaks the diff shows.
        if (endsWithCr && part[0] === "\\n")
            parts.push("\\n");
        parts.push(part);
        endsWithCr = part[part.length - 1] === "\\r";
    };
    let position = 0;
    for (const replacement of replacements) {
        const start = toOriginal(replacement.matchIndex);
        push(originalContent.slice(position, start));
        const ending = getLineEndingAt(originalContent, start);
        push(ending === "\\n" ? replacement.newText : replacement.newText.replaceAll("\\n", ending));
        position = toOriginal(replacement.matchIndex + replacement.matchLength);
    }
    push(originalContent.slice(position));
    return parts.join("");
}
/**
 * Line ending of the line containing \`offset\`: its own LF or CRLF, or that of the line before
 * for an unterminated last line. A lone CR only counts in files without any LF (classic Mac
 * line endings); elsewhere it is more likely a control character inside a line.
 */
function getLineEndingAt(content, offset) {
    let lineFeed = content.indexOf("\\n", offset);
    if (lineFeed === -1)
        lineFeed = content.lastIndexOf("\\n", offset);
    if (lineFeed === -1)
        return content.includes("\\r") ? "\\r" : "\\n";
    return content[lineFeed - 1] === "\\r" ? "\\r\\n" : "\\n";
}
/**
 * Normalize text for fuzzy matching. Applies progressive transformations:
 * - Strip trailing whitespace from each line
 * - Normalize smart quotes to ASCII equivalents
 * - Normalize Unicode dashes/hyphens to ASCII hyphen
 * - Normalize special Unicode spaces to regular space
 */
function normalizeForFuzzyMatch(text) {
    return (text
        .normalize("NFKC")
        // Strip trailing whitespace per line
        .split("\\n")
        .map((line) => line.trimEnd())
        .join("\\n")
        // Smart single quotes → '
        .replace(/[\\u2018\\u2019\\u201A\\u201B]/g, "'")
        // Smart double quotes → "
        .replace(/[\\u201C\\u201D\\u201E\\u201F]/g, '"')
        // Various dashes/hyphens → -
        // U+2010 hyphen, U+2011 non-breaking hyphen, U+2012 figure dash,
        // U+2013 en-dash, U+2014 em-dash, U+2015 horizontal bar, U+2212 minus
        .replace(/[\\u2010\\u2011\\u2012\\u2013\\u2014\\u2015\\u2212]/g, "-")
        // Special spaces → regular space
        // U+00A0 NBSP, U+2002-U+200A various spaces, U+202F narrow NBSP,
        // U+205F medium math space, U+3000 ideographic space
        .replace(/[\\u00A0\\u2002-\\u200A\\u202F\\u205F\\u3000]/g, " "));
}
function splitLinesWithEndings(content) {
    return content.match(/[^\\n]*\\n|[^\\n]+/g) ?? [];
}
function getLineSpans(content) {
    let offset = 0;
    return splitLinesWithEndings(content).map((line) => {
        const span = { start: offset, end: offset + line.length };
        offset = span.end;
        return span;
    });
}
function getReplacementLineRange(lines, replacement) {
    const replacementStart = replacement.matchIndex;
    const replacementEnd = replacement.matchIndex + replacement.matchLength;
    let startLine = -1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (replacementStart >= line.start && replacementStart < line.end) {
            startLine = i;
            break;
        }
    }
    if (startLine === -1) {
        throw new Error("Replacement range is outside the base content.");
    }
    let endLine = startLine;
    while (endLine < lines.length && lines[endLine].end < replacementEnd) {
        endLine++;
    }
    if (endLine >= lines.length) {
        throw new Error("Replacement range is outside the base content.");
    }
    return { startLine, endLine: endLine + 1 };
}
function applyReplacements(content, replacements, offset = 0) {
    let result = content;
    for (let i = replacements.length - 1; i >= 0; i--) {
        const replacement = replacements[i];
        const matchIndex = replacement.matchIndex - offset;
        result =
            result.substring(0, matchIndex) + replacement.newText + result.substring(matchIndex + replacement.matchLength);
    }
    return result;
}
/**
 * Turn replacements matched against \`baseContent\` into replacements of
 * \`originalContent\` that keep unchanged line blocks from the original.
 *
 * This is useful when \`baseContent\` is a normalized view of the original. Each
 * replacement is widened to the lines it actually touches, and those touched
 * lines are rewritten from the normalized base; all other lines keep their
 * original text. The actual replacement ranges drive preservation so
 * duplicate normalized lines cannot be aligned to the wrong occurrence.
 */
function widenReplacementsToLines(originalContent, baseContent, replacements) {
    const originalLines = getLineSpans(originalContent);
    const baseLines = getLineSpans(baseContent);
    if (originalLines.length !== baseLines.length) {
        throw new Error("Cannot preserve unchanged lines because the base content has a different line count.");
    }
    const groups = [];
    const sortedReplacements = [...replacements].sort((a, b) => a.matchIndex - b.matchIndex);
    for (const replacement of sortedReplacements) {
        const range = getReplacementLineRange(baseLines, replacement);
        const current = groups[groups.length - 1];
        if (current && range.startLine < current.endLine) {
            current.endLine = Math.max(current.endLine, range.endLine);
            current.replacements.push(replacement);
            continue;
        }
        groups.push({ ...range, replacements: [replacement] });
    }
    return groups.map((group) => {
        const groupStartOffset = baseLines[group.startLine].start;
        const groupEndOffset = baseLines[group.endLine - 1].end;
        const originalStart = originalLines[group.startLine].start;
        return {
            matchIndex: originalStart,
            matchLength: originalLines[group.endLine - 1].end - originalStart,
            newText: applyReplacements(baseContent.slice(groupStartOffset, groupEndOffset), group.replacements, groupStartOffset),
        };
    });
}
/**
 * Find oldText in content, trying exact match first, then fuzzy match.
 * When fuzzy matching is used, the returned contentForReplacement is the
 * fuzzy-normalized version of the content (trailing whitespace stripped,
 * Unicode quotes/dashes normalized to ASCII).
 */
function fuzzyFindText(content, oldText) {
    // Try exact match first
    const exactIndex = content.indexOf(oldText);
    if (exactIndex !== -1) {
        return {
            found: true,
            index: exactIndex,
            matchLength: oldText.length,
            usedFuzzyMatch: false,
            contentForReplacement: content,
        };
    }
    // Try fuzzy match - work entirely in normalized space
    const fuzzyContent = normalizeForFuzzyMatch(content);
    const fuzzyOldText = normalizeForFuzzyMatch(oldText);
    const fuzzyIndex = fuzzyContent.indexOf(fuzzyOldText);
    if (fuzzyIndex === -1) {
        return {
            found: false,
            index: -1,
            matchLength: 0,
            usedFuzzyMatch: false,
            contentForReplacement: content,
        };
    }
    // When fuzzy matching, return offsets in normalized space. Callers can use
    // the normalized content to compute replacements, then decide how much of
    // that normalized output should be written back.
    return {
        found: true,
        index: fuzzyIndex,
        matchLength: fuzzyOldText.length,
        usedFuzzyMatch: true,
        contentForReplacement: fuzzyContent,
    };
}
function countOccurrences(content, oldText) {
    const fuzzyContent = normalizeForFuzzyMatch(content);
    const fuzzyOldText = normalizeForFuzzyMatch(oldText);
    return fuzzyContent.split(fuzzyOldText).length - 1;
}
function getNotFoundError(path, editIndex, totalEdits) {
    if (totalEdits === 1) {
        return new Error(\`Could not find the exact text in \${path}. The old text must match exactly including all whitespace and newlines.\`);
    }
    return new Error(\`Could not find edits[\${editIndex}] in \${path}. The oldText must match exactly including all whitespace and newlines.\`);
}
function getDuplicateError(path, editIndex, totalEdits, occurrences) {
    if (totalEdits === 1) {
        return new Error(\`Found \${occurrences} occurrences of the text in \${path}. The text must be unique. Please provide more context to make it unique.\`);
    }
    return new Error(\`Found \${occurrences} occurrences of edits[\${editIndex}] in \${path}. Each oldText must be unique. Please provide more context to make it unique.\`);
}
function getEmptyOldTextError(path, editIndex, totalEdits) {
    if (totalEdits === 1) {
        return new Error(\`oldText must not be empty in \${path}.\`);
    }
    return new Error(\`edits[\${editIndex}].oldText must not be empty in \${path}.\`);
}
function getNoChangeError(path, totalEdits) {
    if (totalEdits === 1) {
        return new Error(\`No changes made to \${path}. The replacement produced identical content. This might indicate an issue with special characters or the text not existing as expected.\`);
    }
    return new Error(\`No changes made to \${path}. The replacements produced identical content.\`);
}
/**
 * Apply one or more exact-text replacements to LF-normalized content.
 *
 * All edits are matched against the same original content. Replacements are
 * then applied in reverse order so offsets remain stable. If any edit needs
 * fuzzy matching, the operation runs in fuzzy-normalized content space and then
 * overlays those line-level changes onto the original content so unchanged line
 * blocks keep their original bytes.
 */
function applyEditsToNormalizedContent(normalizedContent, edits, path) {
    const normalizedEdits = edits.map((edit) => ({
        oldText: normalizeToLF(edit.oldText),
        newText: normalizeToLF(edit.newText),
    }));
    for (let i = 0; i < normalizedEdits.length; i++) {
        if (normalizedEdits[i].oldText.length === 0) {
            throw getEmptyOldTextError(path, i, normalizedEdits.length);
        }
    }
    const initialMatches = normalizedEdits.map((edit) => fuzzyFindText(normalizedContent, edit.oldText));
    const usedFuzzyMatch = initialMatches.some((match) => match.usedFuzzyMatch);
    const replacementBaseContent = usedFuzzyMatch ? normalizeForFuzzyMatch(normalizedContent) : normalizedContent;
    const matchedEdits = [];
    for (let i = 0; i < normalizedEdits.length; i++) {
        const edit = normalizedEdits[i];
        const matchResult = fuzzyFindText(replacementBaseContent, edit.oldText);
        if (!matchResult.found) {
            throw getNotFoundError(path, i, normalizedEdits.length);
        }
        const occurrences = countOccurrences(replacementBaseContent, edit.oldText);
        if (occurrences > 1) {
            throw getDuplicateError(path, i, normalizedEdits.length, occurrences);
        }
        matchedEdits.push({
            editIndex: i,
            matchIndex: matchResult.index,
            matchLength: matchResult.matchLength,
            newText: edit.newText,
        });
    }
    matchedEdits.sort((a, b) => a.matchIndex - b.matchIndex);
    for (let i = 1; i < matchedEdits.length; i++) {
        const previous = matchedEdits[i - 1];
        const current = matchedEdits[i];
        if (previous.matchIndex + previous.matchLength > current.matchIndex) {
            throw new Error(\`edits[\${previous.editIndex}] and edits[\${current.editIndex}] overlap in \${path}. Merge them into one edit or target disjoint regions.\`);
        }
    }
    const baseContent = normalizedContent;
    const replacements = usedFuzzyMatch
        ? widenReplacementsToLines(normalizedContent, replacementBaseContent, matchedEdits)
        : matchedEdits;
    const newContent = applyReplacements(baseContent, replacements);
    if (baseContent === newContent) {
        throw getNoChangeError(path, normalizedEdits.length);
    }
    return { baseContent, newContent, replacements };
}

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const input = JSON.parse(process.argv[1]);
const file = fs.realpathSync(input.path);
const descriptor = fs.openSync(file, 'r');
let temporary;
try {
    const before = fs.fstatSync(descriptor, {bigint:true});
    if (!before.isFile()) throw new Error('Edit target must be a regular file');
    const raw = fs.readFileSync(descriptor, 'utf8');
    const bom = raw.startsWith('\\uFEFF') ? '\\uFEFF' : '';
    const content = bom ? raw.slice(1) : raw;
    const normalized = normalizeToLF(content);
    const applied = applyEditsToNormalizedContent(normalized, input.edits, input.path);
    const output = bom + (content === normalized ? applied.newContent : applyReplacementsToOriginal(content, applied.replacements));
    temporary = path.join(path.dirname(file), '.agent-go-edit-' + randomUUID() + '.tmp');
    fs.writeFileSync(temporary, output, {flag:'wx', mode:Number(before.mode & 511n)});
    fs.chmodSync(temporary, Number(before.mode & 511n));
    const current = fs.statSync(file, {bigint:true});
    const after = fs.fstatSync(descriptor, {bigint:true});
    for (const key of ['dev','ino','size','mtimeNs','ctimeNs']) {
        if (before[key] !== current[key] || before[key] !== after[key]) throw new Error('Edit source changed concurrently');
    }
    fs.renameSync(temporary, file);
    temporary = undefined;
    process.stdout.write('Successfully replaced ' + input.edits.length + ' block(s) in ' + input.path + '.\\n');
} finally {
    fs.closeSync(descriptor);
    if (temporary !== undefined) fs.rmSync(temporary, {force:true});
}
`;

// src/tool-dialects-dsh-edit.ts
var DSH_EDIT_PROGRAM = `
/**
 * Portable DSH literal edit semantics from fs-local/fsio.ts at 39163dd.
 * Copyright (c) 2026 DeepSeek. MIT License.
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const input = JSON.parse(process.argv[1]);
const file = fs.realpathSync(input.path);
const descriptor = fs.openSync(file, 'r');
let temporary;
try {
    const before = fs.fstatSync(descriptor, {bigint:true});
    if (!before.isFile()) throw new Error('FS_NOT_REGULAR_FILE');
    const bytes = fs.readFileSync(descriptor);
    if (bytes.includes(0)) throw new Error('FS_NOT_TEXT');
    const raw = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
    const sample = raw.slice(0,4096);
    const crlfCount = sample.split('\\r\\n').length - 1;
    const lfCount = sample.split('\\n').length - 1 - crlfCount;
    const useCrlf = crlfCount > lfCount;
    const normalize = text => text.replaceAll('\\r\\n','\\n');
    let edited = normalize(raw);
    for (const change of input.edits ?? [input]) {
        const oldText = normalize(change.old_string);
        const newText = normalize(change.new_string);
        if (!oldText.length) throw new Error('FS_EDIT_NOT_FOUND');
        let count = 0;
        for (let cursor=0;;) {
            const found = edited.indexOf(oldText,cursor);
            if (found<0) break;
            count++;
            cursor=found+oldText.length;
        }
        if (!count) throw new Error('FS_EDIT_NOT_FOUND');
        if (!change.replace_all && count>1) throw new Error('FS_AMBIGUOUS_EDIT');
        edited = edited.split(oldText).join(newText);
    }
    const output = useCrlf ? normalize(edited).split('\\n').join('\\r\\n') : edited;
    temporary = path.join(path.dirname(file), '.agent-go-edit-' + randomUUID() + '.tmp');
    fs.writeFileSync(temporary,output,{flag:'wx',mode:Number(before.mode & 511n)});
    fs.chmodSync(temporary,Number(before.mode & 511n));
    const current = fs.statSync(file,{bigint:true});
    const after = fs.fstatSync(descriptor,{bigint:true});
    for (const key of ['dev','ino','size','mtimeNs','ctimeNs']) {
        if (before[key]!==current[key] || before[key]!==after[key]) throw new Error('Edit source changed concurrently');
    }
    fs.renameSync(temporary,file);
    temporary=undefined;
    process.stdout.write('Applied imported DSH literal replacement.\\n');
} finally {
    fs.closeSync(descriptor);
    if (temporary!==undefined) fs.rmSync(temporary,{force:true});
}
`;

// src/tool-dialects.ts
function defaultBuiltinTools(harness) {
  return harnessDialects[harness].defaults;
}
function builtinSourceNames(harness) {
  return harnessDialects[harness].names;
}
function builtinFieldShape(input) {
  if (!object7(input))
    return input;
  const output = {};
  for (const key of ["type", "properties", "items", "required", "oneOf", "anyOf", "allOf", "additionalProperties", "$ref", "$defs", "definitions", "prefixItems"].sort()) {
    if (!Object.hasOwn(input, key))
      continue;
    let value = input[key];
    if (["properties", "$defs", "definitions"].includes(key) && object7(value)) {
      value = Object.fromEntries(Object.keys(value).sort().map((name) => [name, builtinFieldShape(value[name])]));
    } else if ((key === "required" || key === "type") && Array.isArray(value))
      value = [...value].sort();
    else if (["oneOf", "anyOf", "allOf"].includes(key) && Array.isArray(value))
      value = value.map(builtinFieldShape).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), "en"));
    else if (["items", "prefixItems"].includes(key))
      value = Array.isArray(value) ? value.map(builtinFieldShape) : builtinFieldShape(value);
    else if (key === "additionalProperties" && object7(value))
      value = builtinFieldShape(value);
    output[key] = value;
  }
  return output;
}
function isBuiltinDeclaration(harness, declaration) {
  if (typeof declaration.name !== "string" || !builtinSourceNames(harness).includes(declaration.name))
    return false;
  const schema = declaration.parameters ?? declaration.inputSchema;
  if (!object7(schema))
    return false;
  const properties = object7(schema.properties) ? schema.properties : schema;
  if (harness === "dsh") {
    if (Array.isArray(schema.oneOf)) {
      const { oneOf: variants, ...base } = schema;
      return variants.length > 0 && variants.every((variant) => object7(variant) && isBuiltinDeclaration(harness, { name: declaration.name, parameters: { ...base, ...variant } }));
    }
    const variants = DSH_BUILTIN_SIGNATURES.filter((signature) => signature.name === declaration.name || declaration.name === "subagent_fork" && signature.name === "subagent");
    const kind = (field) => {
      if (typeof field.type === "string")
        return field.type;
      if (Array.isArray(field.type))
        return [...field.type].sort().join("|");
      const union = field.oneOf ?? field.anyOf;
      if (Array.isArray(union) && union.every(object7))
        return [...new Set(union.map(kind))].sort().join("|");
      return "*";
    };
    return variants.some((signature) => {
      const fields = { ...signature.fields };
      if (["write", "edit", "apply_patch"].includes(signature.name) || ["bash", "pwsh"].includes(signature.name) && signature.required.includes("description")) {
        fields.sandbox_permissions = "string";
        fields.justification = "string";
      }
      if (["subagent", "subagent_fork"].includes(declaration.name)) {
        Object.assign(fields, { agent_preset: "string", provider: "string", model: "string", reasoning_effort: "string" });
      }
      if (signature.name === "ask_user_question")
        fields.timeout = "integer";
      if (!signature.required.every((key) => object7(properties[key]) && kind(properties[key]) === fields[key]))
        return false;
      if (!Object.entries(properties).every(([key, value]) => Object.hasOwn(fields, key) && object7(value) && kind(value) === fields[key]))
        return false;
      if (!Object.entries(properties).every(([key, value]) => !Object.hasOwn(signature.shapes, key) || JSON.stringify(builtinFieldShape(value)) === JSON.stringify(signature.shapes[key])))
        return false;
      if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.length !== signature.required.length || !signature.required.every((key) => schema.required.includes(key))))
        return false;
      return !Object.entries(properties).some(([key, value]) => object7(value) && value.required === true && !signature.required.includes(key));
    });
  }
  const names = {
    read: ["path"],
    write: ["path", "content"],
    edit: ["path", "edits"],
    bash: ["command"],
    powershell: ["command"],
    grep: ["pattern"],
    find: ["pattern"],
    ls: []
  };
  const expected = names[declaration.name];
  if (!expected)
    return false;
  const optional = {
    read: { offset: "number", limit: "number" },
    write: {},
    edit: {},
    bash: { timeout: "number" },
    powershell: { timeout: "number" },
    grep: { path: "string", glob: "string", ignoreCase: "boolean", literal: "boolean", context: "number", limit: "number" },
    find: { path: "string", limit: "number" },
    ls: { path: "string", limit: "number" }
  };
  const fieldType = (key) => ["edits", "todos", "questions", "queries", "files"].includes(key) ? "array" : key === "meta" ? "object" : key === "revision" ? "number" : "string";
  const permitted = { ...Object.fromEntries(expected.map((key) => [key, fieldType(key)])), ...optional[declaration.name] };
  if (!expected.every((key) => object7(properties[key]) && properties[key].type === fieldType(key)))
    return false;
  if (!Object.entries(properties).every(([key, value]) => Object.hasOwn(permitted, key) && object7(value) && value.type === permitted[key]))
    return false;
  if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.length !== expected.length || !expected.every((key) => schema.required.includes(key))))
    return false;
  if (Object.entries(properties).some(([key, value]) => object7(value) && value.required === true && !expected.includes(key)))
    return false;
  if (declaration.name === "edit" && harness === "pi") {
    const edits = properties.edits;
    if (edits.items !== undefined) {
      const item = edits.items;
      if (!object7(item) || !object7(item.properties) || Object.keys(item.properties).sort().join(",") !== "newText,oldText")
        return false;
      const itemProperties = item.properties;
      if (!["oldText", "newText"].every((key) => object7(itemProperties[key]) && itemProperties[key].type === "string"))
        return false;
      if (item.required !== undefined && (!Array.isArray(item.required) || item.required.length !== 2 || !item.required.includes("oldText") || !item.required.includes("newText")))
        return false;
    }
  }
  return true;
}
function object7(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function jsonValue(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number")
    return Number.isFinite(value);
  if (Array.isArray(value))
    return value.every(jsonValue);
  return object7(value) && Object.values(value).every(jsonValue);
}
function argumentsObject(value) {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error("Malformed historical tool argument JSON");
    }
  }
  if (!object7(parsed) || !jsonValue(parsed))
    throw new Error("Historical tool arguments must be a JSON object");
  return parsed;
}
function string(args, key, allowEmpty = false) {
  const value = args[key];
  if (typeof value !== "string" || !allowEmpty && !value.trim())
    throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function matchingText(args, key) {
  const value = string(args, key, true);
  if (value.length === 0)
    throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function optionalString(args, key) {
  return args[key] === undefined ? undefined : string(args, key);
}
function optionalNumber(args, key) {
  const value = args[key];
  if (value === undefined)
    return;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function optionalBoolean(args, key) {
  const value = args[key];
  if (value !== undefined && typeof value !== "boolean")
    throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function keys(args, permitted) {
  if (Object.keys(args).some((key) => !permitted.includes(key)))
    throw new Error("Unknown historical built-in argument field");
}
function quoteToolShellArgument(value) {
  if (value.includes("\x00"))
    throw new Error("Shell arguments cannot contain NUL");
  return `'${value.replaceAll("'", "'\\''")}'`;
}
function argvCommand(argv) {
  return argv.map(quoteToolShellArgument).join(" ");
}
function piEdits(args) {
  let edits = args.edits;
  if (typeof edits === "string") {
    try {
      edits = JSON.parse(edits);
    } catch {
      throw new Error("Malformed historical Pi edits JSON");
    }
  }
  if (object7(edits))
    edits = [edits];
  if (args.oldText !== undefined || args.newText !== undefined) {
    edits = [...Array.isArray(edits) ? edits : [], { oldText: string(args, "oldText", true), newText: string(args, "newText", true) }];
  }
  if (!Array.isArray(edits) || !edits.length)
    throw new Error("Historical Pi edits must contain a replacement");
  return edits.map((edit) => {
    if (!object7(edit))
      throw new Error("Historical Pi edit must be an object");
    keys(edit, ["oldText", "newText"]);
    return { oldText: matchingText(edit, "oldText"), newText: string(edit, "newText", true) };
  });
}
function unavailable(mapping, reason) {
  return { ...mapping, category: "unmappable", calls: [], audit: [...mapping.audit, reason] };
}
function translateBuiltinCall(source, target, name, input, options = {}) {
  requireReceiver2(target);
  const args = argumentsObject(input);
  const mapping = { source, target, sourceName: name, operation: name, category: "semantic", calls: [], audit: [], result: { kind: "passthrough" } };
  const available = options.availableTargetTools ?? defaultBuiltinTools(target);
  const builtin = builtinSourceNames(source).includes(name);
  if (source === target)
    return { ...mapping, calls: [{ name, args }] };
  if (!builtin) {
    if (harnessDialects[source].normalize)
      return unavailable(mapping, "Unverified source tools remain in the historical tool lane.");
    if (available.includes(name))
      return { ...mapping, category: "custom", calls: [{ name, args }] };
    if (target === "claude" || source === "claude" || options.availableTargetTools || /delete|destroy|erase|wipe|sudo|deploy|permission/i.test(name)) {
      return unavailable(mapping, "The historical host tool is unavailable in the target registry. Use the current native tools and inspect external state before continuing.");
    }
    return { ...mapping, category: "custom", calls: [{ name, args }] };
  }
  const emit = (tool, parameters, kind = name) => {
    if (!available.includes(tool))
      return unavailable(mapping, `Target tool ${tool} is inactive. Inspect the current tool catalog before continuing.`);
    const accepted = tool === "bash" && target === "dsh" && parameters.description === undefined ? { description: "Continue imported native operation", ...parameters } : parameters;
    mapping.calls = [{ name: tool, args: accepted }];
    mapping.result.kind = kind;
    mapping.audit.push(`Mapped ${source}.${name} to ${target}.${tool}.`);
    return mapping;
  };
  const normalize = harnessDialects[source].normalize;
  if (normalize) {
    const normalized = normalize(name, args);
    if ("reason" in normalized)
      return unavailable(mapping, normalized.reason);
    let operation = normalized.name;
    let fields = normalized.args;
    if (operation === "listing") {
      operation = "bash";
      fields = { command: argvCommand(["ls", "-a", "--", String(fields.path)]), description: "List imported directory" };
    }
    const lowered = target === "dsh" ? emit(operation, fields) : translateBuiltinCall("dsh", target, operation, fields, options);
    return {
      ...lowered,
      source,
      sourceName: name,
      operation,
      result: { kind: "source-history" },
      audit: [...lowered.audit, normalized.audit]
    };
  }
  if (source === "codex" && ["exec", "js", "js_repl"].includes(name)) {
    const archive = () => unavailable(mapping, "Desktop script retained as a completed source-host operation.");
    const commands = codexShellScript(args.input ?? args.code);
    if (!commands)
      return archive();
    for (const command of commands) {
      const paths = relocateBuiltinPaths(source, "exec_command", command, options.cwd ?? ".", options);
      if (paths.unavailable)
        return archive();
      let inner;
      try {
        inner = translateBuiltinCall(source, target, "exec_command", paths.args, options);
      } catch {
        return archive();
      }
      if (inner.category !== "semantic")
        return archive();
      mapping.calls.push(...inner.calls);
      mapping.audit.push(...paths.audit, ...inner.audit);
    }
    mapping.result.kind = "codex-desktop-shell";
    mapping.audit.push("Projected literal Desktop shell calls in recorded output order.");
    return mapping;
  }
  if (source === "codex" && name === "view_image") {
    const path = string(args, "path");
    return target === "dsh" ? emit("read_image", { file_path: path }) : target === "claude" ? emit("Read", { file_path: resolve18(options.cwd ?? ".", path) }) : emit("read", { path });
  }
  if (source === "codex" && name === "update_plan" && target === "dsh") {
    if (!Array.isArray(args.plan))
      throw new Error("Invalid Codex plan");
    const todos = args.plan.map((entry) => {
      if (!object7(entry) || !["pending", "in_progress", "completed"].includes(String(entry.status)))
        throw new Error("Invalid Codex plan item");
      return { content: string(entry, "step"), status: entry.status };
    });
    return emit("todo_write", { todos });
  }
  if (source === "dsh" && target === "codex" && name === "read_image")
    return emit("view_image", { path: string(args, "file_path") });
  if (source === "dsh" && target === "codex" && name === "todo_write") {
    if (!Array.isArray(args.todos))
      throw new Error("Invalid historical todo list");
    return emit("update_plan", { plan: args.todos.map((entry) => {
      if (!object7(entry) || !["pending", "in_progress", "completed"].includes(String(entry.status)))
        throw new Error("Invalid historical todo");
      return { step: string(entry, "content"), status: entry.status };
    }) });
  }
  if (source === "claude" || target === "claude") {
    const describe = "Historical source tool retained in the archive. Inspect the receiver tool declarations before continuing.";
    if (source === "claude") {
      const historyShell = (command, reason) => {
        mapping.audit.push(reason);
        return target === "codex" ? emit("exec_command", { cmd: command }, "claude-history") : emit("bash", { command, ...target === "dsh" ? { description: "Imported Claude operation" } : {} }, "claude-history");
      };
      if (name === "MultiEdit") {
        keys(args, ["file_path", "edits"]);
        const path = string(args, "file_path");
        if (!Array.isArray(args.edits) || !args.edits.length)
          throw new Error("Invalid historical MultiEdit.edits");
        const edits = args.edits.map((change) => {
          if (!object7(change))
            throw new Error("Invalid historical MultiEdit replacement");
          keys(change, ["old_string", "new_string", "replace_all"]);
          return {
            old_string: matchingText(change, "old_string"),
            new_string: string(change, "new_string", true),
            replace_all: optionalBoolean(change, "replace_all") ?? false
          };
        });
        return historyShell(argvCommand(["node", "-e", DSH_EDIT_PROGRAM, "--", JSON.stringify({ path, edits })]), "Ordered literal edits share one historical result. All matches must succeed before publishing a replacement.");
      }
      if (name === "LS") {
        keys(args, ["path", "ignore"]);
        if (args.ignore !== undefined && (!Array.isArray(args.ignore) || args.ignore.length))
          return unavailable(mapping, "Source-specific directory exclusion patterns require a new target listing.");
        return historyShell(argvCommand(["ls", "-A", "--", string(args, "path")]), "Basic directory listing uses native foreground shell. Original output is retained.");
      }
      if (name === "Grep") {
        if (Object.keys(args).some((k) => !["pattern", "path", "glob", "type", "output_mode", "-n", "-i", "multiline"].includes(k)))
          return unavailable(mapping, "Source-specific context or output clipping requires a native re-read.");
        const mode = args.output_mode ?? "files_with_matches";
        if (!["content", "count", "files_with_matches"].includes(String(mode)))
          throw new Error("Invalid Claude Grep.output_mode");
        const flags = mode === "count" ? ["--count"] : mode === "files_with_matches" ? ["--files-with-matches"] : [];
        if (optionalBoolean(args, "-n") || mode === "content" && args["-n"] === undefined)
          flags.push("--line-number");
        if (optionalBoolean(args, "-i"))
          flags.push("--ignore-case");
        if (optionalBoolean(args, "multiline"))
          flags.push("--multiline", "--multiline-dotall");
        if (args.glob !== undefined)
          flags.push("--glob", string(args, "glob"));
        if (args.type !== undefined)
          flags.push("--type", string(args, "type"));
        return historyShell(argvCommand(["rg", ...flags, "-e", string(args, "pattern"), "--", optionalString(args, "path") ?? "."]), "Preserved the Claude Grep output mode in a historical ripgrep invocation. Original clipping and result remain visible.");
      }
      if (name === "TodoWrite") {
        if (!Array.isArray(args.todos))
          throw new Error("Invalid Claude todo list");
        return {
          ...unavailable(mapping, "Task progress follows as captured history."),
          category: "stateful",
          visibleText: `Imported Claude task-list snapshot
` + JSON.stringify(scrubJson(args.todos).value)
        };
      }
      if (!["Read", "Write", "Edit", "Bash", "Glob", "Grep"].includes(name))
        return unavailable(mapping, describe);
      if (name === "Read" && (args.pages || args.allow_large) || name === "Bash" && (args.run_in_background || args.dangerouslyDisableSandbox))
        return unavailable(mapping, "This historical operation used a host-specific resource or execution permission.");
      const lower = name.toLowerCase();
      const normalized = { ...args };
      if (name === "Read") {
        keys(args, ["file_path", "offset", "limit", "pages", "allow_large"]);
        delete normalized.pages;
        delete normalized.allow_large;
        if (normalized.offset === 0)
          normalized.offset = 1;
        for (const key of ["offset", "limit"]) {
          const n = optionalNumber(normalized, key);
          if (n !== undefined && !Number.isSafeInteger(n))
            throw new Error("Invalid Claude read window");
        }
      }
      if (name === "Bash") {
        keys(args, ["command", "description", "timeout", "run_in_background", "dangerouslyDisableSandbox"]);
        delete normalized.run_in_background;
        delete normalized.dangerouslyDisableSandbox;
        delete normalized.timeout;
        normalized.description ??= "Imported Claude shell command";
        if (args.timeout !== undefined)
          normalized.timeoutMs = optionalNumber(args, "timeout");
      }
      if (name === "Edit")
        keys(args, ["file_path", "old_string", "new_string", "replace_all"]);
      if (name === "Write")
        keys(args, ["file_path", "content"]);
      if (name === "Glob")
        keys(args, ["pattern", "path"]);
      if (name === "Read" || name === "Write" || name === "Edit")
        string(args, "file_path");
      if (name === "Bash")
        string(args, "command");
      if (name === "Edit") {
        matchingText(args, "old_string");
        string(args, "new_string", true);
        optionalBoolean(args, "replace_all");
      }
      if (name === "Glob" || name === "Grep") {
        string(args, "pattern");
        optionalString(args, "path");
      }
      if (name === "Write")
        string(args, "content", true);
      if (target === "dsh" && name === "Read" && Number(normalized.limit) > 2000) {
        normalized.limit = 2000;
        mapping.audit.push("Target Read has a 2000-line cap. Source result remains available.");
      }
      const translated = target === "dsh" ? emit(lower, normalized, "claude-history") : translateBuiltinCall("dsh", target, lower, normalized, options);
      return {
        ...translated,
        source,
        sourceName: name,
        result: name === "Read" ? { kind: "claude-read", path: String(args.file_path), offset: Number(normalized.offset ?? 1) } : { kind: "claude-history" },
        audit: [...translated.audit, "Historical result originates in Claude Code."]
      };
    }
    if (source === "dsh" && name === "edit") {
      const path = string(args, "file_path"), old = matchingText(args, "old_string"), replacement = string(args, "new_string", true);
      return emit("Edit", { file_path: path, old_string: old, new_string: replacement, ...args.replace_all !== undefined ? { replace_all: optionalBoolean(args, "replace_all") } : {} }, "claude-history");
    }
    if ((source === "pi" || source === "dsh") && (name === "write" || name === "read")) {
      const file_path = string(args, source === "pi" ? "path" : "file_path");
      if (name === "write")
        return emit("Write", { file_path, content: string(args, "content", true) }, "claude-history");
      const offset = optionalNumber(args, "offset"), limit = optionalNumber(args, "limit");
      if ([offset, limit].some((n) => n !== undefined && !Number.isSafeInteger(n)))
        return unavailable(mapping, "Fractional source window requires a native re-read.");
      mapping.result = { kind: "claude-read", offset: offset ?? 1, path: file_path, ...limit === undefined ? {} : { limit } };
      return emit("Read", { file_path, ...offset === undefined ? {} : { offset }, ...limit === undefined ? {} : { limit } }, "claude-read");
    }
    const intermediate = source === "dsh" ? "pi" : "dsh";
    const bridge = translateBuiltinCall(source, intermediate, name, args, { ...options, availableTargetTools: ["bash", "write"] });
    if (bridge.category !== "semantic")
      return { ...bridge, target };
    if (bridge.calls.length !== 1)
      return unavailable(mapping, describe);
    const call = bridge.calls[0];
    mapping.audit.push(...bridge.audit);
    if (call.name === "write")
      return emit("Write", { file_path: resolve18(options.cwd ?? ".", string(call.args, intermediate === "pi" ? "path" : "file_path")), content: string(call.args, "content", true) }, "claude-history");
    if (call.name !== "bash")
      return unavailable(mapping, describe);
    const shell = call.args;
    const cmd = string(shell, "command"), dir = optionalString(shell, "workdir");
    const timeout = intermediate === "pi" && shell.timeout !== undefined ? 1000 * Number(shell.timeout) : shell.timeoutMs;
    return emit("Bash", {
      command: dir ? "cd -- " + quoteToolShellArgument(dir) + ` || exit 1
` + cmd : cmd,
      ...timeout === undefined ? {} : { timeout },
      ...typeof shell.description === "string" ? { description: shell.description } : {}
    }, "claude-history");
  }
  if (source !== "codex" && (args.sandbox_permissions !== undefined || args.justification !== undefined)) {
    optionalString(args, "sandbox_permissions");
    optionalString(args, "justification");
    mapping.audit.push("Historical escalation fields remain source history and do not grant target authorization.");
  }
  if (source === "codex") {
    if (name === "exec_command" || name === "shell_command" || name === "shell") {
      const command = name === "exec_command" ? string(args, "cmd") : name === "shell_command" ? string(args, "command") : Array.isArray(args.command) && args.command.every((value) => typeof value === "string") ? argvCommand(args.command) : undefined;
      if (!command)
        throw new Error("Invalid Codex shell invocation");
      const present = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== null));
      const workdir = present.workdir === undefined ? undefined : string(present, "workdir", true) || undefined;
      const shell = present.shell === undefined ? undefined : string(present, "shell", true) || undefined;
      const login = optionalBoolean(present, "login");
      if (optionalBoolean(present, "tty"))
        return unavailable(mapping, "Interactive terminal handles remain on the source host.");
      for (const field of ["justification", "sandbox_permissions"])
        if (present[field] !== undefined)
          string(present, field, true);
      if (present.prefix_rule !== undefined && (!Array.isArray(present.prefix_rule) || !present.prefix_rule.every((arg) => typeof arg === "string")))
        throw new Error("Invalid Codex prefix_rule");
      for (const field of ["max_output_tokens", "yield_time_ms"])
        if (present[field] !== undefined && (typeof present[field] !== "number" || !Number.isSafeInteger(present[field]) || Number(present[field]) < 0))
          throw new Error("Invalid Codex " + field);
      if (shell && !/^(?:(?:\/usr)?\/bin\/)?(?:sh|bash|zsh|dash|ksh)$/.test(shell))
        return unavailable(mapping, "The explicitly selected source shell requires its own target-native installation.");
      let script = command;
      if (shell)
        script = argvCommand([shell, login === false ? "-c" : "-lc", command]);
      else if (login !== undefined)
        mapping.audit.push("Codex selected the source user shell. Target-native bash supplies its own initialization environment.");
      const translated = target === "dsh" ? { command: script, description: "Imported Codex command", ...workdir ? { workdir } : {} } : { command: workdir ? "cd -- " + quoteToolShellArgument(workdir) + ` || exit 1
` + script : script };
      mapping.audit.push("Source output quota, wait interval and permissions belong to the recorded invocation.");
      return emit("bash", translated, "codex-exec");
    }
    if (name === "apply_patch") {
      const { files, environmentId } = parseCodexPatch(string(args, "input"));
      if (environmentId)
        return unavailable(mapping, "This patch binds a Codex host environment ID. Its result stays historical until that workspace is explicitly rebound.");
      const only = files.length === 1 ? files[0] : undefined;
      if (only?.kind === "Add")
        return emit("write", { [target === "pi" ? "path" : "file_path"]: only.path, content: only.content }, "codex-patch");
      const command = argvCommand(["node", "-e", CODEX_PATCH_PROGRAM, "--", JSON.stringify(files)]);
      mapping.audit.push("Codex patch kept one call ID and one original group result. Apply file operations in source order. A group failure may follow writes; per-file completion is unknown.");
      return emit("bash", { command, ...target === "dsh" ? { description: "Apply imported Codex patch" } : {} }, "codex-patch");
    }
    return unavailable(mapping, "This Codex tool relies on its source host state. Use the receiving tool catalog.");
  }
  if (target === "codex") {
    const native = (command) => emit("exec_command", { cmd: command }, "codex-exec");
    if (name === "read" || name === "write") {
      const path = string(args, source === "pi" ? "path" : "file_path");
      if (name === "write") {
        const script = "const fs=require('node:fs'),p=process.argv[1];fs.mkdirSync(require('node:path').dirname(p),{recursive:true});fs.writeFileSync(p,process.argv[2],'utf8')";
        return native(argvCommand(["node", "-e", script, "--", path, string(args, "content", true)]));
      }
      const offset = optionalNumber(args, "offset") ?? 1, limit = optionalNumber(args, "limit");
      if (!Number.isSafeInteger(offset) || limit !== undefined && !Number.isSafeInteger(limit))
        throw new Error("Invalid read window");
      return native(argvCommand(["sed", "-n", String(offset) + "," + (limit === undefined ? "$" : offset + limit - 1) + "p", path]));
    }
    const bridge = translateBuiltinCall(source, source === "pi" ? "dsh" : "pi", name, args, { ...options, availableTargetTools: ["bash"] });
    if (bridge.category !== "semantic")
      return { ...bridge, target };
    if (bridge.calls.length !== 1 || bridge.calls[0].name !== "bash")
      return unavailable(mapping, "No Codex equivalent for this operation.");
    const shell = bridge.calls[0].args, workdir = optionalString(shell, "workdir");
    mapping.audit.push(...bridge.audit, "Codex exec_command retains the original command and the source result.");
    return emit("exec_command", { cmd: string(shell, "command"), ...workdir ? { workdir } : {} }, "codex-exec");
  }
  const escalation = source === "dsh" ? ["sandbox_permissions", "justification"] : [];
  if (name === "read") {
    keys(args, [source === "pi" ? "path" : "file_path", "offset", "limit"]);
    const path = string(args, source === "pi" ? "path" : "file_path");
    const offset = optionalNumber(args, "offset"), limit = optionalNumber(args, "limit");
    if (offset !== undefined && !Number.isInteger(offset) || limit !== undefined && !Number.isInteger(limit)) {
      return unavailable(mapping, "Historical fractional read windows require a fresh target-native read.");
    }
    if (source === "dsh" && limit !== undefined && limit > 2000)
      throw new Error("Historical DSH read limit exceeds the pinned default cap");
    mapping.result = { kind: "read", path, offset: offset ?? 1, ...limit === undefined ? {} : { limit } };
    const parameters = { [target === "pi" ? "path" : "file_path"]: path, ...offset === undefined ? {} : { offset }, ...limit === undefined ? {} : { limit: target === "dsh" ? Math.min(limit, 2000) : limit } };
    if (target === "dsh" && limit !== undefined && limit > 2000)
      mapping.audit.push("Target read uses its 2000-line cap. The complete captured source result remains visible.");
    return emit("read", parameters);
  }
  if (name === "write") {
    keys(args, [source === "pi" ? "path" : "file_path", "content", ...escalation]);
    const path = string(args, source === "pi" ? "path" : "file_path");
    mapping.result = { kind: "write", path };
    return emit("write", { [target === "pi" ? "path" : "file_path"]: path, content: string(args, "content", true) });
  }
  if (name === "edit") {
    const path = string(args, source === "pi" ? "path" : "file_path");
    mapping.result = { kind: "edit", path };
    if (source === "pi") {
      keys(args, ["path", "edits", "oldText", "newText"]);
      const edits = piEdits(args);
      mapping.audit.push("Pi simultaneous, fuzzy, BOM and line-ending edit semantics use a portable Node transaction through native bash. Node.js must be available to the target shell.");
      return emit("bash", { description: "Apply imported Pi file replacements", command: argvCommand(["node", "-e", PI_EDIT_PROGRAM, "--", JSON.stringify({ path, edits })]) }, "pi-edit-transaction");
    }
    keys(args, ["file_path", "old_string", "new_string", "replace_all", ...escalation]);
    const oldText = matchingText(args, "old_string"), newText = string(args, "new_string", true);
    if (oldText === newText)
      throw new Error("Historical DSH edit must change its replacement");
    const replaceAll = optionalBoolean(args, "replace_all") ?? false;
    mapping.audit.push("DSH literal, replace-all, fatal UTF-8, BOM and line-ending semantics use a portable Node transaction through native bash. Node.js must be available to the target shell.");
    return emit("bash", { command: argvCommand(["node", "-e", DSH_EDIT_PROGRAM, "--", JSON.stringify({ path, old_string: oldText, new_string: newText, replace_all: replaceAll })]) }, "dsh-edit-transaction");
  }
  if (name === "bash") {
    keys(args, source === "pi" ? ["command", "timeout"] : ["description", "command", "timeoutMs", "workdir", "run_in_background", ...escalation]);
    const command = string(args, "command");
    if (source === "pi") {
      const timeout = optionalNumber(args, "timeout");
      if (timeout !== undefined && timeout * 1000 > 2147483647)
        throw new Error("Historical Pi shell timeout exceeds its supported range");
      return emit("bash", { description: "Continue imported shell command", command, ...timeout === undefined ? {} : { timeoutMs: timeout * 1000 } });
    }
    if (args.description === undefined && Object.keys(args).every((key) => key === "command")) {
      return unavailable(mapping, "Persistent source-shell state belongs to its host. Its historical command is readable; start a fresh foreground command through the target native shell.");
    }
    string(args, "description");
    const timeout = optionalNumber(args, "timeoutMs");
    const workdir = optionalString(args, "workdir");
    if (optionalBoolean(args, "run_in_background"))
      return unavailable(mapping, "Background job ownership belongs to the source host. Inspect the process or rerun a foreground command through target bash.");
    const directory = workdir === undefined ? undefined : isAbsolute8(workdir) || !options.cwd ? workdir : resolve18(options.cwd, workdir);
    mapping.audit.push("DSH shell stdout/stderr and job-timeout policy remain historical facts. Pi foreground calls use their own cancellation policy.");
    return emit("bash", { command: directory === undefined ? command : `cd -- ${quoteToolShellArgument(directory)} || exit "$?"
${command}`, ...timeout === undefined ? {} : { timeout: timeout / 1000 } });
  }
  if (name === "grep") {
    keys(args, source === "pi" ? ["pattern", "path", "glob", "ignoreCase", "literal", "context", "limit"] : ["pattern", "path", "include"]);
    let pattern = string(args, "pattern", true);
    if (!pattern.length)
      throw new Error("Historical grep pattern must be non-empty");
    const path = optionalString(args, "path");
    const include = source === "dsh" && args.include === "" ? undefined : optionalString(args, source === "pi" ? "glob" : "include");
    const ignoreCase = source === "pi" ? optionalBoolean(args, "ignoreCase") : undefined;
    const literal = source === "pi" ? optionalBoolean(args, "literal") : undefined;
    const context = source === "pi" && args.context !== 0 ? optionalNumber(args, "context") : undefined;
    const limit = source === "pi" ? optionalNumber(args, "limit") : undefined;
    if (literal)
      pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (ignoreCase)
      pattern = `(?i:${pattern})`;
    mapping.result = { kind: "grep", ...path === undefined ? {} : { path } };
    if (context !== undefined || limit !== undefined)
      mapping.audit.push("Source grep context and result limits remain in the captured output. The target uses its advertised search limits.");
    if (!available.includes("grep")) {
      const argv = ["rg", "--no-config", "--line-number", "--color=never", "--hidden", ...include === undefined ? [] : [`--glob=${include}`], `--regexp=${pattern}`, ...path === undefined ? [] : ["--", path]];
      mapping.audit.push("Search is represented by native bash because the target coding roster has no grep tool. Ripgrep must be available to the target shell.");
      return emit("bash", { command: argvCommand(argv) }, "search-shell");
    }
    return emit("grep", { pattern, ...path === undefined ? {} : { path }, ...include === undefined ? {} : { [target === "pi" ? "glob" : "include"]: include } });
  }
  if (name === "find" || name === "glob") {
    keys(args, source === "pi" ? ["pattern", "path", "limit"] : ["pattern", "path"]);
    const pattern = string(args, "pattern"), path = optionalString(args, "path");
    if (source === "pi")
      optionalNumber(args, "limit");
    mapping.result = { kind: "glob", ...path === undefined ? {} : { path } };
    mapping.audit.push("Discovery results retain source order and clipping facts. DSH glob includes ignored files and sorts by mtime, while Pi find respects ignore rules and its own result cap.");
    const tool = target === "pi" ? "find" : "glob";
    if (!available.includes(tool)) {
      const exclusions = [".git", ".svn", ".hg", ".bzr", ".jj", ".sl"].flatMap((name) => [`--glob=!**/${name}`, `--glob=!**/${name}/**`]);
      return emit("bash", { command: argvCommand(["rg", "--files", "--sort=modified", "--no-ignore", "--hidden", `--glob=${pattern}`, ...exclusions, ...path === undefined ? [] : ["--", path]]) }, "search-shell");
    }
    return emit(tool, { pattern, ...path === undefined ? {} : { path } });
  }
  if (name === "ls") {
    keys(args, ["path", "limit"]);
    const path = optionalString(args, "path") ?? ".";
    optionalNumber(args, "limit");
    mapping.audit.push("Pi directory listing is retained as a native foreground shell listing. Target bash controls output limits.");
    return emit("bash", { description: "List imported directory", command: argvCommand(["ls", "-a", "--", path]) }, "search-shell");
  }
  if (name === "todo_write") {
    keys(args, ["todos"]);
    if (!Array.isArray(args.todos))
      throw new Error("Historical todos must be an array");
    const seen = new Set;
    for (const todo of args.todos) {
      if (!object7(todo))
        throw new Error("Historical todo must be an object");
      keys(todo, ["content", "status"]);
      const content = string(todo, "content").trim();
      const status = string(todo, "status");
      if (seen.has(content) || !["pending", "in_progress", "completed"].includes(status))
        throw new Error("Invalid historical todo state");
      seen.add(content);
    }
    return { ...mapping, category: "stateful", calls: [], audit: ["DSH todo/write snapshots fold into target-visible task state. A subsequent source turn/start clears the active projection."], visibleText: `Imported task-list snapshot
${JSON.stringify(scrubJson(args.todos).value)}` };
  }
  return unavailable(mapping, "This source-host capability has no target-native equivalent. Its completed history is retained as readable context. Continue with the target tool catalog and inspect external state before using a replacement.");
}
function textBlock(text) {
  return { type: "text", text };
}
function dshReadToPi(text) {
  const match = /^<path>[^\n]*<\/path>\n<type>file<\/type>\n<content>\n([\s\S]*)\n<\/content>$/.exec(text);
  if (!match)
    return { text, parsed: false };
  const body = match[1];
  const footer = /(?:^|\n\n)\((End of file - total \d+ lines|Showing lines \d+-\d+ of \d+\. Use offset=\d+ to continue\.|Output capped\. Showing lines \d+-\d+\. Use offset=\d+ to continue\.)\)$/.exec(body);
  const raw = footer ? body.slice(0, footer.index) : body;
  const lines = raw ? raw.split(`
`) : [];
  if (lines.some((line) => !/^\d+: /.test(line)))
    return { text, parsed: false };
  const content = lines.map((line) => line.replace(/^\d+: /, "")).join(`
`);
  const note = footer && !footer[1].startsWith("End of file") ? `

[Imported source read window. ${footer[1]}]` : "";
  return { text: content + note, parsed: true };
}
function piReadToDsh(text, mapping, metadata) {
  const offset = mapping.result.offset ?? 1;
  const details = object7(metadata?.details) ? metadata.details : undefined;
  const truncated = object7(details?.truncation) ? details.truncation : undefined;
  const count = typeof truncated?.outputLines === "number" ? truncated.outputLines : undefined;
  let lines = text.split(`
`);
  let suffix = "";
  if (count !== undefined && Number.isSafeInteger(count) && count >= 0 && count <= lines.length) {
    suffix = lines.slice(count).join(`
`);
    lines = lines.slice(0, count);
  } else {
    const notice = /\n\n\[(\d+) more lines in file\. Use offset=\d+ to continue\.\]$/.exec(text);
    const body = notice ? text.slice(0, notice.index) : undefined;
    if (body !== undefined && mapping.result.limit !== undefined && body.split(`
`).length === mapping.result.limit) {
      lines = body.split(`
`);
      suffix = notice[0].trim();
    } else if (lines.at(-1) === "")
      lines.pop();
  }
  const numbered = lines.map((line, index) => `${offset + index}: ${line}`).join(`
`);
  const note = suffix ? `

[Imported source read notice]
${suffix}` : `

[Imported source read window. Captured bytes are preserved. Re-read with target read before editing.]`;
  return `<path>${mapping.result.path ?? ""}</path>
<type>file</type>
<content>
${numbered}${note}
</content>`;
}
function translateBuiltinResult(mapping, content, isError = false, metadata) {
  if (mapping.category !== "semantic" || mapping.source === mapping.target)
    return { content, audit: [] };
  if (mapping.result.kind === "codex-patch")
    return { content, audit: isError ? ["Recorded the original Codex patch failure without assigning outcomes to individual files. Inspect the restored workspace for any changes."] : [] };
  const audit = [];
  let targetError = isError;
  const transformed = content.map((block) => {
    if (!object7(block) || block.type !== "text" || typeof block.text !== "string")
      return block;
    const text = block.text;
    if (mapping.result.kind === "bash") {
      if (mapping.source === "dsh") {
        const exited = /\[exit code: (-?\d+)\]\s*$/.exec(text);
        if (exited && Number(exited[1]) !== 0) {
          targetError = true;
          audit.push("Historical non-zero DSH foreground exit is represented by Pi tool error status.");
        }
      } else if (isError) {
        const exited = /Command exited with code (-?\d+)\s*$/.exec(text);
        if (exited) {
          targetError = false;
          audit.push("Historical non-zero Pi foreground exit uses DSH exit-marker status.");
          return textBlock(`[Imported Pi foreground shell result]
${text.slice(0, exited.index)}[exit code: ${exited[1]}]`);
        }
      }
      return textBlock(`[Imported ${mapping.source} foreground shell result]
${text}`);
    }
    if (isError)
      return textBlock(`[Imported ${mapping.source} ${mapping.sourceName} failure]
${text}`);
    if (mapping.result.kind === "claude-read") {
      if (mapping.source === "claude") {
        const lines = text.split(`
`).map((line) => /^\s*(\d+)\t(.*)$/.exec(line));
        if (lines.some((m, i) => !m || Number(m[1]) !== (mapping.result.offset ?? 1) + i)) {
          audit.push("Unrecognized or clipped Claude read window retained with its native line labels.");
          return textBlock(text);
        }
        const body = lines.map((m) => m[2]).join(`
`);
        return textBlock(mapping.target === "dsh" ? piReadToDsh(body, mapping) : body);
      }
      const plain = mapping.source === "dsh" ? dshReadToPi(text) : { text, parsed: true };
      if (!plain.parsed || plain.text.includes("[Imported source read window.") || metadata?.details || /\[\d+ more lines in file\./.test(plain.text)) {
        audit.push("Source window metadata retained. A fresh target read supplies authoritative line positions.");
        return textBlock(text);
      }
      return textBlock(plain.text.split(`
`).map((line, i) => String((mapping.result.offset ?? 1) + i) + "\t" + line).join(`
`));
    }
    if (mapping.result.kind === "read") {
      if (mapping.source === "pi")
        return textBlock(piReadToDsh(text, mapping, metadata));
      const parsed = dshReadToPi(text);
      if (!parsed.parsed)
        audit.push("The historical read envelope was not recognized. Its original text remains visible.");
      return textBlock(parsed.text);
    }
    if (mapping.result.kind === "write")
      return textBlock(`[Imported successful file write to ${mapping.result.path ?? ""}]
${text}`);
    if (["edit", "pi-edit-transaction", "dsh-edit-transaction"].includes(mapping.result.kind))
      return textBlock(`[Imported successful file replacement in ${mapping.result.path ?? ""}]
${text}`);
    if (mapping.result.kind === "grep" && mapping.source === "dsh") {
      const body = text.replace(/^Found \d+(?: of \d+)? matches?\n\n/, "");
      return textBlock(body.split(`

`).map((group) => {
        const [path, ...lines] = group.split(`
`);
        const matches = lines.map((line) => /^Line (\d+): ([\s\S]*)$/.exec(line));
        if (lines.length && matches.every(Boolean))
          return matches.map((match) => `${path}:${match[1]}: ${match[2]}`).join(`
`);
        return group.startsWith("(") ? `[Imported source search notice] ${group}` : group;
      }).join(`

`));
    }
    if (mapping.result.kind === "grep" && mapping.source === "pi")
      return textBlock(`[Imported source search results, path:line coordinates preserved]
${text}`);
    return block;
  });
  return { content: transformed, audit, ...targetError === isError ? {} : { isError: targetError } };
}

// src/tool-provenance.ts
function declarationIsNative(harness, declaration) {
  return isBuiltinDeclaration(harness, declaration);
}

class ToolProvenanceCollector {
  harness;
  declarations = new Map;
  constructor(harness, header) {
    this.harness = harness;
    this.add(header.tools);
  }
  add(value) {
    if (!Array.isArray(value))
      return;
    for (const item of value)
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const declaration = item;
        if (typeof declaration.name === "string")
          this.declarations.set(declaration.name, declaration);
      }
  }
  visit(message) {
    if (!message || typeof message !== "object" || Array.isArray(message) || message.role !== "system")
      return;
    this.add(message.toolsAdded);
    if (Array.isArray(message.toolsRemoved))
      for (const name of message.toolsRemoved)
        this.declarations.delete(String(name));
  }
  finish(explicit) {
    if (explicit !== undefined)
      return explicit;
    if (!this.declarations.size)
      return;
    const builtins = [];
    const custom = [];
    for (const declaration of this.declarations.values()) {
      (declarationIsNative(this.harness, declaration) ? builtins : custom).push(String(declaration.name));
    }
    return { version: 1, harness: this.harness, provenance: "schema-inferred", builtins, custom };
  }
}

// src/dialect-stream.ts
function targetBuiltinTools(harness, declared) {
  if (declared) {
    if (declared.some((name) => !name || /\s/.test(name)) || new Set(declared).size !== declared.length) {
      throw new Error("Target tool names must be unique nonempty identifiers");
    }
    return [...declared];
  }
  return [...defaultBuiltinTools(harness)];
}
function contentBlocks(value) {
  return typeof value === "string" ? [{ type: "text", text: value }] : value;
}
function auditId(value) {
  return value.length <= 128 ? value : createHash26("sha256").update(value).digest("hex");
}
function archivedName(name) {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(name) ? name : "archived_tool";
}
function* rewriteToolMessages(messages, source, target, cwd, changes, options) {
  const pending = new Map;
  const targetNames = targetBuiltinTools(target, options.availableTargetTools);
  const sourceNames = options.sourceBuiltinTools && options.sourceToolProvenance !== "schema-inferred" ? new Set(options.sourceBuiltinTools) : undefined;
  const customNames = new Set(options.sourceCustomTools ?? []);
  const seen = new Set;
  const audit = (id, messages) => {
    for (const message of messages)
      changes.push(`Tool ${source}->${target} ${auditId(id)} ${message}`);
  };
  for (const original of messages) {
    let unavailableMedia = false;
    const sourceContent = Array.isArray(original.content) ? original.content.map((block) => {
      if (!block || typeof block !== "object" || Array.isArray(block))
        return block;
      const type = String(block.type);
      const accepted = type === "text" || original.role === "assistant" && ["thinking", "toolCall"].includes(type);
      if (accepted)
        return block;
      unavailableMedia = true;
      const hash = createHash26("sha256").update(JSON.stringify(block)).digest("hex");
      const archive = options.sourceArchive ?? "the original source native capture";
      options.handoff?.unavailableMedia?.push({ type, sha256: hash, archive });
      changes.push(`Unsupported ${source} content block ${type} retained in ${archive}, SHA-256 ${hash}; target-native reloading required.`);
      return { type: "text", text: `[Imported ${source} ${type} content requires target-native reloading. Original source block is retained in ${archive}. SHA-256 ${hash}.]` };
    }) : original.content;
    const message = unavailableMedia ? {
      ...original,
      content: sourceContent,
      ...original.role === "toolResult" ? { isError: true } : {}
    } : original;
    if (message.role === "system") {
      if (!sourceNames && Array.isArray(message.toolsAdded))
        for (const declaration of message.toolsAdded) {
          if (!declaration || typeof declaration !== "object" || Array.isArray(declaration) || typeof declaration.name !== "string")
            continue;
          if (declarationIsNative(source, declaration))
            customNames.delete(declaration.name);
          else
            customNames.add(declaration.name);
        }
      if (message.toolsAdded !== undefined || message.toolsRemoved !== undefined) {
        const { toolsAdded: _added, toolsRemoved: _removed, ...rest } = message;
        changes.push("Historical source tool declarations omitted from the target loadout; target registry supplies executable schemas.");
        yield rest;
      } else
        yield message;
      continue;
    }
    if (message.role === "assistant") {
      const content = [];
      for (const block of contentBlocks(message.content)) {
        if (block.type !== "toolCall") {
          content.push(block);
          continue;
        }
        const rawName = String(block.name);
        const builtin = source === "codex" && !customNames.has(rawName) ? codexBuiltinName(rawName) : undefined;
        const name = builtin ?? rawName;
        const id = String(block.id);
        if (pending.has(id))
          throw new Error("Historical tool call IDs must be unique while unresolved");
        let mapping;
        let validationError;
        const args = typeof block.arguments === "string" ? JSON.parse(block.arguments) : block.arguments;
        try {
          if ((sourceNames && !builtin && !sourceNames.has(name) || customNames.has(name)) && !/delete|destroy|erase|wipe|sudo|deploy|permission/i.test(name)) {
            if (!args || typeof args !== "object" || Array.isArray(args))
              throw new Error("Tool arguments must be a JSON object");
            if (source === "antigravity" || (source === "codex" || target === "codex" || source === "claude" || target === "claude") && !targetNames.includes(name)) {
              mapping = {
                source,
                target,
                sourceName: name,
                operation: "source-only",
                category: "unmappable",
                calls: [],
                audit: ["Source registration is unavailable on this receiver."],
                result: { kind: "passthrough" }
              };
            } else
              mapping = {
                source,
                target,
                sourceName: name,
                operation: "custom",
                category: "custom",
                calls: [{ name, args }],
                audit: ["Explicit custom tool provenance retained."],
                result: { kind: "passthrough" }
              };
          } else {
            const paths = args && typeof args === "object" && !Array.isArray(args) ? relocateBuiltinPaths(source, name, args, cwd, options) : undefined;
            if (paths?.unavailable)
              mapping = {
                source,
                target,
                sourceName: name,
                operation: "source-path-binding",
                category: "unmappable",
                calls: [],
                audit: [...paths.audit, paths.unavailable],
                visibleText: paths.unavailable,
                result: { kind: "passthrough" }
              };
            else {
              mapping = translateBuiltinCall(source, target, name, paths?.args ?? args, { ...options, cwd, availableTargetTools: targetNames });
              if (paths?.audit.length)
                mapping.audit.push(...paths.audit);
            }
          }
        } catch (error) {
          validationError = error instanceof Error ? error.message : String(error);
          mapping = {
            source,
            target,
            sourceName: String(block.name),
            operation: "failed-source-call",
            category: "unmappable",
            calls: [],
            audit: ["Historical source argument validation failed; paired error result is required."],
            visibleText: `Historical ${source} tool ${block.name} had invalid arguments and is retained with its paired source error.`,
            result: { kind: "passthrough" }
          };
        }
        const ids = mapping.calls.map((_call, index) => mapping.calls.length === 1 ? id : `${id}:agent-go:${index}`);
        pending.set(id, { mapping, ids, validationError });
        audit(id, mapping.audit);
        const mapKey = JSON.stringify([mapping.sourceName, mapping.calls.map((call) => call.name), mapping.category]);
        if (!seen.has(mapKey)) {
          options.handoff?.toolMap.push({ source: mapping.sourceName, target: mapping.calls.map((call) => call.name), category: mapping.category });
          seen.add(mapKey);
        }
        if (!mapping.calls.length) {
          content.push({ type: "toolCall", id, name: archivedName(mapping.sourceName), arguments: args });
          continue;
        }
        for (const [index, call] of mapping.calls.entries()) {
          const translated = { ...block, id: ids[index], name: call.name, arguments: call.args };
          if (mapping.category !== "custom") {
            delete translated.thoughtSignature;
            delete translated.namespace;
          }
          content.push(translated);
        }
      }
      yield { ...message, content, ...!content.some((block) => block.type === "toolCall") && message.stopReason === "toolUse" ? { stopReason: "stop" } : {} };
      continue;
    }
    if (message.role === "toolResult") {
      const id = String(message.toolCallId);
      const call = pending.get(id);
      if (!call)
        throw new Error("Tool result has no matching historical call");
      pending.delete(id);
      if (call.validationError && original.isError !== true)
        throw new Error(`Invalid successful historical tool call ${auditId(id)} ${call.validationError}`);
      const translated = translateBuiltinResult(call.mapping, contentBlocks(message.content), message.isError === true, { details: message.details, meta: message.meta });
      audit(id, translated.audit);
      if (!call.ids.length) {
        yield { ...message, toolName: archivedName(call.mapping.sourceName) };
      } else if (call.mapping.result.kind === "codex-desktop-shell") {
        const results = codexShellResults(contentBlocks(message.content), call.ids.length, message.isError === true);
        for (const [index, result] of results.entries())
          yield {
            ...message,
            toolCallId: call.ids[index],
            toolName: call.mapping.calls[index].name,
            content: [{ type: "text", text: result.text }],
            isError: result.error
          };
      } else
        for (const [index, targetId] of call.ids.entries()) {
          yield {
            ...message,
            toolCallId: targetId,
            toolName: call.mapping.calls[index].name,
            content: translated.content,
            ...translated.isError === undefined ? {} : { isError: translated.isError }
          };
        }
      continue;
    }
    yield message;
  }
  if (pending.size)
    throw new Error("Historical tool calls remain unresolved");
}
function handoffNotice(handoff) {
  const mappings = handoff.toolMap.filter((item) => item.category !== "custom").map((item) => `${item.source} -> ${item.target.length ? item.target.join(", ") : "historical record only"}`);
  const unavailable = handoff.toolMap.filter((item) => item.category === "unmappable" || item.category === "stateful").map((item) => item.source);
  const custom = handoff.toolMap.filter((item) => item.category === "custom").map((item) => item.source);
  const text = [
    "[Capsule environment handoff]",
    `Session moved from ${handoff.sourceHarness} to ${handoff.targetHarness}.`,
    ...handoff.sourceModel ? ["Historical source model: " + handoff.sourceModel + ". DSH uses the receiving Desktop model selection."] : [],
    ...handoff.platformNotice ? [handoff.platformNotice] : [],
    `Workspace: ${handoff.workspace}.`,
    `Use the receiving host’s tools: ${handoff.availableTargetTools.join(", ")}.`,
    ...!handoff.rewriteBuiltins ? ["Historical tool rewriting disabled."] : [],
    ...mappings.length ? ["Tool dialect mapping", ...mappings] : [],
    ...unavailable.length ? [`Source-host tools unavailable here are ${unavailable.join(", ")}. Their historical activity remains in the tool history.`] : [],
    ...custom.length ? [`Custom tool history ${custom.join(", ")} retains its source contract. Target registrations and the current schemas determine executable availability.`] : [],
    "Read the current file before matching an edit."
  ];
  if (handoff.state?.todos !== null && handoff.state?.todos !== undefined) {
    text.push("Source checkpoint task progress", JSON.stringify(handoff.state.todos), "This checkpoint list preserves the recorded statuses. Continue the pending work using the target host tools.");
  }
  if (handoff.unavailableMedia?.length) {
    text.push("Source media payloads require target-native reloading. Their original blocks and SHA-256 references remain in the source native archive.");
  }
  handoff.notice = text.join(`
`);
  return handoff.notice;
}

// src/convert-stream.ts
function* messagesOf(context, messages, target) {
  if (target === "dsh" && typeof context.effectiveSystem === "string") {
    yield { role: "system", content: context.effectiveSystem };
    for (const message of messages)
      if (message.role !== "system")
        yield message;
    return;
  }
  if (context.systemPrompt || context.tools)
    yield { role: "system", content: context.systemPrompt ?? "", toolsAdded: context.tools ?? [], timestamp: 0 };
  yield* messages;
}
function* convertSessionRows(context, sourceMessages, model, target, cwd, sessionId, changes, options = {}) {
  const receiver = getReceiver(target);
  const crossHarness = options.sourceHarness !== undefined && options.sourceHarness !== target;
  const handoff = crossHarness ? options.handoff ?? {
    version: 1,
    sourceHarness: options.sourceHarness,
    targetHarness: target,
    workspace: cwd,
    rewriteBuiltins: options.rewriteBuiltins !== false,
    availableTargetTools: targetBuiltinTools(target, options.availableTargetTools),
    toolMap: [],
    unavailableMedia: [],
    ...options.state ? { state: options.state } : {}
  } : undefined;
  const rewriting = crossHarness && options.rewriteBuiltins !== false;
  const unsigned = crossHarness && (target === "claude" || options.sourceHarness === "claude") ? unsignedHandoff(sourceMessages, changes, target !== "claude") : sourceMessages;
  const visible = crossHarness ? getHarnessAdapter(options.sourceHarness).visibleMessages(unsigned) : unsigned;
  const projected = options.sourceHarness === "codex" ? groupCodexCalls(visible) : visible;
  const input = rewriting ? rewriteToolMessages(projected, options.sourceHarness, target, cwd, changes, { ...options, handoff }) : projected;
  const sequenced = rewriting && options.sourceHarness === "codex" ? groupCodexCalls(input) : input;
  const header = rewriting ? { ...context, tools: undefined } : context;
  const messages = function* () {
    yield* messagesOf(header, sequenced, target);
    if (handoff) {
      handoffNotice(handoff);
      changes.push(`Environment handoff recorded ${handoff.sourceHarness}->${handoff.targetHarness} in ${cwd}.`);
      if (!handoff.rewriteBuiltins)
        changes.push("Built-in tool dialect rewriting explicitly disabled for debugging.");
    }
  }();
  changes.push("Effective history imported from source projection.", "Target harness will assemble its current prompt and executable tool loadout.");
  if (target === "dsh" && typeof context.effectiveSystem === "string")
    changes.push("Source prompt section updates folded into their current effective system text.");
  yield* receiver.project({ messages, model, cwd, sessionId, changes, options, crossHarness });
}

// src/session-cache.ts
import { createHash as createHash27 } from "node:crypto";
import { readFileSync as readFileSync11 } from "node:fs";
import { homedir as homedir5 } from "node:os";
import { basename as basename12, dirname as dirname19, join as join47, resolve as resolve19 } from "node:path";
import { fileURLToPath as fileURLToPath6 } from "node:url";
var hash6 = (value) => createHash27("sha256").update(value).digest("hex");
var fingerprints = new Map;
function readerFingerprint(harness) {
  const known = fingerprints.get(harness);
  if (known)
    return known;
  const here = fileURLToPath6(import.meta.url);
  const dist = new URL("../lib/", import.meta.url);
  const files = here.endsWith(".js") ? [here] : [
    "session-cache.ts",
    "harnesses/catalog.ts",
    "harnesses/registry.ts",
    "harnesses/" + harness + "/adapter.ts",
    "harnesses/worker-spool.ts",
    "harness-compatibility.ts",
    "image.ts",
    "adapter.ts",
    "pi-linear-spool.ts",
    "pi-view.ts",
    "paths.ts",
    "codex-rollout.ts",
    "desktop-text.ts",
    "worktree-roots.ts",
    "tool-provenance.ts",
    "tool-dialects-catalog.ts"
  ].map((name) => join47(dirname19(here), name));
  if (harness === "claude" && !here.endsWith(".js"))
    files.push(...["claude-checkpoint.ts", "claude-transcript.ts"].map((name) => join47(dirname19(here), name)));
  if (harness === "pi" || harness === "dsh") {
    files.push(fileURLToPath6(new URL("capture-worker.js", dist)), fileURLToPath6(new URL("projection-" + harness + ".js", dist)));
  }
  const result = hash6(JSON.stringify(files.map((file) => [basename12(file), hash6(readFileSync11(file))])));
  fingerprints.set(harness, result);
  return result;
}

class SessionCheckpoint {
  store;
  stamp;
  file;
  key;
  source;
  constructor(store, options, stamp) {
    this.store = store;
    this.stamp = stamp;
    this.source = options.session;
    this.file = join47(store.root, ".session-checkpoints", hash6(options.ref) + ".json");
    this.key = hash6(JSON.stringify([
      readerFingerprint(options.harness),
      process.versions.bun ?? process.versions.node,
      resolve19(options.session),
      resolve19(options.workspace),
      options.harness,
      options.leaf ?? null,
      options.workspaceAlias ?? null,
      homedir5(),
      process.env.CODEX_HOME ?? null
    ]));
  }
  racyDigest(observedMs) {
    const floor = BigInt(observedMs - 1000) * 1000000n;
    if (BigInt(this.stamp.mtimeNs) < floor && BigInt(this.stamp.ctimeNs) < floor)
      return;
    const limit = 4 * 1024 ** 2;
    if (BigInt(this.stamp.size) > BigInt(limit))
      return;
    const digest = createHash27("sha256");
    let read = 0;
    for (const block of fileBuffers(this.source)) {
      read += block.length;
      if (read > limit)
        throw new Error("Session changed during capture");
      digest.update(block);
    }
    if (BigInt(read) !== BigInt(this.stamp.size))
      throw new Error("Session changed during capture");
    return digest.digest("hex");
  }
  read(expected) {
    if (!expected)
      return;
    let row;
    try {
      row = readReceipt(this.file);
    } catch {
      return;
    }
    if (!row || row.key !== this.key || row.image !== expected || JSON.stringify(row.stamp) !== JSON.stringify(this.stamp) || !Number.isSafeInteger(row.redactions) || row.redactions < 0 || !Number.isSafeInteger(row.observedMs) || row.observedMs > Date.now() || row.digest !== hash6(JSON.stringify([row.key, row.image, row.stamp, row.redactions, row.observedMs, ...row.contentDigest ? [row.contentDigest] : []])))
      return;
    const floor = BigInt(row.observedMs - 1000) * 1000000n;
    if (BigInt(this.stamp.mtimeNs) >= floor || BigInt(this.stamp.ctimeNs) >= floor) {
      if (typeof row.contentDigest !== "string" || this.racyDigest(row.observedMs) !== row.contentDigest)
        return;
    }
    const { harness, harnessVersion, nativeExtensions, native, view, notes, leafId } = this.store.image(expected);
    return { harness, harnessVersion, nativeExtensions, native, view, notes, leafId, redactions: row.redactions };
  }
  remember(image, redactions, observedMs, contentDigest) {
    const key = this.key, stamp = this.stamp;
    const digest = hash6(JSON.stringify([key, image, stamp, redactions, observedMs, ...contentDigest ? [contentDigest] : []]));
    writeReceipt(this.file, { key, image, stamp, redactions, observedMs, contentDigest, digest });
  }
}

// src/image.ts
function save(store, options) {
  if (options.harness === "codex" || options.harness === "claude")
    isolatedCodexDestination(store.root, options.harness === "codex" ? "Codex" : "Claude");
  const workspace = resolve20(options.workspace);
  if (inside(workspace, store.root))
    throw new Error("Image store must be outside captured workspace");
  if (options.resources && inside(resolve20(options.resources), store.root))
    throw new Error("Store must be outside resources");
  const observedMs = Date.now();
  const initial = stamp(options.session);
  const adapter = getHarnessAdapter(options.harness);
  const receipt = adapter.captureFiles === "single-log" && options.ref && !options.activeCaller && options.statCache !== false && !options.runtime && !options.view ? new SessionCheckpoint(store, options, initial) : undefined;
  let count;
  let reused;
  let contentDigest;
  const result = savePrepared(store, options, (expected) => {
    const cached = receipt?.read(expected);
    if (cached) {
      reused = expected;
      count = cached.redactions;
      return cached;
    }
    contentDigest = receipt?.racyDigest(observedMs);
    const spool = captureSessionSpool(options.harness, options.runtime, options.session, options.leaf, options.activeCaller);
    try {
      let header = JSON.parse(readFileSync12(spool.headerPath, "utf8"));
      const retainedHeader = adapter.nativeHeader?.(header, workspace);
      let messages = rowsFromFile(spool.messagesPath);
      if (!options.view && spool.messagePositionsPath)
        messages = applyMessagePositions(messages, rowsFromFile(spool.messagePositionsPath));
      if (options.view) {
        const headerPath = join48(spool.directory, "override-header.json");
        const messagesPath = join48(spool.directory, "override-messages.jsonl");
        spoolContextFile(options.view, headerPath, messagesPath);
        header = JSON.parse(readFileSync12(headerPath, "utf8"));
        messages = rowsFromFile(messagesPath);
        Object.assign(header, retainedHeader);
      }
      if (!options.activeCaller)
        assertStamp(options.session, spool.sourceStamp);
      const plane = writeSessionPlane(store, {
        ...spool,
        native: rowsFromFile(spool.nativePath),
        header,
        messages,
        model: JSON.parse(readFileSync12(spool.modelPath, "utf8"))
      }, options);
      if (spool.artifactsPath) {
        const report = { count: 0, excluded: [] };
        plane.artifacts = snapshotTree(store, spool.artifactsPath, report, "resources");
        plane.artifactExclusions = report.excluded.map((path) => "artifacts/" + path);
        plane.redactions += report.count;
      }
      count = plane.redactions;
      return plane;
    } finally {
      rmSync11(spool.directory, { recursive: true, force: true });
    }
  }, () => {
    if (!options.activeCaller)
      assertStamp(options.session, initial);
    if (contentDigest && receipt?.racyDigest(observedMs) !== contentDigest)
      throw new Error("Session changed during capture");
    options.verifySelection?.();
  });
  if (receipt && count !== undefined && result.image !== reused) {
    try {
      receipt.remember(result.image, count, observedMs, contentDigest);
    } catch {}
  }
  return { ...result, sessionCache: reused ? "hit" : receipt ? "miss" : "off" };
}
function saveCapture(store, capture, options, sourceBytes) {
  if (!Array.isArray(capture.context.messages))
    throw new Error("Capture view must contain a messages array");
  const { messages, ...header } = capture.context;
  const verify = sourceBytes ? () => {
    const actual = createHash28("sha256");
    for (const bytes of fileBuffers(options.session))
      actual.update(bytes);
    if (actual.digest("hex") !== createHash28("sha256").update(sourceBytes).digest("hex"))
      throw new Error("Session changed during capture, retry after flush");
  } : undefined;
  return saveCaptureRecords(store, {
    ...capture,
    native: stringRows(capture.native),
    header,
    messages: capture.messagePositions ? applyMessagePositions(messages, capture.messagePositions) : messages
  }, options, verify);
}
function saveCaptureRecords(store, capture, options, verifySource) {
  return savePrepared(store, options, () => writeSessionPlane(store, capture, options), () => {
    verifySource?.();
    capture.verifySource?.();
  });
}
function savePrepared(store, options, prepare, verify) {
  return withStoreActivity(store.root, () => withSourceStatCache(store, options.statCache === false ? "off" : "save", (cache) => savePreparedActive(store, options, cache, prepare, verify)));
}
function savePolicy(store, manifest, previous) {
  const bytes = Buffer.from(canonical(manifest));
  const current = createHash28("sha256").update(bytes).digest("hex");
  if (previous?.policy === current)
    return previous.policy;
  if (previous?.policy) {
    const old = store.json(previous.policy);
    if (old.entries.length === manifest.entries.length) {
      const entries = manifest.entries.map((entry, index) => ({
        ...entry,
        physicalBytes: old.entries[index].physicalBytes
      }));
      const digest = createHash28("sha256").update(canonical({ ...manifest, entries })).digest("hex");
      if (digest === previous.policy)
        return previous.policy;
    }
  }
  return store.put(bytes);
}
function savePreparedActive(store, options, cache, prepare, verify) {
  const cwd = resolve20(options.workspace);
  const alias = options.workspaceAlias;
  const verifyAlias = () => {
    if (alias !== undefined && (!isAbsolute9(alias) || realpathSync19(alias) !== realpathSync19(cwd)))
      throw new Error("Native session cwd alias does not resolve to the captured workspace");
  };
  verifyAlias();
  const externalServices = captureExternalServices(cwd);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  if (inside(cwd, store.root))
    throw new Error("Image store must be outside captured workspace");
  if (options.resources && inside(resolve20(options.resources), store.root))
    throw new Error("Store must be outside resources");
  const report = {
    count: 0,
    excluded: [],
    includeEphemeral: options.includeEphemeral,
    strictSymlinks: options.strictSymlinks
  };
  const plane = prepare(expected);
  report.count += plane.redactions;
  if (plane.artifactExclusions)
    report.excluded.push(...plane.artifactExclusions);
  const mode = options.workspaceMode ?? "full";
  const include = workspaceFilter(mode, options.include);
  if (options.localHandoff && mode !== "none")
    throw new Error("An in-place handoff requires workspace mode none");
  let layout = null;
  let canSelectProjectSkills = true;
  if (!options.localHandoff) {
    try {
      layout = workspaceGit(cwd);
    } catch (error) {
      if (mode !== "none")
        throw error;
      canSelectProjectSkills = false;
      plane.notes.push("Session captured without project skills because Git could not verify workspace exclusions.");
    }
  }
  const checkpoint = options.ref && mode === "full" && !options.strictSymlinks && !options.includeEphemeral && options.statCache !== false && !cache.stats.unavailable ? WorkspaceCheckpoint.observe(store, cwd, layout, options.ref, expected) : undefined;
  const reused = checkpoint?.read(expected, cache);
  if (!reused)
    cache.witness = checkpoint?.witness;
  const startWorkspace = capturedTotals(cache.stats);
  const workspaceId = mode === "none" ? store.putJson({ kind: "tree", entries: [] }) : reused?.patch?.id ?? reused?.image.workspace ?? snapshotTree(store, cwd, report, "workspace", mode === "full" ? undefined : include, cache, layout, checkpoint?.gitInventory);
  if (reused) {
    report.count += reused.workspace.count + (reused.patch?.redactions ?? 0);
    for (const path of reused.workspaceExcluded)
      report.excluded.push(path);
    cache.stats.hits += reused.workspace.files - (reused.patch?.files ?? 0);
    if (reused.patch) {
      cache.stats.patchedFiles = reused.patch.files;
      cache.stats.misses += reused.patch.files;
    }
    cache.stats.sourceBytesReused += reused.workspace.bytes - (reused.patch?.bytes ?? 0);
    cache.stats.sourceLogicalBytes += reused.workspace.bytes;
  }
  const workspaceCounts = {
    ...totalDifference(startWorkspace, capturedTotals(cache.stats)),
    count: report.count - plane.redactions,
    excluded: report.excluded.length
  };
  cache.witness = undefined;
  const resourcePath = options.resources ? resolve20(options.resources) : undefined;
  let resourcesId;
  if (options.localHandoff) {
    const admitted = (path) => skillsOnly(path) || path === "AGENTS.md" || path === "CLAUDE.md";
    const metadata = snapshotTree(store, cwd, report, "workspace", admitted, cache, null, undefined, (prefix) => metadataChildren(prefix, resourcePath === cwd));
    const extra = resourcePath && resourcePath !== cwd ? snapshotTree(store, resourcePath, report, "resources", admitted, cache, null, undefined, (prefix) => metadataChildren(prefix, true)) : resourcePath === cwd ? metadata : undefined;
    resourcesId = skillResources(store, metadata, extra, true);
  } else {
    resourcesId = resourcePath ? snapshotTree(store, resourcePath, report, "resources", mode === "full" ? undefined : skillsOnly, cache) : undefined;
    if (mode === "none" && canSelectProjectSkills) {
      const projectSkills = snapshotTree(store, cwd, report, "workspace", skillsOnly, cache, layout);
      resourcesId = skillResources(store, projectSkills, resourcesId);
    }
  }
  const startGit = capturedTotals(cache.stats), beforeGitRedactions = report.count, beforeGitExcluded = report.excluded.length;
  if (!reused)
    cache.witness = checkpoint?.witness;
  const git = reused ? reused.image.git : mode === "full" ? snapshotGit(store, cwd, report, cache, layout) : undefined;
  if (reused) {
    report.count += reused.git.count;
    for (const path of reused.gitExcluded)
      report.excluded.push(path);
    cache.stats.hits += reused.git.files;
    cache.stats.sourceBytesReused += reused.git.bytes;
    cache.stats.sourceLogicalBytes += reused.git.bytes;
  }
  const gitCounts = {
    ...totalDifference(startGit, capturedTotals(cache.stats)),
    count: report.count - beforeGitRedactions,
    excluded: report.excluded.length - beforeGitExcluded
  };
  verify();
  verifyAlias();
  const previous = expected && mode === "full" ? reused?.image ?? store.image(expected) : undefined;
  const policy = reused ? reused.image.policy : report.policyManifest ? savePolicy(store, report.policyManifest, previous?.cwd === cwd ? previous : undefined) : undefined;
  const parent = options.parent && (mode === "full" || options.localHandoff) ? store.resolve(options.parent) : mode === "full" ? expected : undefined;
  const image = {
    ...externalServices?.length ? { externalServices } : {},
    kind: "image",
    version: 1,
    platform: { os: process.platform, arch: process.arch },
    harness: plane.harness,
    harnessVersion: plane.harnessVersion,
    cwd,
    ...resourcesId ? { resourceRoot: mode !== "full" && (!resourcePath || resourcePath === cwd) ? "/agent-go/resources" : resourcePath, resources: resourcesId } : {},
    ...mode !== "full" ? { workspaceMode: mode } : {},
    ...plane.nativeExtensions ? { nativeExtensions: plane.nativeExtensions } : {},
    ...plane.artifacts ? { artifacts: plane.artifacts } : {},
    workspace: workspaceId,
    native: plane.native,
    ...git ? { git } : {},
    ...policy ? { policy } : {},
    view: plane.view,
    ...parent ? { parent } : {},
    redactions: { count: report.count, excluded: report.excluded, ...report.skippedExternalSymlinks?.length ? { skippedExternalSymlinks: report.skippedExternalSymlinks } : {} },
    notes: plane.notes,
    ...plane.leafId ? { leafId: plane.leafId } : {}
  };
  let id;
  if (expected && previous) {
    const contentOnly = (value) => canonical({ ...value, parent: undefined, branch: undefined });
    if (contentOnly(previous) === contentOnly(image))
      id = expected;
  }
  if (id && options.parent && image.parent && image.parent !== expected)
    store.validateReachable(image.parent);
  id ??= store.putJson(image);
  if (options.ref)
    store.publish(options.ref, id, expected);
  else if (options.localHandoff)
    store.reachable(id);
  else
    store.validateReachable(id);
  if (checkpoint && !cache.stats.unavailable && (!reused || id !== expected)) {
    try {
      checkpoint.remember(id, workspaceCounts, gitCounts);
    } catch {}
  }
  const workspaceCache = reused && !reused.patch ? "hit" : checkpoint ? "miss" : "off";
  return { image: id, report: image.redactions, notes: image.notes, statCache: cache.stats, workspaceCache };
}
function writeSessionPlane(store, capture, options) {
  const cwd = resolve20(options.workspace), alias = options.workspaceAlias;
  let redactions = 0;
  const native = [];
  const target = 1024 * 1024;
  let segment;
  let records = 0;
  let bytes = 0;
  const flush = () => {
    if (segment && bytes)
      native.push(store.put(segment.subarray(0, bytes)));
    records = 0;
    bytes = 0;
  };
  function scrub(value) {
    const result = scrubJson(value);
    redactions += result.count;
    return result.value;
  }
  const sanitizedRows = capture.harness === "claude" ? rewriteClaudeArchive(capture.native, (r) => scrub(r)) : function* () {
    for (const row of capture.native)
      yield scrub(row);
  }();
  let relatedDesktopRoots = [];
  for (const row of sanitizedRows) {
    if (capture.harness === "codex" && !native.length && !records && row && typeof row === "object" && !Array.isArray(row) && row.type === "session_meta") {
      const declared = row.payload.runtime_workspace_roots;
      if (Array.isArray(declared) && declared.length) {
        const roots = worktreeRoots(cwd);
        relatedDesktopRoots = declared.filter((path) => typeof path === "string" && path !== cwd && roots.has(canonicalDirectory(path) ?? ""));
      }
    }
    const line = JSON.stringify(row) + `
`;
    const length = Buffer.byteLength(line);
    if (records >= 64 || bytes + length > target)
      flush();
    if (length > target) {
      const directory = mkdtempSync8(join48(tmpdir8(), "agent-go-segments-"));
      try {
        const path = join48(directory, "segment.jsonl");
        const fd = openSync26(path, "wx", 384);
        try {
          for (let start = 0;start < line.length; ) {
            let end = Math.min(start + 32 * 1024, line.length);
            const last = line.charCodeAt(end - 1);
            if (end < line.length && last >= 55296 && last <= 56319)
              end--;
            writeAll(fd, line.slice(start, end));
            start = end;
          }
        } finally {
          closeSync26(fd);
        }
        native.push(store.putFile(path));
      } finally {
        rmSync11(directory, { recursive: true, force: true });
      }
    } else {
      segment ??= Buffer.allocUnsafe(target);
      bytes += segment.write(line, bytes, length, "utf8");
      records++;
    }
  }
  flush();
  const sourceEnvironment = capture.header.agentGoEnvironment;
  const environment = sourceEnvironment && typeof sourceEnvironment === "object" && !Array.isArray(sourceEnvironment) ? { ...sourceEnvironment } : { version: 1, home: homedir6() };
  delete environment.relatedDesktopRoots;
  if (relatedDesktopRoots.length)
    environment.relatedDesktopRoots = relatedDesktopRoots;
  delete environment.workspaceAlias;
  if (alias !== undefined && alias !== cwd)
    environment.workspaceAlias = alias;
  const cleanHeader = scrubJson({ ...capture.header, agentGoEnvironment: environment });
  redactions += cleanHeader.count;
  const cleanModel = scrubJson(capture.model);
  redactions += cleanModel.count;
  const putView = (value) => store.put(Buffer.from(JSON.stringify(value)));
  const viewMessages = [];
  const hiddenUserRows = [];
  const summaryRows = [];
  const provenance = new ToolProvenanceCollector(capture.harness, cleanHeader.value);
  for (const message of capture.messages) {
    let input = message;
    if (input && typeof input === "object" && !Array.isArray(input) && input.role === "user" && (input.capsuleHostContext === true || input.capsuleCompactionContext === true)) {
      (input.capsuleCompactionContext === true ? summaryRows : hiddenUserRows).push(viewMessages.length);
      const { capsuleHostContext, capsuleCompactionContext, ...wire } = input;
      input = wire;
    }
    const clean = scrubJson(input);
    redactions += clean.count;
    provenance.visit(clean.value);
    viewMessages.push(putView(clean.value));
  }
  const header = cleanHeader.value;
  const dialect = provenance.finish(header.agentGoToolDialect);
  if (dialect !== undefined)
    header.agentGoToolDialect = dialect;
  return {
    harness: capture.harness,
    harnessVersion: capture.harnessVersion,
    notes: capture.notes,
    leafId: capture.leafId,
    ...capture.nativeExtensions ? { nativeExtensions: capture.nativeExtensions } : {},
    native,
    view: {
      header: putView(cleanHeader.value),
      messages: viewMessages,
      ...hiddenUserRows.length ? { hiddenUserRows } : {},
      ...summaryRows.length ? { summaryRows } : {},
      model: putView(cleanModel.value)
    },
    redactions
  };
}
function fork(store, imageOrRef, ref) {
  return withStoreActivity(store.root, () => forkActive(store, imageOrRef, ref));
}
function forkActive(store, imageOrRef, ref) {
  const expected = ref ? store.readRef(ref) : undefined;
  const parent = store.resolve(imageOrRef);
  store.reachable(parent);
  const image = store.image(parent);
  const branch = randomUUID13();
  const id = store.putJson({ ...image, parent, branch });
  if (ref)
    store.publish(ref, id, expected);
  return { image: id, branch, parent };
}
function load(store, imageOrRef, destination, target, options = {}) {
  requireReceiver2(target ?? store.image(store.resolve(imageOrRef)).harness);
  return withStoreActivity(store.root, () => loadActive(store, imageOrRef, destination, target, options));
}
function loadActive(store, imageOrRef, destination, target, options = {}) {
  const id = store.resolve(imageOrRef);
  store.reachable(id);
  const image = store.image(id);
  const into = resolve20(destination);
  if (existsSync15(into))
    throw new Error("Destination already exists");
  const harness = target ?? image.harness;
  const receiver = getReceiver(harness);
  if (harness === "codex" || harness === "claude") {
    const host = harness === "codex" ? "Codex" : "Claude";
    isolatedCodexDestination(into, host);
    if (options.attach)
      isolatedCodexDestination(options.attach, host);
  }
  const attached = options.attach ? attachRoot(options.attach, into, store.root) : undefined;
  if (!attached && options.onConflict)
    throw new Error("--on-conflict requires --attach");
  const desktop = options.desktop;
  const cwd = attached ?? desktop?.cwd ?? join48(into, "workspace");
  const resourceRoot = image.resourceRoot === image.cwd ? cwd : join48(into, "resources");
  const mappings = [[image.cwd, cwd]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd)
    mappings.push([image.resourceRoot, resourceRoot]);
  const sourceHead = store.json(image.view.header);
  const environment = sourceHead.agentGoEnvironment;
  if (environment?.version === 1 && environment.workspaceAlias !== undefined) {
    const alias = environment.workspaceAlias;
    if (typeof alias !== "string" || !isAbsolute9(alias) || dirname20(alias) === alias)
      throw new Error("Invalid workspace alias in captured environment");
    if (alias !== image.cwd)
      mappings.push([alias, cwd]);
  }
  if (image.harness === "codex" && harness === "codex" && typeof sourceHead.agentGoCodexHome === "string") {
    mappings.push([sourceHead.agentGoCodexHome, desktop?.home ?? join48(into, "state", "codex")]);
  }
  const claude = sourceHead.agentGoClaude;
  if (image.harness === "claude" && harness === "claude" && typeof claude?.config === "string" && isAbsolute9(claude.config) && dirname20(claude.config) !== claude.config)
    mappings.push([claude.config, desktop?.home ?? join48(into, "state", "claude")]);
  const head = relocate(sourceHead, mappings);
  const sourceHome = environment?.version === 1 && typeof environment.home === "string" ? environment.home : undefined;
  const crossHarness = harness !== image.harness;
  const hiddenRows = new Set(crossHarness ? image.view.hiddenUserRows : []);
  const summaries = new Set(crossHarness ? image.view.summaryRows : []);
  function* storedMessages() {
    for (const [index, id] of image.view.messages.entries()) {
      const message = store.json(id);
      if (hiddenRows.has(index)) {
        if (message.role !== "user")
          throw new Error("Hidden view position is not a user message");
        continue;
      }
      const relocated = relocate(message, mappings);
      if (summaries.has(index)) {
        if (message.role !== "user")
          throw new Error("Summary view position is not a user message");
        relocated.capsuleCompactionContext = true;
      }
      yield relocated;
    }
  }
  const model = store.json(image.view.model);
  const platform = platformTransition(image.platform);
  const changes = platform.notice ? [platform.notice] : [];
  let declaredDesktopCwd;
  const nativeRows = function* () {
    const chunks = function* () {
      for (const chunk of image.native)
        yield* verifiedObjectBuffers(store.objectPath(chunk), chunk);
    };
    if (image.harness === "claude") {
      yield* rewriteClaudeArchive(jsonLines(chunks()), (r) => relocate(r, mappings));
      return;
    }
    let first = true;
    for (const row of jsonLines(chunks(), image.harness === "codex" ? undefined : Infinity)) {
      if (image.harness === "codex") {
        const payload = validateCodexRow(row, first);
        if (first && payload.cwd !== image.cwd && Array.isArray(payload.runtime_workspace_roots) && payload.runtime_workspace_roots.includes(image.cwd) && typeof payload.cwd === "string")
          declaredDesktopCwd = payload.cwd;
        if (harness === "codex" && (first || row.type === "turn_context") && Array.isArray(payload.runtime_workspace_roots) && Array.isArray(environment?.relatedDesktopRoots)) {
          const related = new Set(environment.relatedDesktopRoots);
          payload.runtime_workspace_roots = [...new Set(payload.runtime_workspace_roots.map((path) => related.has(path) ? image.cwd : path))];
        }
        if (harness === "codex" && declaredDesktopCwd && payload.cwd === declaredDesktopCwd && (first || row.type === "turn_context"))
          payload.cwd = image.cwd;
      }
      first = false;
      yield relocate(row, mappings);
    }
  };
  const claudeDisplay = crossHarness && image.harness === "claude" ? claudeVisibility(nativeRows, storedMessages, sourceHead) : undefined;
  const messages = () => {
    const rows = storedMessages();
    if (!crossHarness)
      return rows;
    return desktopMessages(claudeDisplay ? claudeDisplay(rows) : rows);
  };
  const probe = nativeRows();
  let nativeHeader;
  try {
    const first = probe.next();
    if (first.done)
      throw new Error("Image has no native session header");
    nativeHeader = first.value;
  } finally {
    probe.return(undefined);
  }
  const sourceId = getHarnessAdapter(image.harness).sourceId(nativeHeader, sourceHead);
  const requestedId = desktop?.sessionId ?? (attached ? randomUUID13() : image.branch ?? sourceId);
  const sessionId = receiver.useId(requestedId);
  const state = !crossHarness ? undefined : image.harness === "claude" ? claudeTodoState(messages(), nativeRows) : foldMigrationState(nativeRows, image.harness, image.leafId);
  const handoff = crossHarness ? {
    version: 1,
    sourceHarness: image.harness,
    targetHarness: harness,
    workspace: cwd,
    rewriteBuiltins: options.rewriteBuiltins !== false,
    availableTargetTools: targetBuiltinTools(harness, options.availableTargetTools),
    toolMap: [],
    unavailableMedia: [],
    state,
    platformNotice: platform.notice
  } : undefined;
  if (desktop && handoff && harness === "dsh") {
    handoff.sourceModel = String(model.modelId ?? model.model ?? "unspecified");
    changes.push("DSH Desktop selects its configured receiver model during native registration.");
  }
  const provenance = head.agentGoToolDialect;
  if (provenance && (provenance.version !== 1 || provenance.harness !== image.harness))
    throw new Error("Invalid captured tool dialect provenance");
  const sourceBuiltinTools = Array.isArray(provenance?.builtins) ? provenance.builtins.map(String) : undefined;
  const sourceCustomTools = Array.isArray(provenance?.custom) ? provenance.custom.map(String) : undefined;
  if (crossHarness && !provenance)
    changes.push("Source tool dialect inferred from the pinned harness and each historical argument schema.");
  const restoredRows = function* () {
    if (harness !== image.harness) {
      yield* convertSessionRows(head, messages(), model, harness, cwd, sessionId, changes, {
        ...options,
        desktopImportTime: desktop?.timestamp,
        sourceHarness: image.harness,
        sourceBuiltinTools,
        sourceCustomTools,
        sourceToolProvenance: typeof provenance?.provenance === "string" ? provenance.provenance : undefined,
        sourceArchive: "source-native.jsonl",
        sourceCwd: image.cwd,
        sourceHome,
        pathMappings: mappings,
        state,
        handoff
      });
      return;
    }
    if (harness === "claude") {
      for (const row of nativeRows())
        yield { ...row, sessionId };
      return;
    }
    let first = true;
    let leafFound = false;
    for (const row of nativeRows()) {
      if (first) {
        if (harness === "codex") {
          const metadata = row.payload;
          if (metadata.id !== sessionId)
            metadata.forked_from_id = String(metadata.id);
          metadata.id = sessionId;
          if (metadata.session_id === sourceId)
            metadata.session_id = sessionId;
        } else
          row.id = sessionId;
        first = false;
      } else if (row.id === image.leafId)
        leafFound = true;
      yield row;
    }
    if (image.harness === "pi" && image.leafId) {
      if (!leafFound)
        throw new Error("Image leaf does not exist in native history");
      yield {
        type: "custom",
        id: `agenti-leaf-${id.slice(0, 24)}`,
        parentId: image.leafId,
        timestamp: "2000-01-01T00:00:00.000Z",
        customType: "agenti/selected-leaf",
        data: { leafId: image.leafId }
      };
    }
  };
  const sessionRelative = receiver.sessionPath({ cwd, sessionId, timestamp: nativeHeader.payload?.timestamp ?? nativeHeader.timestamp ?? nativeHeader.createdAt });
  const sessionPath = join48(into, sessionRelative);
  const sourceVersion = image.harness === "codex" ? nativeHeader.payload.cli_version : image.harness === "claude" ? image.harnessVersion : undefined;
  const readerVersion = sourceVersion === undefined ? image.harnessVersion : undefined;
  const structuralProducer = image.harness === "claude" ? claude?.structuralProducer : undefined;
  const version = versionTier(image.harness, structuralProducer ?? sourceVersion ?? readerVersion);
  const extensions = image.nativeExtensions;
  const transcriptOnly = image.harness === "claude" && claude?.viewSource === "transcript-only";
  const compatibility = {
    ...transcriptOnly ? { viewSource: "transcript-only" } : {},
    tier: extensions?.length || transcriptOnly ? "compatible-structural" : version,
    harness: image.harness,
    sourceVersion,
    ...readerVersion ? { readerVersion } : {},
    ...structuralProducer ? { structuralProducer } : {},
    verifiedVersion: verifiedVersions[image.harness],
    nativeExtensions: "retained",
    validation: "structural",
    ...extensions?.length ? { features: extensions } : {}
  };
  const recovery = {
    image: id,
    directory: into,
    harness,
    platform,
    workspace: cwd,
    ...compatibility.tier !== "unsupported" ? { compatibility } : {},
    ...compatibility.tier === "compatible-structural" ? { compatibilityWarning: compatibility } : {},
    ...image.artifacts ? { artifacts: join48(into, "artifacts") } : {},
    activatedResources: [],
    attachReceipt: undefined,
    resources: image.resources ? resourceRoot : undefined,
    ...image.externalServices?.length ? { externalServices: image.externalServices } : {},
    ...harness === "claude" ? { claudeHome: desktop?.home ?? join48(into, "state", "claude"), resumeArgv: ["claude", "--resume", sessionId] } : {},
    ...harness === "codex" ? { codexHome: desktop?.home ?? join48(into, "state", "codex"), resumeArgv: ["codex", "resume", sessionId] } : {},
    session: sessionPath,
    sessionId,
    model,
    mappings,
    changes,
    redactions: image.redactions,
    notes: image.notes,
    ...handoff ? { handoff, source: {
      harness: image.harness,
      image: id,
      store: store.root,
      cwd: image.cwd,
      archive: join48(into, "source-native.jsonl"),
      ...image.leafId ? { selectedLeaf: image.leafId } : {}
    } } : {},
    ...image.policy ? { policyManifest: "policy-manifest.json", policyHash: image.policy } : {}
  };
  mkdirSync14(dirname20(into), { recursive: true });
  const staging = join48(dirname20(into), `.agenti-${randomUUID13()}`);
  mkdirSync14(staging, { mode: 448 });
  const directoryModes = [];
  let applyingModes = false;
  let installed;
  let published = false, activationPending = false;
  let reservation;
  try {
    const importedResource = (path) => path === "AGENTS.md" || path === "CLAUDE.md" || skillsOnly(path) && (!path.startsWith("skills/") || image.resourceRoot === image.cwd);
    if (!desktop?.keepWorkspace)
      restoreTree(store, image.workspace, join48(staging, "workspace"), image.workflow || attached ? mappings : [], directoryModes, attached && !image.workflow ? importedResource : undefined);
    if (!desktop?.keepWorkspace && !attached && image.git)
      restoreTree(store, image.git, join48(staging, "workspace/.git"), mappings, directoryModes);
    if (image.artifacts)
      restoreTree(store, image.artifacts, join48(staging, "artifacts"), [], directoryModes);
    if (image.resources && image.resourceRoot !== image.cwd)
      restoreTree(store, image.resources, join48(staging, "resources"), mappings, directoryModes);
    if (!desktop?.keepWorkspace)
      recovery.activatedResources = bootstrapResources(image.resources ? join48(staging, image.resourceRoot === image.cwd ? "workspace" : "resources") : undefined, join48(staging, "workspace"), harness, attached, image.harness);
    if (crossHarness) {
      const archive = openSync26(join48(staging, "source-native.jsonl"), "wx", 384);
      try {
        for (const object of image.native)
          for (const bytes of verifiedObjectBuffers(store.objectPath(object), object))
            writeAll(archive, bytes);
      } finally {
        closeSync26(archive);
      }
    }
    const stagedSession = join48(staging, sessionRelative);
    mkdirSync14(dirname20(stagedSession), { recursive: true });
    const rows = harness === "codex" && desktop ? codexReceiverRows(restoredRows(), desktop.home, changes) : restoredRows();
    const receiverContext = (platform.notice || state?.todos?.length) && (harness !== "claude" || crossHarness);
    writeJsonRows(stagedSession, receiverContext ? appendPlatformNotice(rows, platform.notice, harness, id, state?.todos) : rows);
    const view = openSync26(join48(staging, "view.json"), "wx", 384);
    try {
      const prefix = JSON.stringify(head);
      writeAll(view, prefix.slice(0, -1) + (Object.keys(head).length ? "," : "") + '"messages":[');
      let first = true;
      for (const message of messages()) {
        options.onViewMessage?.(message);
        if (!first)
          writeAll(view, ",");
        writeAll(view, JSON.stringify(message));
        first = false;
      }
      writeAll(view, `]}
`);
    } finally {
      closeSync26(view);
    }
    if (image.policy) {
      const manifest = validatePolicyManifest(store.json(image.policy));
      for (const entry of manifest.entries)
        if (entry.action === "reference")
          verifyReference(desktop?.keepWorkspace ? cwd : join48(staging, "workspace"), entry);
      writeFileSync13(join48(staging, "policy-manifest.json"), JSON.stringify(manifest, null, 2) + `
`, { mode: 384, flag: "wx" });
    }
    if (attached) {
      installed = overlay(staging, attached, into, options.onConflict ?? "fail", recovery.activatedResources, new Map(directoryModes));
      recovery.attachReceipt = installed.receipt;
    }
    writeFileSync13(join48(staging, "recovery.json"), `${JSON.stringify(recovery, null, 2)}
`, { mode: 384, flag: "wx" });
    if (existsSync15(into))
      throw new Error("Destination appeared during restore");
    applyingModes = true;
    for (const [path, mode] of [...directoryModes].reverse())
      if (!attached || !inside(join48(staging, "workspace"), path))
        chmodSync5(path, mode);
    mkdirSync14(into, { mode: 448 });
    reservation = lstatSync18(into);
    renameSync8(staging, into);
    reservation = undefined;
    published = true;
    if (installed) {
      rmSync11(join48(into, "workspace"), { recursive: true, force: true });
      const state = installed;
      if (options.onAttachRollback) {
        let settled = false;
        const commit = () => {
          if (!settled) {
            settled = true;
            state.release();
          }
        };
        options.onAttachRollback(() => {
          if (settled)
            return;
          try {
            state.rollback(true);
            rmSync11(into, { recursive: true, force: true });
          } finally {
            commit();
          }
        }, commit);
        activationPending = true;
      }
    }
  } catch (error) {
    if (reservation) {
      const found = lstatSync18(into, { throwIfNoEntry: false });
      if (found?.dev === reservation.dev && found.ino === reservation.ino)
        rmdirSync2(into);
    }
    installed?.rollback(published);
    if (published)
      rmSync11(into, { recursive: true, force: true });
    if (!published && applyingModes)
      for (const [path] of directoryModes)
        chmodSync5(path, 448);
    rmSync11(staging, { recursive: true, force: true });
    throw error;
  } finally {
    if (!activationPending)
      installed?.release();
  }
  return recovery;
}

// src/codex-index.ts
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// src/host-locations.ts
import { accessSync, constants as constants10, statSync as statSync10 } from "node:fs";
import { homedir as homedir7 } from "node:os";
import { delimiter, join as join49 } from "node:path";
function executable(name) {
  for (const dir of (process.env.PATH ?? "").split(delimiter).filter(Boolean)) {
    const file = join49(dir, name);
    try {
      accessSync(file, constants10.X_OK);
      if (statSync10(file).isFile())
        return file;
    } catch {}
  }
}
function hostLocation(name) {
  const home = process.env.HOME || homedir7();
  const state = harnessHome(name, process.env, home);
  const metadata = harnessCatalog2[name];
  const app = process.platform === "darwin" ? metadata.appNames.flatMap((appName) => [join49(home, "Applications", appName), join49("/Applications", appName)]).find((path) => statSync10(path, { throwIfNoEntry: false })?.isDirectory()) : undefined;
  const binary = metadata.binaryNames.map(executable).find(Boolean);
  const stateDetected = statSync10(state, { throwIfNoEntry: false })?.isDirectory() ?? false;
  const cliState = "alternateStateDirs" in metadata && metadata.alternateStateDirs.some((dir) => statSync10(join49(home, dir), { throwIfNoEntry: false })?.isDirectory());
  return { state, stateDetected, app, binary, detected: !!(binary || app || stateDetected || cliState) };
}

// src/codex-index.ts
async function indexCodexSession(home, sessionId, cwd) {
  const binary = process.env.CAPSULE_CODEX_BIN || executable("codex");
  if (!binary)
    return { status: "unavailable", method: "app-server", message: "Codex CLI was not found. Open the imported session by its resume command." };
  const env = { ...process.env, CODEX_HOME: home };
  delete env.CODEX_THREAD_ID;
  const child = spawn(binary, ["app-server", "--listen", "stdio://", "--disable", "apps"], { env, stdio: ["pipe", "pipe", "ignore"] });
  let sequence = 0, bytes = 0, stopped, stage = "startup";
  const pending = new Map;
  const fail = (error) => {
    stopped = error;
    for (const request of pending.values())
      request.reject(error);
    pending.clear();
  };
  const closed = new Promise((resolve) => child.once("close", () => {
    fail(new Error("Codex history reader stopped"));
    resolve();
  }));
  child.on("error", () => fail(new Error("Could not start Codex history reader")));
  child.stdin.on("error", () => fail(new Error("Codex history reader closed its input")));
  const lines = createInterface({ input: child.stdout });
  child.stdout.on("data", (chunk) => {
    if ((bytes += chunk.length) > 8 * 1024 * 1024) {
      fail(new Error("Codex history response exceeded its limit"));
      child.kill();
    }
  });
  lines.on("line", (line) => {
    let response;
    try {
      response = JSON.parse(line);
    } catch {
      fail(new Error("Invalid Codex history response"));
      return;
    }
    const request = pending.get(response.id);
    if (!request)
      return;
    pending.delete(response.id);
    if (response.error)
      request.reject(new Error("Codex rejected the history query (" + String(response.error.code) + ")"));
    else
      request.resolve(response.result);
  });
  const deadline = setTimeout(() => {
    fail(new Error("Codex history indexing timed out"));
    child.kill();
  }, 15000);
  function rpc(method, params) {
    if (stopped)
      return Promise.reject(stopped);
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve: (value) => resolve(value), reject });
      child.stdin.write(JSON.stringify({ id, method, params }) + `
`);
    });
  }
  const indexed = async () => {
    const page = await rpc("thread/list", { cwd, currentAccountOnly: true, includedThreadIds: [sessionId], useStateDbOnly: true });
    return page.data.some((thread) => thread.id === sessionId);
  };
  try {
    stage = "initialize";
    await rpc("initialize", { clientInfo: { name: "capsule_history_index", version: "1" }, capabilities: { experimentalApi: true } });
    child.stdin.write(JSON.stringify({ method: "initialized" }) + `
`);
    stage = "thread/read";
    await rpc("thread/read", { threadId: sessionId, includeTurns: false });
    stage = "thread/list";
    if (!await indexed()) {
      let cursor;
      for (let page = 0;page < 64; page++) {
        const listed = await rpc("thread/list", { cwd, limit: 100, modelProviders: [], currentAccountOnly: false, useStateDbOnly: false, ...cursor ? { cursor } : {} });
        if (listed.data.some((thread) => thread.id === sessionId))
          break;
        cursor = listed.nextCursor;
        if (!cursor)
          break;
      }
    }
    if (!await indexed())
      throw new Error("Codex has not indexed the imported interactive session");
    return { status: "indexed", method: "app-server" };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "query failed";
    return { status: "pending", method: "app-server", message: "Codex history indexing is pending (" + stage + ": " + reason + "). Open the imported session by its resume command." };
  } finally {
    clearTimeout(deadline);
    lines.close();
    child.stdin.end();
    const stop = setTimeout(() => child.kill(), 1000);
    await closed;
    clearTimeout(stop);
  }
}

// src/desktop-restore.ts
function publishTranscript(source, destination, home) {
  mkdirSync15(home, { recursive: true, mode: 448 });
  const tmp = mkdtempSync9(join50(home, ".capsule-import-"));
  try {
    const staged = join50(tmp, "log");
    copyFileSync4(source, staged, constants11.COPYFILE_EXCL);
    mkdirSync15(dirname21(destination), { recursive: true, mode: 448 });
    linkSync6(staged, destination);
  } finally {
    rmSync12(tmp, { recursive: true, force: true });
  }
}
async function desktopRestore(store, selector, harness, project, into, here, options = {}) {
  const image = store.image(store.resolve(selector)), host = harness ?? image.harness;
  const receiver = getReceiver(host);
  const directory = options.attach && into ? resolve21(into) : restoreDestination(selector), home = harnessHome(host);
  const profile = host === "dsh" && !options.registerDsh ? selectDshProfile(home, options.dshProfile) : options.dshProfile;
  const sessionId = receiver.newId(), timestamp = new Date().toISOString();
  const attached = options.attach;
  const newProject = !!into && !attached;
  if (newProject && lstatSync19(resolve21(into), { throwIfNoEntry: false }))
    throw new Error("Destination already exists");
  if (!newProject && !attached && !here && !worktreeRoots(project).has(canonicalDirectory(image.cwd) ?? ""))
    throw new Error("The capsule belongs to another project. Use --here to bind this directory, or --into an unused directory.");
  const cwd = newProject ? resolve21(realpathSync20(dirname21(resolve21(into))), basename13(resolve21(into))) : realpathSync20(attached ?? project);
  if (inside(home, cwd) || inside(cwd, home) || inside(store.root, cwd) || inside(cwd, store.root))
    throw new Error("Choose a project separate from the session home and capsule store");
  let undo, commit;
  const restored = load(store, selector, directory, host, {
    ...options,
    desktop: { cwd, home, sessionId, keepWorkspace: !newProject && !attached, timestamp },
    onAttachRollback: (rollback, release) => {
      undo = rollback;
      commit = release;
    }
  });
  let submitted = false;
  let published, workspaceInode;
  try {
    if (newProject) {
      const staging = mkdtempSync9(join50(dirname21(cwd), ".capsule-workspace-"));
      try {
        const workspace = join50(staging, "project");
        const source = join50(directory, "workspace");
        if (lstatSync19(source).dev === lstatSync19(staging).dev)
          renameSync9(source, workspace);
        else
          cpSync2(source, workspace, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, mode: constants11.COPYFILE_FICLONE });
        mkdirSync15(cwd, { mode: 448 });
        workspaceInode = lstatSync19(cwd);
        renameSync9(workspace, cwd);
        workspaceInode = lstatSync19(cwd);
        rmSync12(source, { recursive: true, force: true });
      } finally {
        rmSync12(staging, { recursive: true, force: true });
      }
    }
    if (receiver.desktop.kind === "plugin") {
      const cross = !!restored.handoff;
      let registration, registrationReceipt;
      if (options.registerDsh) {
        registration = await options.registerDsh({ profile, workspace: cwd, session: restored.session, sessionId, cross, submittedAt: Date.now() });
        if (registration.status !== "registered")
          throw new Error(registration.error ?? "DSH did not register the session");
        submitted = true;
        commit?.();
      } else {
        const job = submitDshImport(home, sessionId, cwd, restored.session, cross, profile);
        submitted = true;
        commit?.();
        registration = await importReceipt(job, sessionId, cwd);
        registrationReceipt = dshReceiptPath(job);
      }
      const result = {
        ...restored,
        ...registration.session ? { session: registration.session } : {},
        ...registration.provider ? { sourceModel: restored.model, model: { provider: registration.provider, model: registration.model } } : {},
        registration,
        ...registrationReceipt ? { registrationReceipt } : {}
      };
      writeFileSync14(join50(directory, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { mode: 384 });
      return result;
    }
    const destination = join50(home, receiver.desktop.path({ cwd, sessionId, timestamp }));
    publishTranscript(restored.session, destination, home);
    published = destination;
    restored.session = destination;
    const result = host === "codex" ? { ...restored, codexIndex: await indexCodexSession(home, sessionId, cwd) } : restored;
    writeFileSync14(join50(directory, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { mode: 384 });
    commit?.();
    return result;
  } catch (error) {
    if (submitted)
      throw error;
    if (published)
      rmSync12(published, { force: true });
    const stat = workspaceInode && lstatSync19(cwd, { throwIfNoEntry: false });
    if (stat && stat.ino === workspaceInode?.ino && stat.dev === workspaceInode.dev)
      rmSync12(cwd, { recursive: true });
    if (undo)
      undo();
    else
      rmSync12(directory, { recursive: true, force: true });
    throw error;
  }
}

// src/fold-tool-result.ts
var object8 = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
var integer = (v) => typeof v === "number" && Number.isSafeInteger(v);
function numeric2(text) {
  const n = Number(text);
  return /^-?\d+$/.test(text) && Number.isSafeInteger(n) ? n : undefined;
}
var exited = (exitCode, source) => ({ state: "exited", exitCode, source });
var unknown = (source = "not-recorded") => ({ state: "unknown", source });
function codexExitIndex(db, rows) {
  db.exec("CREATE TABLE codex_exits(call_id TEXT PRIMARY KEY, code INTEGER)");
  const add = db.prepare("INSERT INTO codex_exits VALUES(?,?) ON CONFLICT(call_id) DO UPDATE SET code=NULL");
  for (const row of rows) {
    const p = row.payload;
    if (row.type === "event_msg" && object8(p) && p.type === "exec_command_end" && typeof p.call_id === "string" && integer(p.exit_code))
      add.run(p.call_id, p.exit_code);
  }
  const get = db.prepare("SELECT code FROM codex_exits WHERE call_id=?");
  return (id) => get.get(id)?.code;
}
function shellTool(harness, name, args) {
  if (harness === "pi" || harness === "dsh")
    return name === "bash" && typeof args.command === "string";
  const n = name.replace(/^functions\./, "");
  if (n === "exec_command")
    return typeof args.cmd === "string";
  if (n === "shell_command")
    return typeof args.command === "string";
  if (n === "shell")
    return Array.isArray(args.command);
  return n === "write_stdin" && integer(args.session_id);
}
function codexStatus(text, name) {
  const type = name.replace(/^functions\./, "");
  const frame = type === "exec_command" || type === "write_stdin" ? /^Chunk ID: [a-f0-9]{6,32}\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nProcess exited with code (-?\d+)\r?\n(?:Original token count: \d+\r?\n)?(?:Final output|Output):(?:\r?\n|$)/.exec(text) : /^Exit code: (-?\d+)\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nOutput:(?:\r?\n|$)/.exec(text);
  const code = frame && numeric2(frame[1]);
  if (typeof code === "number")
    return exited(code, "codex-frame");
  if ((type === "exec_command" || type === "write_stdin") && /^Chunk ID: [a-f0-9]{6,32}\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nProcess running with session ID \d+\r?\n(?:Original token count: \d+\r?\n)?(?:Final output|Output):(?:\r?\n|$)/.test(text))
    return { state: "running", source: "codex-frame" };
  return unknown();
}
function shellStatus(harness, call, result, dialect, processCode) {
  const args = object8(call.arguments) ? call.arguments : {}, name = String(call.name);
  if (!shellTool(harness, name, args))
    return;
  const simple = name.replace(/^functions\./, "");
  const includes = (names) => Array.isArray(names) && (names.includes(name) || names.includes(simple));
  if (includes(dialect?.custom) || dialect?.provenance === "registry-source" && !includes(dialect.builtins))
    return unknown("custom-tool");
  const confirmedBuiltin = includes(dialect?.builtins);
  const text = typeof result.content === "string" ? result.content : Array.isArray(result.content) && result.content.length === 1 && object8(result.content[0]) && result.content[0].type === "text" && typeof result.content[0].text === "string" ? result.content[0].text : "";
  if (harness === "codex") {
    if (processCode === null)
      return unknown("ambiguous-native-events");
    if (integer(processCode))
      return exited(processCode, "codex-exec-command-end");
    return codexStatus(text, name);
  }
  const details = object8(result.details) ? result.details : undefined, structured = object8(result.structuredContent) ? result.structuredContent : undefined;
  if (typeof details?.signal === "string" && /^SIG[A-Z0-9]{1,12}$/.test(details.signal))
    return { state: "interrupted", source: "tool-metadata", signal: details.signal };
  if (integer(details?.exitCode))
    return exited(details.exitCode, "tool-metadata");
  if (integer(structured?.exit_code))
    return exited(structured.exit_code, "tool-metadata");
  if (harness === "pi") {
    if (confirmedBuiltin && result.isError === false)
      return exited(0, "pi-bash-success");
    const tail = /(?:^|\n\n)Command exited with code (-?\d+)$/.exec(text);
    const code = tail && numeric2(tail[1]);
    if (confirmedBuiltin && result.isError === true && typeof code === "number" && code !== 0)
      return exited(code, "pi-bash-error");
    if (confirmedBuiltin && result.isError === true) {
      const timeout = /(?:^|\n\n)Command timed out after \d+(?:\.\d+)? seconds(?:\. The shell exited with code (-?\d+) after \d+(?:\.\d+)? seconds, but background processes it started kept writing output until the timeout\.)?$/.exec(text);
      if (timeout) {
        const shellExit = timeout[1] && numeric2(timeout[1]);
        return typeof shellExit === "number" ? { state: "exited", source: "pi-bash-timeout", timedOut: true, exitCode: shellExit } : { state: "interrupted", source: "pi-bash-timeout" };
      }
      if (/(?:^|\n\n)Command aborted$/.test(text))
        return { state: "interrupted", source: "pi-bash-aborted" };
    }
    return !confirmedBuiltin && result.isError === true && tail ? { state: "unknown", source: "unverified-pi-tool", terminalAnnotation: tail[0].trim() } : unknown();
  }
  const annotation = /(?:^|\n)(\[exit code: -?\d{1,10}\]|\[killed by signal: SIG[A-Z0-9]{1,12}\]|\[timed out after \d{1,12}ms\])$/.exec(text);
  return annotation ? { state: "unknown", source: "dsh-text-only", terminalAnnotation: annotation[1] } : unknown();
}
function resultOutputBytes(message) {
  return Buffer.byteLength(JSON.stringify([message.content, message.details ?? null, ...message.structuredContent !== undefined ? [message.structuredContent] : []]));
}
function foldResult(harness, call, message, bytes, workspace, dialect, processCode) {
  const args = object8(call.arguments) ? call.arguments : {}, fields = {};
  for (const key of ["role", "toolCallId", "toolName", "isError", "timestamp"])
    if (message[key] !== undefined)
      fields[key] = message[key];
  const details = { foldedBytes: bytes };
  const status = shellStatus(harness, call, message, dialect, processCode);
  if (status) {
    details.processStatus = status;
    if (harness === "codex")
      fields.isError = status.state === "exited" && status.exitCode !== 0;
    if (status.state === "exited") {
      details.exitCode = status.exitCode;
    }
  } else if (object8(message.details) && integer(message.details.exitCode))
    details.exitCode = message.details.exitCode;
  const location = {};
  for (const key of ["path", "file_path", "directory", "workdir", "cwd"]) {
    if (typeof args[key] === "string" && args[key].length <= 4096)
      location[key] = args[key];
  }
  if (shellTool(harness, String(call.name), args) && !("workdir" in args) && !("cwd" in args) && !String(call.name).endsWith("write_stdin"))
    location.defaultWorkspace = workspace;
  const summary = {
    tool: call.name,
    callId: message.toolCallId,
    ...Object.keys(location).length ? { location } : {},
    ...status ? { processStatus: status } : {},
    ...details.exitCode !== undefined ? { exitCode: details.exitCode } : {}
  };
  const suffix = status?.state === "exited" && status.exitCode !== 0 ? harness === "pi" ? `

Command exited with code ` + status.exitCode : harness === "dsh" ? `
[exit code: ` + status.exitCode + "]" : `
Process exited with code ` + status.exitCode : "";
  return { ...fields, content: [{ type: "text", text: "[Capsule folded " + bytes + ` bytes of historical tool output]
` + JSON.stringify(summary) + suffix }], details };
}

// src/distill.ts
import { createHash as createHash29 } from "node:crypto";
import { mkdtempSync as mkdtempSync10, rmSync as rmSync13 } from "node:fs";
import { tmpdir as tmpdir9 } from "node:os";
import { join as join51 } from "node:path";
var workspace = "/agent-go/workspace";
var resourceRoot = "/agent-go/resources";
var uuid3 = (s) => [s.slice(0, 8), s.slice(8, 12), "4" + s.slice(13, 16), "8" + s.slice(17, 20), s.slice(20, 32)].join("-");
function turnSelection(expression) {
  if (expression === undefined)
    return [];
  return expression.split(",").map((part) => {
    const match = /^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(part);
    if (!match)
      throw new Error("Expected one-based turn windows such as 1,3-5");
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(last) || first > last)
      throw new Error("Invalid turn window");
    return { first, last };
  });
}
function* piBranch(store, image, db, requestedLeaf) {
  db.exec("CREATE TABLE entries(seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,parent TEXT,body TEXT NOT NULL); CREATE TABLE selected(seq INTEGER PRIMARY KEY); CREATE TABLE edits(id TEXT PRIMARY KEY,body TEXT);");
  const insert = db.prepare("INSERT INTO entries VALUES(?,?,?,?)");
  const chunks = function* () {
    for (const id of image.native)
      yield* verifiedObjectBuffers(store.objectPath(id), id);
  };
  const native = jsonLines(chunks());
  const head = native.next().value;
  if (head?.type !== "session" || head.version !== 3)
    throw new Error("Unsupported Pi session format");
  let tail, index = 0;
  for (const entry of native) {
    if (typeof entry.id !== "string" || !(entry.parentId === null || typeof entry.parentId === "string"))
      throw new Error("Malformed Pi branch identity");
    tail = entry.id;
    insert.run(++index, tail, entry.parentId, JSON.stringify(entry));
  }
  let leaf = requestedLeaf ?? image.leafId ?? tail, max = index + 1;
  const find = db.prepare("SELECT seq,parent FROM entries WHERE id=?"), select = db.prepare("INSERT INTO selected VALUES(?)");
  while (leaf) {
    const record = find.get(leaf);
    if (!record || Number(record.seq) >= max)
      throw new Error("Selected Pi leaf has a missing or cyclic parent");
    max = Number(record.seq);
    select.run(max);
    leaf = record.parent ?? undefined;
  }
  const path = () => db.prepare("SELECT body FROM entries JOIN selected USING(seq) ORDER BY seq").iterate();
  const edit = db.prepare("INSERT OR REPLACE INTO edits VALUES(?,?)");
  for (const record of path()) {
    const entry = JSON.parse(String(record.body));
    if (entry.type === "context_edit")
      edit.run(entry.targetId, JSON.stringify(entry.replacement));
  }
  const replacement = db.prepare("SELECT body FROM edits WHERE id=?");
  for (const record of path()) {
    const entry = JSON.parse(String(record.body));
    if (entry.type !== "message")
      continue;
    const value = replacement.get(entry.id);
    if (value) {
      const edit = JSON.parse(String(value.body));
      if (edit === null)
        continue;
      if (!("content" in edit))
        throw new Error("Invalid Pi context edit");
      entry.message.content = typeof edit.content === "string" && entry.message.role !== "user" ? [{ type: "text", text: edit.content }] : edit.content;
    }
    yield entry.message;
  }
}
function* claudeTeaching(rows, db, selectedLeaf) {
  db.exec("CREATE TABLE transcript(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,parent TEXT,body TEXT); CREATE TABLE path(seq INTEGER PRIMARY KEY)");
  const add = db.prepare("INSERT INTO transcript(id,parent,body) VALUES(?,?,?)");
  let leaf = "";
  for (const row of rows) {
    if (row.isSidechain || typeof row.uuid !== "string" || !(row.parentUuid === null || typeof row.parentUuid === "string"))
      continue;
    add.run(row.uuid, row.parentUuid, JSON.stringify(row));
    if (row.type === "assistant" || row.type === "user")
      leaf = row.uuid;
  }
  const get = db.prepare("SELECT seq,parent FROM transcript WHERE id=?"), keep = db.prepare("INSERT INTO path VALUES(?)");
  if (selectedLeaf)
    leaf = selectedLeaf;
  let before = Infinity;
  while (leaf) {
    const record = get.get(leaf);
    if (!record || Number(record.seq) >= before)
      throw new Error("Incomplete Claude teaching ancestry");
    before = Number(record.seq);
    keep.run(before);
    leaf = String(record.parent ?? "");
  }
  const pending = new Map;
  for (const record of db.prepare("SELECT body FROM transcript JOIN path USING(seq) ORDER BY seq").iterate()) {
    const row = JSON.parse(String(record.body));
    if (row.type !== "user" && row.type !== "assistant" || row.isMeta || row.isCompactSummary || row.isApiErrorMessage)
      continue;
    const message = row.message;
    const content = Array.isArray(message.content) ? message.content.filter((b) => !["thinking", "redacted_thinking"].includes(String(b.type))) : message.content;
    const projected = [];
    projectClaudeMessage({ ...message, content }, pending, (m) => projected.push(m));
    yield* projected;
  }
  if (pending.size)
    throw new Error("Incomplete Claude teaching tool history");
}
function* authoredMessages(store, image, db, leaf) {
  const bytes = function* () {
    for (const segment of image.native)
      yield* verifiedObjectBuffers(store.objectPath(segment), segment);
  };
  switch (image.harness) {
    case "codex":
      yield* groupCodexCalls(codexTeachingMessages(jsonLines(bytes())));
      return;
    case "claude": {
      const head = store.json(image.view.header).agentGoClaude;
      const selected = head && typeof head === "object" && !Array.isArray(head) ? head.sourceLeaf : undefined;
      yield* claudeTeaching(jsonLines(bytes()), db, typeof selected === "string" ? selected : undefined);
      return;
    }
    case "pi":
      yield* piBranch(store, image, db, leaf);
      return;
    case "dsh":
      for (const { message } of dshAuthoredView(store, image, db))
        yield message;
      return;
    case "antigravity":
      for (const id of image.view.messages)
        yield store.json(id);
  }
}
function fields2(source, names) {
  return Object.fromEntries(names.filter((name) => source[name] !== undefined).map((name) => [name, source[name]]));
}
function saveTemplate(store, selector, options, db) {
  const source = store.resolve(selector), image = store.image(source);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  const mode = options.workspaceMode ?? "skeleton", included = workspaceFilter(mode, options.include);
  const limit = options.maxToolOutputBytes ?? 16384, ranges = turnSelection(options.turns);
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new Error("Invalid tool output byte limit");
  if (image.harness !== "pi" && options.leaf)
    throw new Error("--leaf requires a Pi source");
  const mappings = [[image.cwd, workspace]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd)
    mappings.push([image.resourceRoot, resourceRoot]);
  const model = fields2(store.json(image.view.model), ["provider", "modelId", "model", "thinkingLevel", "reasoningEffort"]);
  const header = fields2(store.json(image.view.header), ["agentGoToolDialect"]);
  const codexRows = function* () {
    for (const segment of image.native)
      yield* verifiedObjectBuffers(store.objectPath(segment), segment);
  };
  const nativeExit = image.harness === "codex" ? codexExitIndex(db, jsonLines(codexRows())) : undefined;
  const input = authoredMessages(store, image, db, options.leaf);
  const selectedTurns = [], messages = [];
  db.exec("CREATE TABLE teaching(seq INTEGER PRIMARY KEY,turn INTEGER NOT NULL,body TEXT NOT NULL); CREATE INDEX teaching_turn ON teaching(turn,seq)");
  const insert = db.prepare("INSERT INTO teaching VALUES(?,?,?)");
  let turn = 0, keep = false, terminal = false, folded = 0;
  const pending = new Map;
  const complete = () => {
    if (keep && (!terminal || pending.size))
      throw new Error("Selected turn is not a closed user/assistant/tool checkpoint");
  };
  for (const row of desktopMessages(input)) {
    if (row.role === "system")
      continue;
    if (row.role === "user") {
      complete();
      turn++;
      terminal = false;
      keep = !ranges.length || ranges.some(({ first, last }) => turn >= first && turn <= last);
      if (keep)
        selectedTurns.push(turn);
    }
    if (!keep)
      continue;
    if (image.harness === "codex" && row.teachingMedia)
      throw new Error("CODEX_TEACHING_MEDIA choose a text-only teaching checkpoint");
    let message = relocate(row, mappings);
    if (message.role === "assistant") {
      const calls = Array.isArray(message.content) ? message.content.filter((block) => block.type === "toolCall") : [];
      if (pending.size)
        throw new Error("Assistant response precedes outstanding tool results");
      for (const call of calls) {
        if (typeof call.id !== "string" || pending.has(call.id))
          throw new Error("Invalid tool call identity in selected turn");
        pending.set(call.id, call);
      }
      terminal = !pending.size;
    } else if (message.role === "toolResult") {
      const id = String(message.toolCallId), call = pending.get(id);
      if (!call)
        throw new Error("Missing historical call for selected tool result");
      pending.delete(id);
      const bytes = resultOutputBytes(message);
      if (bytes > limit) {
        message = foldResult(image.harness, call, message, bytes, workspace, header.agentGoToolDialect, nativeExit?.(id));
        folded++;
      }
      terminal = false;
    } else if (message.role !== "user")
      throw new Error("Unsupported selected message role " + message.role);
    const body = JSON.stringify(message);
    insert.run(messages.length, turn, body);
    messages.push(store.put(Buffer.from(body)));
  }
  complete();
  if (!selectedTurns.length || ranges.some((range) => range.last > turn))
    throw new Error("Turn selection lies outside the teaching session");
  const messagesFor = (turn) => function* () {
    const rows = turn === undefined ? db.prepare("SELECT body FROM teaching ORDER BY seq").iterate() : db.prepare("SELECT body FROM teaching WHERE turn=? ORDER BY seq").iterate(turn);
    for (const row of rows)
      yield JSON.parse(String(row.body));
  }();
  const seed = createHash29("sha256").update(JSON.stringify([source, selectedTurns, options.leaf ?? image.leafId ?? null, limit])).digest("hex");
  const session = uuid3(seed);
  function* nativeRows() {
    if (image.harness === "claude") {
      yield* claudeFromView(messagesFor(), workspace, session, []);
      return;
    }
    if (image.harness === "codex") {
      yield* codexFromView(messagesFor(), workspace, session, []);
      return;
    }
    if (image.harness === "pi") {
      for (const row of convertSessionRows({}, messagesFor(), model, "pi", workspace, session, [])) {
        if (row.type === "message") {
          row.id = uuid3(String(row.id));
          if (row.parentId)
            row.parentId = uuid3(String(row.parentId));
        }
        yield row;
      }
      return;
    }
    let sequence = 0;
    for (const [i, turn] of selectedTurns.entries()) {
      const rows = convertSessionRows(i === 0 ? { effectiveSystem: "" } : {}, messagesFor(turn), model, "dsh", workspace, session + "/" + turn, []);
      for (const row of rows) {
        if (row.type === "session") {
          if (i === 0)
            yield { ...row, id: session };
          continue;
        }
        const data = row.data;
        const message = row.type === "user/message" ? data : data.message;
        if (message && typeof message.id === "string")
          message.id = uuid3(message.id);
        yield { ...row, seq: sequence++, data: "turn" in data ? { ...data, turn: i + 1 } : data };
        if (i === 0 && row.type === "step/start" && data.step === 1)
          yield { type: "request/header", seq: sequence++, time: 0, data: { reason: "initial", header: { config: { provider: model.provider ?? "import", model: model.modelId ?? model.model ?? "import" } } } };
      }
    }
  }
  const native = [];
  let segment = "", bytes = 0;
  for (const row of nativeRows()) {
    const line = JSON.stringify(row) + `
`, size = Buffer.byteLength(line);
    if (segment && bytes + size > 1024 * 1024) {
      native.push(store.put(Buffer.from(segment)));
      segment = "";
      bytes = 0;
    }
    segment += line;
    bytes += size;
  }
  if (segment)
    native.push(store.put(Buffer.from(segment)));
  const resources = skillResources(store, image.workspace, image.resources);
  const workflow = { source, sourceTurns: turn, selectedTurns, foldedToolResults: folded };
  const template = {
    kind: "image",
    version: 1,
    harness: image.harness,
    harnessVersion: image.harnessVersion,
    platform: image.platform,
    cwd: workspace,
    workspaceMode: mode,
    workspace: filterTree(store, image.workspace, included, mappings),
    ...resources ? { resourceRoot, resources: filterTree(store, resources, () => true, mappings) } : {},
    native,
    view: { header: store.put(Buffer.from(JSON.stringify(header))), model: store.put(Buffer.from(JSON.stringify(model))), messages },
    workflow,
    redactions: { count: 0, excluded: [] },
    notes: ["Teaching turns replay in selection order on a fresh native session branch."]
  };
  const id = store.putJson(template);
  store.reachable(id);
  if (options.ref)
    store.publish(options.ref, id, expected);
  return { image: id, ...workflow };
}
function distill(store, selector, options = {}) {
  requireReceiver2(store.image(store.resolve(selector)).harness);
  return withStoreActivity(store.root, () => {
    const temp = mkdtempSync10(join51(tmpdir9(), "agent-go-distill-"));
    try {
      const db = new DatabaseSync(join51(temp, "trajectory.sqlite"));
      try {
        db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048; PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; BEGIN");
        return saveTemplate(store, selector, options, db);
      } finally {
        db.close();
      }
    } finally {
      rmSync13(temp, { recursive: true, force: true });
    }
  });
}

// src/static-hub.ts
import { createHash as createHash31 } from "node:crypto";
import { chmodSync as chmodSync6, closeSync as closeSync28, existsSync as existsSync16, linkSync as linkSync8, lstatSync as lstatSync20, mkdirSync as mkdirSync17, mkdtempSync as mkdtempSync11, openSync as openSync28, readFileSync as readFileSync13, readdirSync as readdirSync10, renameSync as renameSync10, rmSync as rmSync15, statSync as statSync11, writeFileSync as writeFileSync15 } from "node:fs";
import { tmpdir as tmpdir10 } from "node:os";
import { basename as basename14, dirname as dirname23, join as join53, resolve as resolve22 } from "node:path";

// src/registry-wire.ts
import { closeSync as closeSync27, createReadStream as createReadStream3, linkSync as linkSync7, mkdirSync as mkdirSync16, openSync as openSync27, rmSync as rmSync14 } from "node:fs";
import { createHash as createHash30, randomUUID as randomUUID14 } from "node:crypto";
import { dirname as dirname22, join as join52 } from "node:path";
var batchSize = 512;
var maxControlBytes = 128 * 1024;
var defaultObjectBytes = 512 * 1024 ** 2;

class RegistryError extends Error {
  status;
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function objectId(value) {
  if (typeof value !== "string")
    throw new RegistryError(400, "Expected an object ID");
  assertHash(value);
  return value;
}
function contentLength(headers, maximum, download) {
  const httpLength = headers.get("content-length");
  const capsuleLength = download ? headers.get("x-capsule-object-size") : null;
  const legacyLength = download ? headers.get("x-agent-go-object-size") : null;
  if (capsuleLength !== null && legacyLength !== null && capsuleLength !== legacyLength)
    throw new RegistryError(400, "Object length mismatch");
  const declared = capsuleLength ?? legacyLength;
  if (httpLength !== null && declared !== null && httpLength !== declared)
    throw new RegistryError(400, "Object length mismatch");
  const field = declared ?? httpLength;
  if (field === null)
    throw new RegistryError(411, "Object length required");
  if (!/^(0|[1-9][0-9]*)$/.test(field))
    throw new RegistryError(400, "Invalid object length");
  const length = Number(field);
  if (!Number.isSafeInteger(length) || length > maximum)
    throw new RegistryError(413, "Object exceeds size limit");
  return length;
}
async function controlJson(message, count) {
  return readControlBody(message.body, message.headers.get("content-length"), count);
}
async function readControlBody(body, declaredLength, count) {
  if (Number(declaredLength) > maxControlBytes)
    throw new RegistryError(413, "Control document too large");
  const parts = [];
  let size = 0;
  if (body) {
    for await (const part of body) {
      count?.(part.length);
      size += part.length;
      if (size > maxControlBytes)
        throw new RegistryError(413, "Control document too large");
      parts.push(part);
    }
  }
  const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts, size)));
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RegistryError(400, "Expected control document");
  return value;
}
async function receiveObject(stage, id, message, maximum, count) {
  const length = contentLength(message.headers, maximum, message instanceof Response);
  assertHash(id);
  const tempDir = join52(stage.root, "tmp");
  mkdirSync16(tempDir, { recursive: true, mode: 448 });
  async function* pieces() {
    let received = 0;
    if (message.body)
      for await (const piece of message.body) {
        count?.(piece.length);
        received += piece.length;
        if (received > length)
          throw new RegistryError(400, "Object length mismatch");
        yield piece;
      }
    if (received !== length)
      throw new RegistryError(400, "Incomplete object");
  }
  if (length <= 64 * 1024) {
    const bytes = Buffer.allocUnsafe(length);
    let at = 0;
    for await (const piece of pieces()) {
      bytes.set(piece, at);
      at += piece.length;
    }
    if (createHash30("sha256").update(bytes).digest("hex") !== id)
      throw new RegistryError(400, "Corrupt object");
    stage.put(bytes);
    return length;
  }
  return withStoreActivity(stage.root, async () => {
    const target = stage.objectPath(id);
    mkdirSync16(dirname22(target), { recursive: true, mode: 448 });
    const path = join52(tempDir, randomUUID14() + ".tmp");
    const fd = openSync27(path, "wx", 384);
    try {
      for await (const piece of pieces())
        writeAll(fd, piece);
      const digest = createHash30("sha256");
      for (const bytes of fileBuffers(path))
        digest.update(bytes);
      if (digest.digest("hex") !== id)
        throw new RegistryError(400, "Corrupt object");
      try {
        linkSync7(path, target);
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
        stage.verify(id);
      }
      return length;
    } finally {
      closeSync27(fd);
      rmSync14(path, { force: true });
    }
  });
}
function objectBody(path, count) {
  const stream = createReadStream3(path, { highWaterMark: 64 * 1024 });
  const chunks = stream[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done)
        controller.close();
      else {
        count?.(next.value.length);
        controller.enqueue(next.value);
      }
    },
    cancel() {
      stream.destroy();
    }
  });
}

// src/static-hub.ts
var format = "capsule/static-hub/1";
var legacyFormat = "agent-go/static-hub/1";
var acceptedFormats = new Set([format, legacyFormat]);
function entry(value, name) {
  if (!value || !acceptedFormats.has(value.format) || value.name !== name)
    throw new Error("Invalid static Hub ref");
  assertDistributionRef(name);
  assertHash(value.image);
  assertHash(value.sha256);
  if (!Number.isSafeInteger(value.bytes) || value.bytes <= 0)
    throw new Error("Invalid static bundle length");
  return value;
}
async function getResponse(url) {
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error("Static Hub GET failed: HTTP " + res.status);
  }
  return res;
}
async function get(url) {
  return (await getResponse(url)).body;
}
async function pullHub(store, address, ref, expected) {
  const url = new URL(address);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error("Expected a public HTTP(S) Hub URL ending in a ref or .capsule name");
  const tail = url.pathname.split("/").pop();
  if (/\.(?:capsule|agb)$/i.test(tail)) {
    const stem = tail.replace(/\.(?:capsule|agb)$/i, "");
    const target = ref ?? stem;
    assertDistributionRef(target);
    const previous = expected === undefined ? store.readRef(target) : expected;
    const temp = mkdtempSync11(join53(tmpdir10(), "capsule-hub-"));
    try {
      const res = await getResponse(url);
      const declared = res.headers.get("content-length");
      const limit = declared !== null ? Number(declared) : defaultObjectBytes;
      if (!Number.isSafeInteger(limit) || limit <= 0 || limit > defaultObjectBytes)
        throw new Error("Invalid static bundle length");
      const file = join53(temp, tail);
      const fd = openSync28(file, "wx", 384);
      const hash = createHash31("sha256");
      let bytes = 0;
      try {
        for await (const chunk of res.body) {
          bytes += chunk.length;
          if (bytes > limit)
            throw new Error("Static Hub bundle exceeds declared size");
          hash.update(chunk);
          writeAll(fd, chunk);
        }
      } finally {
        closeSync28(fd);
      }
      if (declared !== null && bytes !== limit)
        throw new Error("Static Hub bundle digest or length mismatch");
      const digest = hash.digest("hex");
      const received = await unbundle(store, file, { ref: target, expected: previous });
      return { ...received, ref: target, archiveSha256: digest, downloadBytes: bytes };
    } finally {
      rmSync15(temp, { recursive: true, force: true });
    }
  }
  const name = tail;
  assertDistributionRef(name);
  const target = ref ?? name;
  assertDistributionRef(target);
  const previous = expected === undefined ? store.readRef(target) : expected;
  const root = new URL("./", url);
  const chunks = [];
  let metadataSize = 0;
  for await (const chunk of await get(new URL("refs/" + name + ".json", root))) {
    metadataSize += chunk.length;
    if (metadataSize > 8192)
      throw new Error("Static Hub ref is too large");
    chunks.push(chunk);
  }
  const descriptor = entry(JSON.parse(Buffer.concat(chunks).toString("utf8")), name);
  const ext = descriptor.format === legacyFormat ? ".agb" : ".capsule";
  const temp = mkdtempSync11(join53(tmpdir10(), "capsule-hub-"));
  try {
    const file = join53(temp, "download" + ext);
    const fd = openSync28(file, "wx", 384);
    const hash = createHash31("sha256");
    let bytes = 0;
    try {
      for await (const chunk of await get(new URL("bundles/" + descriptor.sha256 + ext, root))) {
        bytes += chunk.length;
        if (bytes > descriptor.bytes)
          throw new Error("Static Hub bundle exceeds declared size");
        hash.update(chunk);
        writeAll(fd, chunk);
      }
    } finally {
      closeSync28(fd);
    }
    if (bytes !== descriptor.bytes || hash.digest("hex") !== descriptor.sha256)
      throw new Error("Static Hub bundle digest or length mismatch");
    const received = await unbundle(store, file, { ref: target, expected: previous, expectedImage: descriptor.image });
    return { ...received, ref: target, archiveSha256: descriptor.sha256, downloadBytes: bytes };
  } finally {
    rmSync15(temp, { recursive: true, force: true });
  }
}

// src/session-discovery.ts
import { existsSync as existsSync17, realpathSync as realpathSync21, statSync as statSync12 } from "node:fs";
import { homedir as homedir8 } from "node:os";
import { dirname as dirname24, join as join54, resolve as resolve23 } from "node:path";
var fingerprint = Symbol.for("agent-capsule/discovered-session-stamp/v1");
function assertSessionUnchanged(candidate) {
  const before = candidate[fingerprint];
  if (!before)
    throw new Error("Session was not selected by discovery");
  assertStamp(candidate.session, before);
}
function resolveWorkspace(explicit, cwd = process.cwd()) {
  const start = realpathSync21(resolve23(cwd, explicit ?? "."));
  if (!statSync12(start).isDirectory())
    throw new Error("Workspace must be a directory");
  if (explicit !== undefined)
    return { workspace: start, ascended: false };
  let nearest;
  for (let path = start;; path = dirname24(path)) {
    if (existsSync17(join54(path, ".git")))
      return { workspace: path, ascended: path !== start };
    if (!nearest && ["AGENTS.md", "CLAUDE.md", "package.json", "pyproject.toml", "Cargo.toml", "go.mod"].some((marker) => existsSync17(join54(path, marker))))
      nearest = path;
    if (path === dirname24(path))
      break;
  }
  return { workspace: nearest ?? start, ascended: !!nearest && nearest !== start };
}
function* nativeSessionFiles(harness, env, home, includeSkipped = false) {
  const adapter = getHarnessAdapter(harness);
  for (const root of harnessHomes(harness, env, home))
    yield* adapter.files(root, includeSkipped);
}
async function discoverSession(harness, session, workspace, roots, includeSkipped) {
  const before = stamp(session);
  const row = await getHarnessAdapter(harness).discover(session, workspace, roots, includeSkipped);
  if (row && !row.skipped) {
    assertStamp(session, before);
    Object.defineProperty(row, fingerprint, { value: Object.freeze(before) });
  }
  return row;
}
async function discoverSessions(workspace, options = {}) {
  const env = options.env ?? process.env;
  const home = options.home ?? env.HOME ?? homedir8();
  const root = realpathSync21(workspace);
  const related = worktreeRoots(root);
  const result = [];
  const harnesses = options.harness ? [options.harness] : registeredHarnesses2;
  for (const harness of harnesses) {
    for (const path of nativeSessionFiles(harness, env, home, !!options.includeSkipped)) {
      try {
        const candidate = await discoverSession(harness, path, root, related, !!options.includeSkipped);
        if (candidate)
          result.push(candidate);
      } catch (error) {
        const code = error.code;
        if (["EACCES", "EPERM", "EIO", "EMFILE", "ENFILE"].includes(code ?? ""))
          throw error;
        options.onUnattributed?.(harness);
      }
    }
  }
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const sorted = result.sort((a, b) => Number(!!a.skipped) - Number(!!b.skipped) || b.completedAtMs - a.completedAtMs || compare(a.harness, b.harness) || compare(a.id, b.id) || compare(a.session, b.session));
  const seen = new Set;
  return sorted.filter((row) => remember(row, seen));
}
function remember(row, seen) {
  if (!usesMultipleStateDirs(row.harness))
    return true;
  const key = JSON.stringify([row.harness, row.workspace, row.id]);
  if (seen.has(key))
    return false;
  seen.add(key);
  return true;
}
async function recentSessions(exclude, limit = 12, scope, options = {}) {
  const related = scope ? worktreeRoots(scope.workspace) : new Set;
  const files = [];
  for (const harness of registeredHarnesses2) {
    if (harness === scope?.excludeHarness)
      continue;
    try {
      for (const file of nativeSessionFiles(harness, process.env, process.env.HOME ?? homedir8(), !!options.includeSkipped)) {
        const info = statSync12(file, { throwIfNoEntry: false });
        if (info?.isFile())
          files.push({ harness, file, modified: info.mtimeMs });
      }
    } catch (error) {
      if (!["EACCES", "EPERM"].includes(error.code ?? ""))
        throw error;
    }
  }
  files.sort((a, b) => b.modified - a.modified || a.file.localeCompare(b.file));
  const result = [];
  const seen = new Set;
  for (const { harness, file } of files) {
    let session;
    try {
      session = await discoverSession(harness, file, scope?.workspace, related, true);
    } catch (error) {
      if (["EIO", "EMFILE", "ENFILE"].includes(error.code ?? ""))
        throw error;
      continue;
    }
    if (!session || session.skipped && !options.includeSkipped || harness === exclude?.harness && session.id === exclude.id)
      continue;
    if (!remember(session, seen))
      continue;
    result.push(session);
    if (result.length >= limit)
      break;
  }
  return result;
}
function pickDiscovered(rows, selector) {
  const matches = /^[1-9]\d*$/.test(selector) && Number(selector) <= rows.length ? [rows[Number(selector) - 1]] : rows.filter((row) => selector && row.id.startsWith(selector));
  if (matches.length !== 1)
    throw new Error(matches.length ? "Ambiguous session ID prefix" : "No session matches selection");
  if (matches[0].skipped)
    throw new Error("Session skipped: " + matches[0].skipped);
  return matches[0];
}

// src/chat-pull.ts
var userHome = () => process.env.HOME || homedir9();
var zh = () => Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh");
function readablePath(path) {
  const home = userHome();
  return (path.startsWith(home + "/") ? "~" + path.slice(home.length) : path).replace(/[\p{Cc}\p{Cf}]/gu, " ");
}
function recentText(rows) {
  if (!rows.length)
    return zh() ? "暂无已完成的可接力会话。" : "No completed conversations found.";
  const time = new Intl.RelativeTimeFormat(zh() ? "zh" : "en", { numeric: "auto" });
  const lines = rows.map((r, i) => {
    const minutes = Math.max(0, Math.floor((Date.now() - (r.updatedAtMs ?? r.completedAtMs)) / 60000));
    const age = minutes < 60 ? time.format(-minutes, "minute") : minutes < 1440 ? time.format(-Math.floor(minutes / 60), "hour") : time.format(-Math.floor(minutes / 1440), "day");
    return "[" + (i + 1) + "] " + harnessCatalog2[r.harness].displayName + " · " + age + " · " + (r.firstMessage ?? basename15(r.workspace)) + " (" + readablePath(r.workspace) + ")";
  });
  return [zh() ? "最近可接力的会话" : "Recent conversations", ...lines, zh() ? '输入 /cap grab 1 或 /cap grab "项目路径" 接着聊。' : 'Continue with /cap grab 1 or /cap grab "project path".'].join(`
`);
}
function grab(store, input, target, current, options = {}) {
  requireReceiver2(target);
  if (options.destinationWorkspace && !options.selected)
    throw new Error("Choose a conversation before selecting a destination project.");
  return withStoreActivity(store.root, () => grabActive(store, input, target, current, options));
}
async function grabActive(store, input, target, current, options) {
  const path = resolve24(current, input === "~" ? userHome() : input.startsWith("~/") ? join55(userHome(), input.slice(2)) : input);
  const url = /^https?:\/\//i.test(input);
  let workspace = current, image, attach = false;
  if (!options.selected && (url || /\.(capsule|agb)$/i.test(path) && statSync13(path, { throwIfNoEntry: false })?.isFile())) {
    if (options.pick)
      throw new Error("--pick selects a local session, not a shared capsule");
    image = url ? (await pullHub(store, input)).image : (await unbundle(store, path)).image;
    attach = true;
  } else {
    const row = options.selected ?? await (async () => {
      if (!existsSync18(path) || !statSync13(path).isDirectory())
        throw new Error("Choose a project folder or a .capsule file.");
      const root = realpathSync22(path);
      const chosen = options.pick ? pickDiscovered((await discoverSessions(root)).filter((r) => r.harness !== target || r.id !== options.currentId), options.pick) : (await recentSessions(undefined, 1, { workspace: root, excludeHarness: target }))[0];
      if (!chosen)
        throw new Error("No completed conversation from another harness in this project. Use /cap recent to choose a session.");
      return chosen;
    })();
    assertSessionUnchanged(row);
    workspace = options.destinationWorkspace ? realpathSync22(resolve24(current, options.destinationWorkspace)) : row.workspace;
    attach = workspace !== row.workspace;
    image = save(store, {
      harness: row.harness,
      workspace: row.workspace,
      session: row.session,
      workspaceMode: "none",
      localHandoff: true,
      statCache: false,
      workspaceAlias: row.association !== "runtime_workspace_roots" && row.nativeCwd !== row.workspace ? row.nativeCwd : undefined,
      verifySelection: () => assertSessionUnchanged(row)
    }).image;
  }
  let turns = 0, title = "";
  const restored = await desktopRestore(store, image, target, workspace, attach ? restoreDestination(image) : undefined, true, {
    ...attach ? { attach: workspace, onConflict: "fail" } : {},
    availableTargetTools: options.availableTargetTools,
    registerDsh: options.registerDsh,
    dshProfile: options.dshProfile,
    onViewMessage: (msg) => {
      if (msg.role !== "user" || msg.capsuleCompactionContext === true)
        return;
      if (!title)
        title = sessionTitle(msg.content);
      const image = Array.isArray(msg.content) && msg.content.some((part) => part && typeof part === "object" && ("type" in part) && (part.type === "image" || part.type === "input_image"));
      if (humanPreview(msg.content) || image)
        turns++;
    }
  });
  if ("registration" in restored && restored.registration?.status === "failed")
    throw new Error(restored.registration.error ?? "Desktop import failed");
  return { image, restored, turns, title: title || basename15(workspace) };
}
function grabText(result) {
  const { restored, turns } = result, project = basename15(restored.workspace);
  if ("registration" in restored && restored.registration?.status === "queued")
    return zh() ? "已排队，DSH 桌面插件启动后会登记 " + project : "Queued for " + project + ". The DSH Desktop plugin will register it when available.";
  if (restored.harness === "dsh") {
    return zh() ? "✅ 已将「" + result.title + "」导入侧边栏工作区 " + readablePath(restored.workspace) + "（" + turns + " 轮）" : '✅ Imported "' + result.title + '" into sidebar workspace ' + readablePath(restored.workspace) + " (" + turns + " " + (turns === 1 ? "turn" : "turns") + ")";
  }
  return zh() ? project + " 已接入 " + harnessCatalog2[restored.harness].displayName + "，含 " + turns + " 条用户消息。" : project + " is ready in " + harnessCatalog2[restored.harness].displayName + " · " + turns + " user messages.";
}

// src/host-setup.ts
import { homedir as homedir10 } from "node:os";
import { join as join59 } from "node:path";

// src/skill-recipe.ts
import { readFileSync as readFileSync14 } from "node:fs";
function sharedSkill(command) {
  const bound = shellWord(command);
  const template = readFileSync14(new URL("../skills/capsule/SKILL.md", import.meta.url), "utf8");
  const launcherNote = "Use this installed launcher for every invocation, even when the GUI shell has no Capsule on PATH: `" + bound + "`.";
  const skill = template.replace(`
## Save or switch this conversation`, () => `
` + launcherNote + `

## Save or switch this conversation`).replace(/^cap /gm, () => bound + " ").replace("`cap recent --json`", () => "`" + bound + " recent --json`");
  return skill;
}
function antigravitySkill(command) {
  const template = readFileSync14(new URL("../skills/antigravity-cap/SKILL.md", import.meta.url), "utf8");
  return template.replace(/^cap /gm, () => shellWord(command) + " ");
}

// src/harnesses/antigravity/integration.ts
var antigravityIntegration = {
  setupHint: "Open a new chat, or run /skills reload in the CLI.",
  kind: "skill",
  option: "antigravity",
  healthField: "antigravitySkill",
  defaultMode: "detected",
  verifyContents: true,
  files({ userHome, launcher }) {
    return [{ root: userHome, parts: [".gemini", "config", "skills", "cap", "SKILL.md"], text: antigravitySkill(launcher) }];
  }
};

// src/harnesses/claude/integration.ts
var claudeIntegration = {
  setupHint: "Use /cap in Claude Code.",
  kind: "skill",
  option: "skills",
  healthField: "claudeSkill",
  defaultMode: "always",
  files({ state, launcher }) {
    const skill = sharedSkill(launcher);
    const command = skill.replace(/^name: capsule$/m, "name: cap") + `
Request from this chat:

$ARGUMENTS
`;
    return [
      { root: state, parts: ["skills", "capsule", "SKILL.md"], text: skill },
      { root: state, parts: ["commands", "cap.md"], text: command }
    ];
  }
};

// src/harnesses/codex/integration.ts
var codexIntegration = {
  setupHint: "Invoke $cap in Codex.",
  kind: "skill",
  option: "skills",
  healthField: "codexSkill",
  defaultMode: "always",
  files({ state, launcher }) {
    const skill = sharedSkill(launcher);
    const alias = skill.replace(/^name: capsule$/m, "name: cap").replace(/^description:.*$/m, "description: Explicit $cap shortcut for Capsule. This file contains the same commands as the capsule Skill. Load only the named Skill.");
    return [
      { root: state, parts: ["skills", "capsule", "SKILL.md"], text: skill },
      { root: state, parts: ["skills", "cap", "SKILL.md"], text: alias }
    ];
  }
};

// src/harnesses/dsh/integration.ts
import { closeSync as closeSync29, existsSync as existsSync19, fsyncSync as fsyncSync5, lstatSync as lstatSync21, mkdirSync as mkdirSync19, openSync as openSync29, readFileSync as readFileSync15, readlinkSync as readlinkSync5, realpathSync as realpathSync23, renameSync as renameSync11, rmSync as rmSync16, symlinkSync as symlinkSync3, writeFileSync as writeFileSync16 } from "node:fs";
import { randomUUID as randomUUID15 } from "node:crypto";
import { execFileSync as execFileSync4 } from "node:child_process";
import { dirname as dirname25, join as join56, resolve as resolve25 } from "node:path";
import { isSeq, parseDocument } from "yaml";
function livePackageRun(profile) {
  const text = read(join56(profile, ".plugin-manager", "run.json"));
  if (text === undefined)
    return false;
  try {
    const { pid, grouped } = JSON.parse(text);
    if (!Number.isSafeInteger(pid) || pid <= 0 || typeof grouped !== "boolean")
      return true;
    return alive(grouped && process.platform !== "win32" ? -pid : pid);
  } catch {
    return true;
  }
}
function ensureEnabled(text) {
  const doc = parseDocument(text, { customTags: [{ tag: "tag:yaml.org,2002:js", resolve: (value) => value }] });
  if (doc.errors.length || !isSeq(doc.contents))
    throw new Error("Invalid DSH cordis.patch.yml: " + (doc.errors[0]?.message ?? "expected a patch list"));
  const entries = doc.toJS();
  let disabled = false;
  for (const row of entries) {
    if (row?.id === name && !row.insert && (!row.name || row.name === name + "/dsh") && "disabled" in row)
      disabled = !!row.disabled;
  }
  if (!disabled)
    return text;
  doc.add({ id: name, disabled: false });
  return String(doc);
}
function dshManifest(profile, profileName = "desktop") {
  const path = join56(profile, "package.json"), text = read(path);
  const manifest = object5(text === undefined ? { name: "dsh-profile-" + profileName, private: true, dsh: { profile: { bundles: ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app"] } } } : JSON.parse(text), path);
  const dsh = object5(manifest.dsh ?? {}, path), cfg = object5(dsh.profile ?? {}, path);
  const bundles = cfg.bundles ?? [];
  if (!Array.isArray(bundles) || !bundles.every((item) => typeof item === "string"))
    throw new Error("Invalid dsh.profile.bundles in " + path);
  const deps = object5(manifest.dependencies ?? {}, path);
  return { path, text, manifest, dsh, cfg, bundles, deps };
}
function installedPackage(link) {
  try {
    const m = JSON.parse(readFileSync15(join56(link, "package.json"), "utf8"));
    return m.name === name && typeof m.dsh?.bundle?.patch === "string" && existsSync19(join56(link, m.dsh.bundle.patch)) && existsSync19(join56(link, "lib/dsh.js"));
  } catch {
    return false;
  }
}
function replaceDirectoryLink(path, target) {
  const staged = join56(dirname25(path), ".capsule-link-" + randomUUID15());
  try {
    symlinkSync3(target, staged, "dir");
    renameSync11(staged, path);
  } finally {
    rmSync16(staged, { force: true });
  }
}
function registerDesktop(home, development) {
  const profile = join56(home, "profiles", "desktop"), lock = join56(profile, "lock");
  mkdirSync19(profile, { recursive: true, mode: 448 });
  let fd;
  try {
    fd = openSync29(lock, "wx", 384);
  } catch (error) {
    if (error.code !== "EEXIST")
      throw error;
    const active = dshDesktopRunning(home);
    if (development && active && !livePackageRun(profile)) {
      const { bundles, deps } = dshManifest(profile), link = join56(profile, "node_modules", name);
      const patch = read(join56(profile, "cordis.patch.yml")) ?? `[]
`;
      if (deps[name] === "link:" + packageRoot && bundles.includes(name) && existsSync19(link) && realpathSync23(link) === packageRoot && patch === ensureEnabled(patch))
        return { status: "already-installed", restartRequired: true };
    }
    return registration("locked", active ? "DSH Desktop is using this profile. Close it and rerun setup." : "DSH profile lock needs recovery. Open and close DSH Desktop once, then rerun setup.");
  }
  try {
    writeFileSync16(fd, String(process.pid) + `
`);
    fsyncSync5(fd);
    if (livePackageRun(profile))
      return registration("locked", "A DSH package operation still owns the profile.");
    const { path, text, manifest, dsh, cfg, bundles, deps } = dshManifest(profile);
    const modules = join56(profile, "node_modules"), link = join56(modules, name);
    const patchPath = join56(profile, "cordis.patch.yml"), patch = read(patchPath), enabled = ensureEnabled(patch ?? `[]
`);
    const linked = lstatSync21(link, { throwIfNoEntry: false });
    const previousLink = linked?.isSymbolicLink() ? readlinkSync5(link) : undefined;
    const declared = deps[name];
    const managed = previousLink !== undefined && typeof declared === "string" && declared.startsWith("link:") && resolve25(modules, previousLink) === resolve25(profile, declared.slice(5));
    const npmInstall = development && !!linked && installedPackage(link) && (previousLink === undefined || resolve25(modules, previousLink) !== packageRoot);
    const rebind = managed && resolve25(modules, previousLink) !== packageRoot || npmInstall;
    const pin = development && declared !== "link:" + packageRoot;
    if (linked && !installedPackage(link) && !(rebind && !existsSync19(link)))
      throw new Error("DSH profile contains an unrelated or incomplete package at " + link + ". Repair or remove it in the DSH plugin manager, then retry.");
    const selected = bundles.includes(name);
    if (linked && !rebind && !pin && selected && declared && patch === enabled)
      return registration("already-installed");
    manifest.dependencies = { ...deps, [name]: linked && !rebind && !pin && declared ? declared : "link:" + packageRoot };
    manifest.dsh = { ...dsh, profile: { ...cfg, bundles: selected ? bundles : [...bundles, name] } };
    mkdirSync19(modules, { recursive: true });
    if (!lstatSync21(modules).isDirectory())
      throw new Error("Expected a real DSH node_modules directory: " + modules);
    let newLink = false, rebound = false, patchWritten = false, backup;
    try {
      if (!linked) {
        symlinkSync3(packageRoot, link, "dir");
        newLink = true;
      }
      if (rebind) {
        if (linked?.isDirectory()) {
          backup = join56(profile, ".capsule-previous-" + randomUUID15());
          renameSync11(link, backup);
        }
        replaceDirectoryLink(link, packageRoot);
        rebound = true;
      }
      if (patch !== enabled) {
        writeAtomic(patchPath, enabled);
        patchWritten = true;
      }
      writeAtomic(path, json(manifest));
    } catch (error) {
      if (patchWritten) {
        if (patch === undefined)
          rmSync16(patchPath);
        else
          writeAtomic(patchPath, patch);
      }
      if (backup) {
        if (rebound)
          rmSync16(link);
        renameSync11(backup, link);
      } else if (rebound)
        replaceDirectoryLink(link, previousLink);
      if (newLink)
        rmSync16(link);
      throw error;
    }
    return registration("installed", backup ? "Previous package directory: " + backup : undefined);
  } finally {
    closeSync29(fd);
    rmSync16(lock);
  }
}
function healthyProfile(home, profileName) {
  const profile = join56(home, "profiles", dshProfile(profileName));
  const manifest = dshManifest(profile, profileName);
  const patch = read(join56(profile, "cordis.patch.yml")) ?? `[]
`;
  return manifest.bundles.includes(name) && installedPackage(join56(profile, "node_modules", name)) && patch === ensureEnabled(patch);
}
function registerWeb(home) {
  const profile = join56(home, "profiles", "web"), link = join56(profile, "node_modules", name);
  const previous = dshManifest(profile, "web");
  if (healthyProfile(home, "web") && previous.deps[name] === "link:" + packageRoot && realpathSync23(link) === packageRoot)
    return registration("already-installed");
  const binary = executable("dsh");
  if (!binary)
    return registration("skipped", "Install the official DSH CLI before configuring its web profile.");
  if (!executable("pnpm"))
    return registration("skipped", "DSH web setup requires pnpm. Run npm install -g pnpm, then rerun cap setup --dsh-profile web.");
  try {
    execFileSync4(binary, ["plugin", "--profile", "web", "add", "link:" + packageRoot], {
      env: { ...process.env, DSH_HOME: resolve25(home) },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 120000,
      maxBuffer: 2 * 1024 ** 2
    });
  } catch {
    throw new Error("Official DSH web profile installation failed. Run dsh plugin --profile web add agent-capsule to inspect its local diagnostics.");
  }
  if (!healthyProfile(home, "web"))
    return registration("skipped", "Capsule is not enabled in the DSH web profile. Enable it in Plugins, then rerun setup.");
  return registration("installed");
}
var dshIntegration = {
  setupHint: "Restart the selected DSH profile to load /cap.",
  kind: "plugin",
  option: "dshDesktop",
  healthField: "dshDesktopPlugin",
  defaultMode: "detected",
  install(home, development, profile = "desktop") {
    const result = dshProfile(profile) === "web" ? registerWeb(home) : registerDesktop(home, development);
    if (result.status === "installed" || result.status === "already-installed")
      saveDshProfile(home, profile);
    return result;
  },
  healthy(state, profile = "desktop") {
    return healthyProfile(state, profile);
  }
};

// src/harnesses/pi/integration.ts
import { mkdirSync as mkdirSync20, readFileSync as readFileSync16, rmdirSync as rmdirSync3, rmSync as rmSync17, statSync as statSync14 } from "node:fs";
import { spawnSync as spawnSync3 } from "node:child_process";
import { isAbsolute as isAbsolute10, join as join57, resolve as resolve26 } from "node:path";
function piPackages(settings) {
  const items = settings.packages ?? [];
  if (!Array.isArray(items))
    throw new Error("Pi settings packages must be an array");
  return items;
}
function piSource(item) {
  return typeof item === "string" ? item : item?.source;
}
function isPiExtension(directory) {
  try {
    const pkg = JSON.parse(readFileSync16(join57(directory, "package.json"), "utf8"));
    return pkg.name === name && Array.isArray(pkg.pi?.extensions) && pkg.pi.extensions.some((entry) => typeof entry === "string" && statSync14(join57(directory, entry), { throwIfNoEntry: false })?.isFile());
  } catch {
    return false;
  }
}
function isCapsuleNpm(source) {
  return typeof source === "string" && (source === "npm:" + name || source.startsWith("npm:" + name + "@"));
}
function hasPiPackage(items, state) {
  return items.some((item) => {
    const source = piSource(item);
    if (typeof source !== "string")
      return false;
    if (isCapsuleNpm(source)) {
      if (isPiExtension(join57(state, "npm", "node_modules", name)))
        return true;
      const npm = executable("npm");
      if (!npm)
        return false;
      const global = spawnSync3(npm, ["root", "-g"], { encoding: "utf8", timeout: 2000, maxBuffer: 8192 });
      const dir = global.stdout?.trim();
      return global.status === 0 && !!dir && isAbsolute10(dir) && isPiExtension(join57(dir, name));
    }
    return isPiExtension(isAbsolute10(source) ? source : resolve26(state, source));
  });
}
function registerPi(state, development) {
  mkdirSync20(state, { recursive: true, mode: 448 });
  const path = join57(state, "settings.json"), lock = path + ".lock";
  try {
    mkdirSync20(lock);
  } catch (e) {
    if (e.code === "EEXIST")
      return registration("locked", "Pi settings are being updated. Retry setup.");
    throw e;
  }
  try {
    const settings = object5(JSON.parse(read(path) ?? "{}"), path), items = piPackages(settings);
    const receipt = join57(state, ".capsule-extension.json"), previous = read(receipt);
    const record = previous === undefined ? {} : object5(JSON.parse(previous), receipt);
    const ownedSources = [record.source, record.previousSource].filter((source) => typeof source === "string");
    const matches = items.map((item, index) => {
      const source = piSource(item);
      const local = development && typeof source === "string" && !source.startsWith("npm:") && isPiExtension(resolve26(state, source));
      if (typeof source !== "string")
        return -1;
      return ownedSources.includes(source) || development && (isCapsuleNpm(source) || local) ? index : -1;
    }).filter((i) => i !== -1);
    if (development && matches.length > 1)
      throw new Error("Multiple Capsule entries in Pi settings. Keep one set of package filters and retry.");
    const oldIndex = matches[0] ?? -1;
    const oldSource = oldIndex >= 0 ? piSource(items[oldIndex]) : undefined;
    if (oldIndex === -1 && hasPiPackage(items, state) || oldIndex >= 0 && oldSource === packageRoot)
      return registration("already-installed");
    if (oldIndex === -1 && items.some((item) => isCapsuleNpm(piSource(item))))
      return registration("skipped", "An existing Pi npm registration has no verified local extension. Check its requested version with pi list.");
    const next = [...items];
    if (oldIndex === -1)
      next.push(packageRoot);
    else if (typeof next[oldIndex] === "string")
      next[oldIndex] = packageRoot;
    else
      next[oldIndex] = { ...object5(next[oldIndex], path), source: packageRoot };
    writeAtomic(receipt, json({ source: packageRoot, previousSource: oldSource }));
    try {
      writeAtomic(path, json({ ...settings, packages: next }));
    } catch (error) {
      if (previous === undefined)
        rmSync17(receipt);
      else
        writeAtomic(receipt, previous);
      throw error;
    }
    return registration("installed");
  } finally {
    rmdirSync3(lock);
  }
}
var piIntegration = {
  setupHint: "Run /reload in Pi to load /cap.",
  kind: "plugin",
  option: "pi",
  healthField: "piExtension",
  defaultMode: "detected",
  install: registerPi,
  healthy(state) {
    return hasPiPackage(piPackages(object5(JSON.parse(read(join57(state, "settings.json")) ?? "{}"), "Pi settings")), state);
  }
};

// src/harnesses/install-registry.ts
var hostIntegrations = {
  pi: piIntegration,
  dsh: dshIntegration,
  codex: codexIntegration,
  claude: claudeIntegration,
  antigravity: antigravityIntegration
};

// src/skill-setup.ts
import { createHash as createHash32, randomUUID as randomUUID16 } from "node:crypto";
import { accessSync as accessSync2, constants as constants12, linkSync as linkSync9, lstatSync as lstatSync22, mkdirSync as mkdirSync21, readFileSync as readFileSync17, renameSync as renameSync12, rmSync as rmSync18, writeFileSync as writeFileSync17 } from "node:fs";
import { dirname as dirname26, join as join58 } from "node:path";
import { fileURLToPath as fileURLToPath7 } from "node:url";
var digest = (text) => createHash32("sha256").update(text).digest("hex");
function previous(path) {
  const stat = lstatSync22(path, { throwIfNoEntry: false });
  if (!stat)
    return;
  if (!stat.isFile() || stat.size > 1024 * 1024)
    throw new Error("Existing setup file needs attention: " + path);
  return { text: readFileSync17(path, "utf8"), mode: stat.mode & 511 };
}
function target(root, folders, name) {
  mkdirSync21(root, { recursive: true, mode: 448 });
  let path = root;
  for (const folder of folders) {
    path = join58(path, folder);
    mkdirSync21(path, { recursive: true, mode: 448 });
    if (!lstatSync22(path).isDirectory())
      throw new Error("Setup directory is a symlink or file: " + path);
  }
  return join58(path, name);
}
function publish(entry, replace) {
  const temp = join58(dirname26(entry.path), ".capsule-install-" + randomUUID16());
  try {
    writeFileSync17(temp, entry.text, { flag: "wx", mode: entry.mode });
    if (replace)
      renameSync12(temp, entry.path);
    else
      linkSync9(temp, entry.path);
  } finally {
    rmSync18(temp, { force: true });
  }
}
function setupCapsuleSkills(files) {
  const root = capsuleHome();
  const command = target(root, ["bin"], "cap");
  const cli = fileURLToPath7(new URL("../lib/cli.js", import.meta.url));
  accessSync2(cli, constants12.X_OK);
  const nodeMode = process.versions.electron ? `export ELECTRON_RUN_AS_NODE=1
` : "";
  const launcher = `#!/bin/sh
` + nodeMode + "exec " + shellWord(process.execPath) + " " + shellWord(cli) + ` "$@"
`;
  const entries = [
    { path: command, text: launcher, mode: 448 }
  ];
  for (const { root, parts, text } of files) {
    const name = parts.at(-1);
    if (!name)
      throw new Error("Missing skill file name");
    entries.push({ path: target(root, parts.slice(0, -1), name), text, mode: 384 });
  }
  const index = join58(root, "skill-install.sqlite");
  const stat = lstatSync22(index, { throwIfNoEntry: false });
  if (stat && !stat.isFile())
    throw new Error("Unexpected Capsule setup index: " + index);
  const db = new DatabaseSync(index);
  const installed = [], existing = [];
  const changed = [];
  try {
    db.exec("PRAGMA busy_timeout=10000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, hash TEXT NOT NULL)");
    const owned = db.prepare("SELECT hash FROM files WHERE path=?");
    const claim = db.prepare("INSERT OR REPLACE INTO files(path,hash) VALUES (?,?)");
    const plan = entries.map((entry) => {
      const old = previous(entry.path);
      if (old && old.text !== entry.text && owned.get(entry.path)?.hash !== digest(old.text))
        throw new Error("Capsule setup found an independently edited file: " + entry.path);
      return { entry, old };
    });
    for (const item of plan) {
      const { entry, old } = item;
      if (old?.text === entry.text && (entry.path !== command || (old.mode & 64) !== 0)) {
        existing.push(entry.path);
      } else {
        if (previous(entry.path)?.text !== old?.text)
          throw new Error("Setup destination changed: " + entry.path);
        publish(entry, !!old);
        changed.push(item);
        installed.push(entry.path);
      }
      claim.run(entry.path, digest(entry.text));
    }
    db.exec("COMMIT");
    return { command, installed, existing };
  } catch (error) {
    for (const { entry, old } of changed.reverse()) {
      if (previous(entry.path)?.text !== entry.text)
        continue;
      if (old)
        publish({ path: entry.path, ...old }, true);
      else
        rmSync18(entry.path);
    }
    throw error;
  } finally {
    db.close();
  }
}

// src/host-setup.ts
var launcher = () => join59(capsuleHome(), "bin", "cap");
var skillFilePath = (file) => join59(file.root, ...file.parts);
function setupCapsule(options = {}) {
  const command = launcher();
  const userHome = process.env.HOME || homedir10();
  const defaults = !options.dshProfile && registeredHarnesses2.every((id) => !options[hostIntegrations[id].option]);
  const dshLocation = hostLocation("dsh");
  const wantsDsh = options.dshDesktop || options.dshProfile || defaults && dshLocation.detected;
  const dshProfile = wantsDsh ? options.dshProfile ?? (options.dshDesktop ? "desktop" : configuredDshProfile(dshLocation.state) ?? (dshLiveProfiles(dshLocation.state).length ? selectDshProfile(dshLocation.state) : dshLocation.app ? "desktop" : dshLocation.binary ? "web" : "desktop")) : undefined;
  const configurations = registeredHarnesses2.map((id) => {
    const integration = hostIntegrations[id];
    const { detected, state } = hostLocation(id);
    const selected = id === "dsh" && !!options.dshProfile || options[integration.option] || defaults && (integration.defaultMode === "always" || detected);
    const files = selected && integration.kind === "skill" ? integration.files({ userHome, state, launcher: command }) : [];
    return { id, integration, state, selected, files };
  });
  const files = configurations.flatMap((c) => c.files);
  const skills = files.length ? setupCapsuleSkills(files) : { command, installed: [], existing: [] };
  const hosts = {};
  for (const { id, integration, state, selected, files } of configurations) {
    if (!selected) {
      hosts[id] = registration("skipped");
      continue;
    }
    hosts[id] = id === "dsh" ? hostIntegrations.dsh.install(state, !!options.developmentCheckout, dshProfile) : integration.kind === "plugin" ? integration.install(state, !!options.developmentCheckout) : registration(files.some((file) => skills.installed.includes(skillFilePath(file))) ? "installed" : "already-installed");
  }
  return { ...skills, hosts, antigravity: hosts.antigravity, dshDesktop: hosts.dsh, pi: hosts.pi, dshProfile };
}
function setupText(result) {
  const lines = [];
  for (const id of registeredHarnesses2) {
    const item = result.hosts[id];
    if (item.status === "skipped" && !item.reason)
      continue;
    const config = hostIntegrations[id];
    const hint = item.reason ?? (id === "dsh" && result.dshProfile === "web" && item.restartRequired ? "Start dsh --profile web to load /cap." : config.kind === "skill" || item.restartRequired ? config.setupHint : "");
    lines.push([harnessCatalog2[id].displayName + " — " + item.status + ".", hint].filter(Boolean).join(" "));
  }
  return lines.join(`
`).trim();
}

// src/session-discovery.ts
import { existsSync as existsSync20, realpathSync as realpathSync24, statSync as statSync15 } from "node:fs";
import { homedir as homedir11 } from "node:os";
import { dirname as dirname27, join as join60, resolve as resolve27 } from "node:path";
var fingerprint2 = Symbol.for("agent-capsule/discovered-session-stamp/v1");
function assertSessionUnchanged2(candidate) {
  const before = candidate[fingerprint2];
  if (!before)
    throw new Error("Session was not selected by discovery");
  assertStamp(candidate.session, before);
}
function resolveWorkspace2(explicit, cwd = process.cwd()) {
  const start = realpathSync24(resolve27(cwd, explicit ?? "."));
  if (!statSync15(start).isDirectory())
    throw new Error("Workspace must be a directory");
  if (explicit !== undefined)
    return { workspace: start, ascended: false };
  let nearest;
  for (let path = start;; path = dirname27(path)) {
    if (existsSync20(join60(path, ".git")))
      return { workspace: path, ascended: path !== start };
    if (!nearest && ["AGENTS.md", "CLAUDE.md", "package.json", "pyproject.toml", "Cargo.toml", "go.mod"].some((marker) => existsSync20(join60(path, marker))))
      nearest = path;
    if (path === dirname27(path))
      break;
  }
  return { workspace: nearest ?? start, ascended: !!nearest && nearest !== start };
}
function* nativeSessionFiles2(harness, env, home, includeSkipped = false) {
  const adapter = getHarnessAdapter(harness);
  for (const root of harnessHomes(harness, env, home))
    yield* adapter.files(root, includeSkipped);
}
async function discoverSession2(harness, session, workspace, roots, includeSkipped) {
  const before = stamp(session);
  const row = await getHarnessAdapter(harness).discover(session, workspace, roots, includeSkipped);
  if (row && !row.skipped) {
    assertStamp(session, before);
    Object.defineProperty(row, fingerprint2, { value: Object.freeze(before) });
  }
  return row;
}
async function discoverSessions2(workspace, options = {}) {
  const env = options.env ?? process.env;
  const home = options.home ?? env.HOME ?? homedir11();
  const root = realpathSync24(workspace);
  const related = worktreeRoots(root);
  const result = [];
  const harnesses = options.harness ? [options.harness] : registeredHarnesses2;
  for (const harness of harnesses) {
    for (const path of nativeSessionFiles2(harness, env, home, !!options.includeSkipped)) {
      try {
        const candidate = await discoverSession2(harness, path, root, related, !!options.includeSkipped);
        if (candidate)
          result.push(candidate);
      } catch (error) {
        const code = error.code;
        if (["EACCES", "EPERM", "EIO", "EMFILE", "ENFILE"].includes(code ?? ""))
          throw error;
        options.onUnattributed?.(harness);
      }
    }
  }
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const sorted = result.sort((a, b) => Number(!!a.skipped) - Number(!!b.skipped) || b.completedAtMs - a.completedAtMs || compare(a.harness, b.harness) || compare(a.id, b.id) || compare(a.session, b.session));
  const seen = new Set;
  return sorted.filter((row) => remember2(row, seen));
}
function remember2(row, seen) {
  if (!usesMultipleStateDirs(row.harness))
    return true;
  const key = JSON.stringify([row.harness, row.workspace, row.id]);
  if (seen.has(key))
    return false;
  seen.add(key);
  return true;
}
async function recentSessions2(exclude, limit = 12, scope, options = {}) {
  const related = scope ? worktreeRoots(scope.workspace) : new Set;
  const files = [];
  for (const harness of registeredHarnesses2) {
    if (harness === scope?.excludeHarness)
      continue;
    try {
      for (const file of nativeSessionFiles2(harness, process.env, process.env.HOME ?? homedir11(), !!options.includeSkipped)) {
        const info = statSync15(file, { throwIfNoEntry: false });
        if (info?.isFile())
          files.push({ harness, file, modified: info.mtimeMs });
      }
    } catch (error) {
      if (!["EACCES", "EPERM"].includes(error.code ?? ""))
        throw error;
    }
  }
  files.sort((a, b) => b.modified - a.modified || a.file.localeCompare(b.file));
  const result = [];
  const seen = new Set;
  for (const { harness, file } of files) {
    let session;
    try {
      session = await discoverSession2(harness, file, scope?.workspace, related, true);
    } catch (error) {
      if (["EIO", "EMFILE", "ENFILE"].includes(error.code ?? ""))
        throw error;
      continue;
    }
    if (!session || session.skipped && !options.includeSkipped || harness === exclude?.harness && session.id === exclude.id)
      continue;
    if (!remember2(session, seen))
      continue;
    result.push(session);
    if (result.length >= limit)
      break;
  }
  return result;
}
function selectDiscovered(sessions, strictSingle = false) {
  sessions = sessions.filter((row) => !row.skipped);
  if (!sessions.length)
    throw new Error("No completed session for this workspace. Finish a turn or use --session and --harness.");
  if (strictSingle && sessions.length !== 1)
    throw new Error("Multiple completed sessions. Use --pick or specify --harness and --session.");
  return sessions[0];
}
function pickDiscovered2(rows, selector) {
  const matches = /^[1-9]\d*$/.test(selector) && Number(selector) <= rows.length ? [rows[Number(selector) - 1]] : rows.filter((row) => selector && row.id.startsWith(selector));
  if (matches.length !== 1)
    throw new Error(matches.length ? "Ambiguous session ID prefix" : "No session matches selection");
  if (matches[0].skipped)
    throw new Error("Session skipped: " + matches[0].skipped);
  return matches[0];
}
function sessionList(rows) {
  if (!rows.length)
    return "No associated sessions found for this project.";
  const age = (ms) => {
    const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    return minutes < 1 ? "now" : minutes < 60 ? minutes + "m ago" : minutes < 1440 ? Math.floor(minutes / 60) + "h ago" : Math.floor(minutes / 1440) + "d ago";
  };
  return rows.map((row, i) => [
    "[" + (i + 1) + "] " + row.harness + " " + (row.version ?? "unknown version") + "  " + age(row.updatedAtMs ?? row.completedAtMs) + "  " + row.id,
    "   " + (row.skipped ? "skipped (" + row.skipped + ")" : "ready") + "  " + "[" + row.association + ": " + row.workspace + "]",
    "   " + (row.title ?? row.firstMessage ?? "—") + (row.lastMessage && row.lastMessage !== row.firstMessage ? " → " + row.lastMessage : "")
  ].map((line) => line.replace(/[\p{Cc}\p{Cf}]/gu, " ")).join(`
`)).join(`
`);
}

// src/caller-selection.ts
import { homedir as homedir12 } from "node:os";
var uuid4 = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
var noMatch = "Cannot uniquely locate the caller in its native session pool. Run this request in the source chat, or pass its session UUID with --caller-id. 无法唯一确认当前会话，请在源会话中执行，或指定该会话的 UUID。";
function projectCaller(host, adapter, file, id, roots, workspace, args) {
  for (const row of rowsFromFile(file)) {
    const header = adapter.header(row, file);
    if (!header)
      continue;
    if (header.id !== id)
      throw new Error("Caller session identity changed");
    const nativeCwd = header.cwd;
    const native = canonicalDirectory(nativeCwd);
    if (native && roots.has(native)) {
      return {
        harness: host,
        session: file,
        workspace: native,
        workspaceAlias: nativeCwd !== native ? nativeCwd : undefined,
        caller: { id, nativeCwd, workspace: native, args }
      };
    }
    if (Array.isArray(header.roots) && header.roots.some((root) => canonicalDirectory(root) === workspace)) {
      return { harness: host, session: file, workspace, caller: { id, nativeCwd, workspace, args } };
    }
    return;
  }
}
function selectCaller(harness, suppliedId, workspace, args) {
  const available = registeredHarnesses2.filter((id) => getHarnessAdapter(id).caller);
  if (harness && !available.includes(harness))
    throw new Error("Self-capture needs --harness " + available.join(" or "));
  const hosts = harness ? [harness] : available;
  const nativeIds = Object.fromEntries(hosts.map((id) => [id, getHarnessAdapter(id).caller.nativeId(process.env)]));
  const explicit = suppliedId?.trim();
  const identified = hosts.filter((host) => nativeIds[host]);
  if (!harness && identified.length > 1 && !explicit)
    throw new Error("Multiple hosts supplied a session ID. Choose --harness " + identified.join(" or ") + ".");
  const search = identified.length ? identified : hosts;
  const id = explicit || nativeIds[search[0]];
  const validId = (host, value) => getHarnessAdapter(host).caller.validId?.(value) ?? uuid4.test(value);
  if (id && (!search.some((host) => validId(host, id)) || identified.length && !identified.some((host) => nativeIds[host] === id)))
    throw new Error("Self-capture needs the current host session UUID");
  const roots = worktreeRoots(workspace);
  let selected;
  let matchingFiles = 0;
  for (const host of search) {
    if (id && nativeIds[host] && nativeIds[host] !== id)
      continue;
    const adapter = getHarnessAdapter(host).caller;
    for (const file of nativeSessionFiles(host, process.env, homedir12())) {
      const fileId = adapter.fileId(file);
      if (!fileId || !validId(host, fileId) || id && fileId !== id)
        continue;
      if (id) {
        matchingFiles++;
        if (matchingFiles > 1)
          throw new Error(noMatch);
      }
      const candidate = projectCaller(host, adapter, file, fileId, roots, workspace, args);
      if (!candidate)
        continue;
      if (!id) {
        const tail = adapter.inspect(file, candidate.caller);
        if (tail.ambiguous)
          throw new Error(noMatch);
        if (!tail.open || !tail.pendingCallId)
          continue;
        candidate.caller.expectedCallId = tail.pendingCallId;
      }
      if (selected)
        throw new Error(noMatch);
      selected = candidate;
    }
  }
  if (selected)
    return selected;
  if (matchingFiles)
    throw new Error("Caller session does not belong to the current workspace");
  throw new Error(noMatch);
}

// src/harnesses/antigravity/attach.ts
import { closeSync as closeSync30, lstatSync as lstatSync23, mkdirSync as mkdirSync22, mkdtempSync as mkdtempSync12, openSync as openSync30, renameSync as renameSync13, realpathSync as realpathSync25, rmSync as rmSync19, writeFileSync as writeFileSync18 } from "node:fs";
import { basename as basename16, dirname as dirname28, join as join61, resolve as resolve28 } from "node:path";
import { homedir as homedir13 } from "node:os";
function entries2(store, root, path) {
  let node = store.json(root);
  for (const name of path.split("/").filter(Boolean)) {
    const child = node.entries.find((item) => item.name === name);
    if (child?.kind !== "tree")
      return [];
    node = store.json(child.id);
  }
  return node.entries;
}
function recentContext(store, image, mappings) {
  const db = new DatabaseSync("");
  try {
    db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048");
    const messages = [];
    let count = 0;
    for (const row of desktopMessages(authoredMessages(store, image, db))) {
      if (row.role !== "user" && row.role !== "assistant")
        continue;
      const parts = typeof row.content === "string" ? [{ type: "text", text: row.content }] : row.content;
      if (!Array.isArray(parts))
        continue;
      let text = "";
      for (const part of parts) {
        if (!part || typeof part !== "object" || Array.isArray(part) || part.type !== "text" || typeof part.text !== "string")
          continue;
        text += (text ? `
` : "") + part.text.slice(0, 1201);
        if (text.length > 1200)
          break;
      }
      text = relocateText(text.trim(), mappings);
      if (!text)
        continue;
      if (text.length > 1200)
        text = text.slice(0, 1200).replace(/[\uD800-\uDBFF]$/, "") + "…";
      messages.push("**" + (row.role === "user" ? "User" : "Assistant") + `**

` + text.split(`
`).map((line) => "> " + line).join(`
`));
      count++;
      if (messages.length > 6)
        messages.shift();
    }
    return { count, excerpt: messages.join(`

`) };
  } finally {
    db.close();
  }
}
function stageResources(store, image, stage, mappings, key) {
  const root = join61(stage, "workspace", ".agents"), rules = join61(root, "rules");
  mkdirSync22(rules, { recursive: true, mode: 448 });
  const skills = new Map, directives = new Map, modular = new Map;
  for (const source of [image.resources, image.workspace]) {
    if (!source)
      continue;
    const prefixes = source === image.resources ? skillRoots : skillRoots.slice(1);
    for (const prefix of prefixes)
      for (const entry of entries2(store, source, prefix)) {
        if (entry.kind === "tree" && entries2(store, entry.id, "").some((file) => file.name === "SKILL.md" && file.kind === "file"))
          skills.set(entry.name, entry);
      }
    for (const entry of entries2(store, source, ""))
      if (entry.kind === "file" && ["AGENTS.md", "CLAUDE.md", "GEMINI.md"].includes(entry.name))
        directives.set(entry.name, entry);
    for (const entry of entries2(store, source, ".agents/rules"))
      if (entry.kind === "file" && entry.name.endsWith(".md"))
        modular.set(entry.name, entry);
  }
  const modes = [];
  for (const [name, entry] of skills) {
    const dir = join61(root, "skills");
    mkdirSync22(dir, { recursive: true, mode: 448 });
    restoreTree(store, entry.id, join61(dir, name), mappings, modes);
  }
  for (const [name, entry] of modular)
    restoreFile(store, store.json(entry.id), join61(rules, name), mappings);
  for (const [name, entry] of directives) {
    const scratch = join61(stage, name);
    restoreFile(store, store.json(entry.id), scratch, mappings);
    const fd = openSync30(join61(rules, "capsule-" + key + "-" + name.toLowerCase()), "wx", 384);
    try {
      writeAll(fd, `---
trigger: always_on
---

`);
      for (const chunk of readFileChunks(scratch))
        writeAll(fd, chunk);
    } finally {
      closeSync30(fd);
    }
    rmSync19(scratch);
  }
  return modes;
}
function attachAntigravityWorkspace(store, selector, project, destination, policy = "fail") {
  if (policy !== "fail" && policy !== "backup")
    throw new Error("Choose fail or backup for workspace resources");
  return withStoreActivity(store.root, () => {
    const directory = resolve28(destination), workspace = attachRoot(project, directory, store.root);
    const home = process.env.HOME || homedir13();
    const protectedRoots = [join61(home, ".gemini"), ...registeredHarnesses2.flatMap((host) => harnessHomes(host, process.env, home))];
    const physical = (path) => lstatSync23(path, { throwIfNoEntry: false }) ? realpathSync25(path) : join61(physical(dirname28(path)), basename16(path));
    if (protectedRoots.some((raw) => {
      const root = physical(resolve28(raw));
      return [workspace, physical(directory)].some((path) => inside(root, path) || inside(path, root));
    }))
      throw new Error("Choose an Antigravity project and receipt directory outside harness state directories");
    const id = store.resolve(selector);
    store.reachable(id);
    const image = store.image(id), key = id.slice(0, 12);
    const mappings = [[image.cwd, workspace]];
    if (image.resourceRoot && image.resourceRoot !== image.cwd)
      mappings.push([image.resourceRoot, workspace]);
    const context = recentContext(store, image, mappings);
    if (lstatSync23(directory, { throwIfNoEntry: false }))
      throw new Error("Destination already exists");
    const stage = mkdtempSync12(join61(dirname28(directory), ".capsule-handoff-"));
    let applied;
    let reserved = false, published = false;
    try {
      const modes = stageResources(store, image, stage, mappings, key);
      const ruleName = "capsule-" + key + "-context";
      writeFileSync18(join61(stage, "workspace", ".agents", "rules", ruleName + ".md"), `---
trigger: always_on
---

# Conversation excerpt

The following quotations are historical context from the source chat.

` + (context.excerpt || "No authored text was available.") + `
`, { flag: "wx", mode: 384 });
      applied = overlay(stage, workspace, directory, policy, [], new Map(modes));
      const result = {
        image: id,
        harness: "antigravity",
        mode: "workspace-attach",
        workspace,
        directory,
        contextRule: ruleName,
        excerptMessages: Math.min(context.count, 6),
        authoredMessages: context.count,
        attachReceipt: applied.receipt,
        resume: "Open this project in Antigravity and start a new chat. The workspace rules include the conversation excerpt."
      };
      writeFileSync18(join61(stage, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { flag: "wx", mode: 384 });
      rmSync19(join61(stage, "workspace"), { recursive: true, force: true });
      mkdirSync22(directory, { mode: 448 });
      reserved = true;
      renameSync13(stage, directory);
      published = true;
      applied.release();
      return result;
    } catch (error) {
      if (applied)
        try {
          applied.rollback(published);
        } finally {
          applied.release();
        }
      if (reserved)
        rmSync19(directory, { recursive: true, force: true });
      if (!published)
        rmSync19(stage, { recursive: true, force: true });
      throw error;
    }
  });
}

// src/desktop-restore.ts
import { constants as constants13, copyFileSync as copyFileSync5, cpSync as cpSync3, linkSync as linkSync10, lstatSync as lstatSync24, mkdirSync as mkdirSync23, mkdtempSync as mkdtempSync13, realpathSync as realpathSync26, renameSync as renameSync14, rmSync as rmSync20, writeFileSync as writeFileSync19 } from "node:fs";
import { basename as basename17, dirname as dirname29, join as join62, resolve as resolve29 } from "node:path";
function publishTranscript2(source, destination, home) {
  mkdirSync23(home, { recursive: true, mode: 448 });
  const tmp = mkdtempSync13(join62(home, ".capsule-import-"));
  try {
    const staged = join62(tmp, "log");
    copyFileSync5(source, staged, constants13.COPYFILE_EXCL);
    mkdirSync23(dirname29(destination), { recursive: true, mode: 448 });
    linkSync10(staged, destination);
  } finally {
    rmSync20(tmp, { recursive: true, force: true });
  }
}
async function desktopRestore2(store, selector, harness, project, into, here, options = {}) {
  const image = store.image(store.resolve(selector)), host = harness ?? image.harness;
  const receiver = getReceiver(host);
  const directory = options.attach && into ? resolve29(into) : restoreDestination(selector), home = harnessHome(host);
  const profile = host === "dsh" && !options.registerDsh ? selectDshProfile(home, options.dshProfile) : options.dshProfile;
  const sessionId = receiver.newId(), timestamp = new Date().toISOString();
  const attached = options.attach;
  const newProject = !!into && !attached;
  if (newProject && lstatSync24(resolve29(into), { throwIfNoEntry: false }))
    throw new Error("Destination already exists");
  if (!newProject && !attached && !here && !worktreeRoots(project).has(canonicalDirectory(image.cwd) ?? ""))
    throw new Error("The capsule belongs to another project. Use --here to bind this directory, or --into an unused directory.");
  const cwd = newProject ? resolve29(realpathSync26(dirname29(resolve29(into))), basename17(resolve29(into))) : realpathSync26(attached ?? project);
  if (inside(home, cwd) || inside(cwd, home) || inside(store.root, cwd) || inside(cwd, store.root))
    throw new Error("Choose a project separate from the session home and capsule store");
  let undo, commit;
  const restored = load(store, selector, directory, host, {
    ...options,
    desktop: { cwd, home, sessionId, keepWorkspace: !newProject && !attached, timestamp },
    onAttachRollback: (rollback, release) => {
      undo = rollback;
      commit = release;
    }
  });
  let submitted = false;
  let published, workspaceInode;
  try {
    if (newProject) {
      const staging = mkdtempSync13(join62(dirname29(cwd), ".capsule-workspace-"));
      try {
        const workspace = join62(staging, "project");
        const source = join62(directory, "workspace");
        if (lstatSync24(source).dev === lstatSync24(staging).dev)
          renameSync14(source, workspace);
        else
          cpSync3(source, workspace, { recursive: true, verbatimSymlinks: true, preserveTimestamps: true, mode: constants13.COPYFILE_FICLONE });
        mkdirSync23(cwd, { mode: 448 });
        workspaceInode = lstatSync24(cwd);
        renameSync14(workspace, cwd);
        workspaceInode = lstatSync24(cwd);
        rmSync20(source, { recursive: true, force: true });
      } finally {
        rmSync20(staging, { recursive: true, force: true });
      }
    }
    if (receiver.desktop.kind === "plugin") {
      const cross = !!restored.handoff;
      let registration, registrationReceipt;
      if (options.registerDsh) {
        registration = await options.registerDsh({ profile, workspace: cwd, session: restored.session, sessionId, cross, submittedAt: Date.now() });
        if (registration.status !== "registered")
          throw new Error(registration.error ?? "DSH did not register the session");
        submitted = true;
        commit?.();
      } else {
        const job = submitDshImport(home, sessionId, cwd, restored.session, cross, profile);
        submitted = true;
        commit?.();
        registration = await importReceipt(job, sessionId, cwd);
        registrationReceipt = dshReceiptPath(job);
      }
      const result = {
        ...restored,
        ...registration.session ? { session: registration.session } : {},
        ...registration.provider ? { sourceModel: restored.model, model: { provider: registration.provider, model: registration.model } } : {},
        registration,
        ...registrationReceipt ? { registrationReceipt } : {}
      };
      writeFileSync19(join62(directory, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { mode: 384 });
      return result;
    }
    const destination = join62(home, receiver.desktop.path({ cwd, sessionId, timestamp }));
    publishTranscript2(restored.session, destination, home);
    published = destination;
    restored.session = destination;
    const result = host === "codex" ? { ...restored, codexIndex: await indexCodexSession(home, sessionId, cwd) } : restored;
    writeFileSync19(join62(directory, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { mode: 384 });
    commit?.();
    return result;
  } catch (error) {
    if (submitted)
      throw error;
    if (published)
      rmSync20(published, { force: true });
    const stat = workspaceInode && lstatSync24(cwd, { throwIfNoEntry: false });
    if (stat && stat.ino === workspaceInode?.ino && stat.dev === workspaceInode.dev)
      rmSync20(cwd, { recursive: true });
    if (undo)
      undo();
    else
      rmSync20(directory, { recursive: true, force: true });
    throw error;
  }
}

// src/cli.ts
import { parseArgs } from "util";
import { resolve as resolve40 } from "path";

// src/cli-paths.ts
import { createHash as createHash33, randomUUID as randomUUID17 } from "node:crypto";
import { mkdirSync as mkdirSync24 } from "node:fs";
import { homedir as homedir14 } from "node:os";
import { basename as basename18, join as join63, resolve as resolve30 } from "node:path";
function capsuleHome2() {
  const configured = process.env.CAPSULE_HOME || process.env.AGENT_GO_HOME;
  if (configured)
    return resolve30(configured);
  const home = process.env.HOME ? resolve30(process.env.HOME) : homedir14();
  return join63(home, ".agentcapsule");
}
function storePath2(explicit, cwd = process.cwd()) {
  const configured = explicit || process.env.CAPSULE_STORE || process.env.AGENT_GO_STORE;
  if (configured) {
    if (configured.includes("://"))
      throw new Error("--store is a local directory. Set the endpoint with --from or --to");
    return resolve30(cwd, configured);
  }
  return join63(capsuleHome2(), "store");
}
function storeDirectory2(explicit, cwd = process.cwd()) {
  const directory = storePath2(explicit, cwd);
  if (!explicit && !process.env.CAPSULE_STORE && !process.env.AGENT_GO_STORE)
    mkdirSync24(directory, { recursive: true, mode: 448 });
  return directory;
}
function portableName2(value) {
  const stem = basename18(value).normalize("NFKD").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+|[-.]+$/g, "").slice(0, 88);
  return stem || "project-" + createHash33("sha256").update(value).digest("hex").slice(0, 10);
}
function workspaceReference(workspace) {
  return portableName2(workspace) + "-latest";
}
function restoreDestination2(ref) {
  const parent = join63(capsuleHome2(), "restores");
  mkdirSync24(parent, { recursive: true, mode: 448 });
  return join63(parent, portableName2(ref) + "-" + randomUUID17());
}
function shellWord2(value) {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}
function resumeCommand2(result, image, store) {
  if (result.registration) {
    if (result.registration.status === "failed")
      throw new Error("DSH import failed: " + result.registration.error);
    const client = result.registration.profile === "web" ? "DeepSeek Harness web" : "DeepSeek Harness Desktop";
    const action = "Open " + shellWord2(result.workspace) + " in " + client + " and select " + result.sessionId + " in Sessions.";
    return result.registration.status === "registered" ? action : "Waiting for the Capsule " + (result.registration.profile === "web" ? "web" : "Desktop") + " plugin. " + action + " Registration receipt: " + result.registrationReceipt;
  }
  if (result.harness === "claude") {
    if (!result.claudeHome)
      throw new Error("Missing isolated Claude configuration in recovery");
    return "cd " + shellWord2(result.workspace) + " && CLAUDE_CONFIG_DIR=" + shellWord2(result.claudeHome) + " claude --resume " + shellWord2(result.sessionId);
  }
  if (result.harness === "codex") {
    if (!result.codexHome)
      throw new Error("Missing isolated CODEX_HOME in recovery");
    return "cd " + shellWord2(result.workspace) + " && CODEX_HOME=" + shellWord2(result.codexHome) + " codex resume " + shellWord2(result.sessionId);
  }
  if (result.harness === "pi")
    return "cd " + shellWord2(result.workspace) + " && pi --session " + shellWord2(result.session);
  const quote = (value) => '"' + value.replace(/["\\]/g, "\\$&") + '"';
  if (result.attachReceipt)
    return "/cap open " + image + " --attach " + quote(result.workspace) + " --on-conflict skip-workspace --store " + quote(store);
  return "/cap open " + image + " " + quote(result.workspace + "-dsh-" + randomUUID17().slice(0, 8)) + " --store " + quote(store);
}

// src/cli-recent.ts
import { createHash as createHash34, randomUUID as randomUUID18 } from "node:crypto";
import { mkdirSync as mkdirSync25, readFileSync as readFileSync18, renameSync as renameSync15, rmSync as rmSync21, writeFileSync as writeFileSync20 } from "node:fs";
import { join as join64 } from "node:path";
function listPath(cwd) {
  const directory = join64(capsuleHome(), "recent");
  const terminal = process.env.TERM_SESSION_ID ?? process.env.WT_SESSION ?? process.env.TMUX_PANE ?? process.env.SSH_TTY ?? "";
  const key = createHash34("sha256").update(JSON.stringify([cwd, terminal])).digest("hex");
  return { directory, file: join64(directory, key + ".json") };
}
function rememberCliRecent(rows, cwd = process.cwd()) {
  const selections = rows.map((row) => {
    const { id, harness, workspace, session } = row;
    const fingerprint = stamp(session);
    assertSessionUnchanged(row);
    return { id, harness, workspace, session, fingerprint };
  });
  const { file, directory } = listPath(cwd);
  mkdirSync25(directory, { recursive: true, mode: 448 });
  const tmp = join64(directory, randomUUID18() + ".tmp");
  try {
    writeFileSync20(tmp, JSON.stringify(selections), { mode: 384, flag: "wx" });
    renameSync15(tmp, file);
  } finally {
    rmSync21(tmp, { force: true });
  }
}
async function cliRecentSelection(number, cwd = process.cwd()) {
  let selections;
  try {
    selections = JSON.parse(readFileSync18(listPath(cwd).file, "utf8"));
  } catch {
    throw new Error("Run cap recent in this directory first.");
  }
  const row = selections[number - 1];
  if (!row)
    throw new Error("Choose a number shown by cap recent.");
  const ready = (await discoverSessions(row.workspace, { harness: row.harness })).find((candidate) => candidate.session === row.session && candidate.id === row.id);
  if (!ready)
    throw new Error("This conversation is no longer available. Run cap recent again.");
  assertStamp(ready.session, row.fingerprint);
  return ready;
}

// src/cli-welcome.ts
import { spawnSync as spawnSync4 } from "node:child_process";
function welcome() {
  const clients = registeredHarnesses2.filter((name) => hostLocation(name).detected).map((name) => harnessCatalog2[name].displayName);
  const { workspace } = resolveWorkspace();
  const result = clients.length ? spawnSync4(process.execPath, [process.argv[1], "sessions", "--workspace", workspace, "--json"], {
    encoding: "utf8",
    timeout: 800,
    maxBuffer: 512 * 1024,
    killSignal: "SIGKILL"
  }) : undefined;
  let latest;
  if (result?.status === 0) {
    latest = JSON.parse(result.stdout).sessions.find((row) => !row.skipped);
  }
  return {
    clients,
    latest: latest && { harness: latest.harness, title: latest.firstMessage || latest.id },
    scanComplete: !result || result.status === 0
  };
}
function welcomeText(card) {
  const preview = card.latest ? harnessCatalog2[card.latest.harness].displayName + " · " + card.latest.title.replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, 90) : card.scanComplete ? "No completed conversation found here." : "Run cap sessions to finish searching this project.";
  return [
    "Agent Capsule",
    "Detected: " + (card.clients.join(" · ") || "no local clients yet"),
    "This project: " + preview,
    "",
    "  cap setup            Connect your installed clients",
    "  cap recent           List recent conversations",
    "  cap grab 1 --to dsh  Open item 1 from cap recent in DeepSeek Harness",
    "  cap eject --to codex Open the current conversation in Codex",
    "  cap --help           Quick help (all options: cap --help --all)"
  ].join(`
`);
}

// src/cli-help.ts
var advancedHelp = `Capsule — deterministic session capsules for stateful AI agents

capsule doctor [--store DIR] [--json]
capsule sessions [--json] [--workspace DIR] [--harness ${registeredHarnesses2.join("|")}]
capsule recent [--json]
capsule grab NUMBER|PROJECT|FILE.capsule --to HARNESS [--pick ID]
capsule setup [--skills] [--dsh-desktop | --dsh-profile desktop|web] [--pi] [--antigravity] [--json]
capsule pack [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses2.join("|")}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--workspace DIR] [--session FILE] [--runtime SOURCE] [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule open [IMAGE|FILE.capsule] [--here | --in-place | --isolated-state] [--json] [--to ${restorableHarnesses2.join("|")}] [--target ${restorableHarnesses2.join("|")}] [--into DIR] [--attach PROJECT] [--on-conflict fail|backup|skip-workspace] [--store DIR] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule open IMAGE|FILE.capsule --to antigravity --attach PROJECT [--into SIDECAR] [--on-conflict fail|backup]
capsule switch [IMAGE] --to ${restorableHarnesses2.join("|")} [--here | --into DIR]
capsule eject [IMAGE] [--isolated-state] [--json] --to ${restorableHarnesses2.join("|")} [--into DIR] [--harness ${registeredHarnesses2.join("|")}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--target-tools NAMES] [--no-tool-rewrite]
capsule eject IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses2.join("|")}] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule save [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses2.join("|")}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE [--to ${restorableHarnesses2.join("|")}] [--into DIR] [--dsh-profile desktop|web]
capsule migrate [IMAGE] --to ${restorableHarnesses2.join("|")} [--into DIR]
capsule plan [--workspace DIR] [--resources DIR] [--large-file-bytes N] [--estimate-cas] [--verify-all | --no-stat-cache] [--store DIR] [--include-ephemeral] [--strict-symlinks]
capsule save --harness ${registeredHarnesses2.join("|")} [--runtime SOURCE] --session FILE --workspace DIR --store DIR [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE --store DIR --into DIR [--target ${restorableHarnesses2.join("|")}] [--target-tools NAMES] [--no-tool-rewrite]
capsule fork IMAGE [--store DIR] [--ref NAME]
capsule serve [--store DIR] [--host 127.0.0.1] [--port 8787]
capsule push IMAGE [--store DIR] --to HTTP_URL [--ref NAME] [--expected SHA|absent] [--public] [--deny-terms FILE]
capsule pull IMAGE --from HTTP_URL [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule clone IMAGE --from HTTP_URL [--store DIR] --into DIR [--to ${restorableHarnesses2.join("|")}] [--target ${restorableHarnesses2.join("|")}] [--ref NAME]
capsule bundle create IMAGE [--store DIR] -o FILE.capsule [--base IMAGE] [--public] [--deny-terms FILE]
capsule bundle unbundle FILE.capsule [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule sync [IMAGE] [--store DIR] (--to STORE_OR_SSH_URI | --from SSH_URI) [--ref NAME] [--expected SHA|absent] [--verify-all | --no-stat-cache]
capsule migrate IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses2.join("|")}]
capsule sync --harness ${registeredHarnesses2.join("|")} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE [--resources DIR] [--ref NAME] [--watch] [--interval MS]
capsule migrate --harness ${registeredHarnesses2.join("|")} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE --into DIR [--target ${restorableHarnesses2.join("|")}]
capsule distill IMAGE [--store DIR] [--ref NAME] [--workspace-mode skeleton|none|full] [--include PATH ...] [--leaf ID] [--turns 1,3-5] [--max-tool-output-bytes N] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE]
capsule load IMAGE [--store DIR] --attach PROJECT [--into SIDECAR] [--to ${restorableHarnesses2.join("|")}] [--target ${restorableHarnesses2.join("|")}] [--on-conflict fail|backup|skip-workspace]
capsule inspect IMAGE|FILE.capsule|FILE.agb [--store DIR]
capsule diff LEFT RIGHT [--store DIR]
capsule audit-share IMAGE|FILE.capsule|FILE.agb [--store DIR] [--deny-terms FILE]
capsule preflight-external IMAGE [--store DIR] --bindings FILE
capsule store gc [--store DIR] [--prune-incoming] [--dry-run]
capsule rebuild --recovery FILE --sandbox
capsule store fsck [--store DIR]
capsule store unlock NAME [--store DIR] [--force-unknown]

Run cap or capsule to start.
Portable archives use .capsule (CAPSULE1 magic) and seamlessly read legacy .agb (AGB1) bundles.
Registry credentials use CAPSULE_REGISTRY_TOKEN on clients and CAPSULE_REGISTRY_READ_TOKEN / CAPSULE_REGISTRY_WRITE_TOKEN on the server.
Capture, transfer and restore run without model calls.
By default pack/save selects the most recent completed session for the project. Use --pick in a terminal, or --pick NUMBER|ID-PREFIX from cap sessions.
For a pack or eject from inside Codex, Claude or Antigravity, --allow-active-caller-turn seals the previous completed turn.
Select the source with --harness. Its native shell supplies the session ID, or pass --caller-id SESSION_ID.
The default store is under CAPSULE_HOME (usually ~/.agentcapsule/store). Named restores use new private directories.
SOURCE overrides the bundled reader with an upstream source checkout. open/load writes recovery.json with the native resume path.
`;
function helpText(command, all = false) {
  if (all)
    return advancedHelp;
  const zh = Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh");
  const examples = {
    setup: ["cap setup", "cap setup --dsh-profile web", "cap doctor --json"],
    sessions: ["cap sessions", "cap sessions --harness pi"],
    recent: ["cap recent", "cap grab 1 --to pi"],
    grab: ["cap recent", "cap grab 1 --to codex"],
    save: ["cap save", "cap save -o session.capsule"],
    pack: ["cap pack -o session.capsule", "cap pack checkpoint --pick"],
    load: ["cap load session.capsule", "cap load https://example.org/session.capsule"],
    open: ["cap open session.capsule", "cap open https://example.org/session.capsule"],
    eject: ["cap eject --to pi --pick", "cap eject --to dsh --pick"],
    migrate: ["cap migrate --to pi --pick"],
    doctor: ["cap doctor", "cap doctor --json"]
  };
  if (command && examples[command])
    return [
      "Agent Capsule · " + command,
      "",
      ...zh ? ["运行 cap，分别筛选客户端、工程和标题，用方向键选择。"] : ["Run cap, filter by Client, Project and Title, then choose with the arrow keys."],
      "",
      ...examples[command].map((line) => "  " + line),
      "",
      zh ? "脚本调用加 --json；全部参数：cap --help --all" : "Use --json for scripts. All options: cap --help --all"
    ].join(`
`);
  if (command)
    return advancedHelp.split(`
`).filter((line) => line.startsWith("capsule " + command + " ")).join(`
`) || advancedHelp;
  return zh ? [
    "Agent Capsule · 换个客户端，接着做。",
    "",
    "  cap                       搜索会话，用方向键选择目标",
    "  cap setup                 配置已安装的客户端",
    "  cap save                  选择会话，保存为胶囊文件",
    "  cap load 文件或URL        打开一个胶囊",
    "  cap doctor                检查环境",
    "",
    "试一下：",
    "  cap",
    "  cap save",
    "  cap load session.capsule",
    "",
    "Codex / Pi / DSH / Claude：会话迁移",
    "Antigravity：导出；接收为项目上下文挂载",
    "",
    "更多：cap <命令> --help     全部：cap --help --all"
  ].join(`
`) : [
    "Agent Capsule · Switch clients. Keep working.",
    "",
    "  cap                       Search conversations and choose a destination",
    "  cap setup                 Connect your installed clients",
    "  cap save                  Choose a conversation to save as a file",
    "  cap load FILE_OR_URL      Open a capsule",
    "  cap doctor                Check your environment",
    "",
    "Try it:",
    "  cap",
    "  cap save",
    "  cap load session.capsule",
    "",
    "Codex / Pi / DSH / Claude: session migration",
    "Antigravity: export; receive as project context",
    "",
    "More: cap <command> --help  All options: cap --help --all"
  ].join(`
`);
}

// src/dsh-inbox.ts
function dshProfile2(value) {
  if (value !== "desktop" && value !== "web")
    throw new Error("Choose the DSH desktop or web profile.");
  return value;
}

// src/cli-interactive.ts
import { spawn as spawn2 } from "node:child_process";
import { accessSync as accessSync3, constants as constants14, mkdirSync as mkdirSync28, readdirSync as readdirSync11, statSync as statSync17 } from "node:fs";
import { homedir as homedir17 } from "node:os";
import { basename as basename21, dirname as dirname31, join as join67, resolve as resolve33 } from "node:path";

// src/chat-pull.ts
import { existsSync as existsSync21, mkdirSync as mkdirSync26, realpathSync as realpathSync27, statSync as statSync16 } from "node:fs";
import { homedir as homedir15 } from "node:os";
import { basename as basename19, join as join65, resolve as resolve31 } from "node:path";
var userHome2 = () => process.env.HOME || homedir15();
var zh2 = () => Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh");
function readablePath2(path) {
  const home = userHome2();
  return (path.startsWith(home + "/") ? "~" + path.slice(home.length) : path).replace(/[\p{Cc}\p{Cf}]/gu, " ");
}
function grab2(store, input, target, current, options = {}) {
  requireReceiver2(target);
  if (options.destinationWorkspace && !options.selected)
    throw new Error("Choose a conversation before selecting a destination project.");
  return withStoreActivity(store.root, () => grabActive2(store, input, target, current, options));
}
async function grabActive2(store, input, target, current, options) {
  const path = resolve31(current, input === "~" ? userHome2() : input.startsWith("~/") ? join65(userHome2(), input.slice(2)) : input);
  const url = /^https?:\/\//i.test(input);
  let workspace = current, image, attach = false;
  if (!options.selected && (url || /\.(capsule|agb)$/i.test(path) && statSync16(path, { throwIfNoEntry: false })?.isFile())) {
    if (options.pick)
      throw new Error("--pick selects a local session, not a shared capsule");
    image = url ? (await pullHub(store, input)).image : (await unbundle(store, path)).image;
    attach = true;
  } else {
    const row = options.selected ?? await (async () => {
      if (!existsSync21(path) || !statSync16(path).isDirectory())
        throw new Error("Choose a project folder or a .capsule file.");
      const root = realpathSync27(path);
      const chosen = options.pick ? pickDiscovered((await discoverSessions(root)).filter((r) => r.harness !== target || r.id !== options.currentId), options.pick) : (await recentSessions(undefined, 1, { workspace: root, excludeHarness: target }))[0];
      if (!chosen)
        throw new Error("No completed conversation from another harness in this project. Use /cap recent to choose a session.");
      return chosen;
    })();
    assertSessionUnchanged(row);
    workspace = options.destinationWorkspace ? realpathSync27(resolve31(current, options.destinationWorkspace)) : row.workspace;
    attach = workspace !== row.workspace;
    image = save(store, {
      harness: row.harness,
      workspace: row.workspace,
      session: row.session,
      workspaceMode: "none",
      localHandoff: true,
      statCache: false,
      workspaceAlias: row.association !== "runtime_workspace_roots" && row.nativeCwd !== row.workspace ? row.nativeCwd : undefined,
      verifySelection: () => assertSessionUnchanged(row)
    }).image;
  }
  let turns = 0, title = "";
  const restored = await desktopRestore(store, image, target, workspace, attach ? restoreDestination(image) : undefined, true, {
    ...attach ? { attach: workspace, onConflict: "fail" } : {},
    availableTargetTools: options.availableTargetTools,
    registerDsh: options.registerDsh,
    dshProfile: options.dshProfile,
    onViewMessage: (msg) => {
      if (msg.role !== "user" || msg.capsuleCompactionContext === true)
        return;
      if (!title)
        title = sessionTitle(msg.content);
      const image = Array.isArray(msg.content) && msg.content.some((part) => part && typeof part === "object" && ("type" in part) && (part.type === "image" || part.type === "input_image"));
      if (humanPreview(msg.content) || image)
        turns++;
    }
  });
  if ("registration" in restored && restored.registration?.status === "failed")
    throw new Error(restored.registration.error ?? "Desktop import failed");
  return { image, restored, turns, title: title || basename19(workspace) };
}
async function exportChat(store, image, project, filename) {
  const supplied = filename ?? (basename19(project) || "conversation") + "-" + new Date().toISOString().replace(/[:.]/g, "-");
  if (!supplied.trim() || /[/\\\p{Cc}]/u.test(supplied) || supplied === "." || supplied === "..")
    throw new Error("Choose a filename on your Desktop");
  const desktop = join65(userHome2(), "Desktop"), path = join65(desktop, supplied.endsWith(".capsule") ? supplied : supplied + ".capsule");
  const template = distill(store, image, { workspaceMode: "skeleton" });
  mkdirSync26(desktop, { recursive: true, mode: 448 });
  await createBundle(store, template.image, path, undefined, { public: true, format: "capsule" });
  return (zh2() ? "分享审计通过，已导出 " : "Share audit passed. Exported ") + readablePath2(path);
}

// src/harnesses/antigravity/attach.ts
import { closeSync as closeSync31, lstatSync as lstatSync25, mkdirSync as mkdirSync27, mkdtempSync as mkdtempSync14, openSync as openSync31, renameSync as renameSync16, realpathSync as realpathSync28, rmSync as rmSync22, writeFileSync as writeFileSync21 } from "node:fs";
import { basename as basename20, dirname as dirname30, join as join66, resolve as resolve32 } from "node:path";
import { homedir as homedir16 } from "node:os";
function entries3(store, root, path) {
  let node = store.json(root);
  for (const name of path.split("/").filter(Boolean)) {
    const child = node.entries.find((item) => item.name === name);
    if (child?.kind !== "tree")
      return [];
    node = store.json(child.id);
  }
  return node.entries;
}
function recentContext2(store, image, mappings) {
  const db = new DatabaseSync("");
  try {
    db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048");
    const messages = [];
    let count = 0;
    for (const row of desktopMessages(authoredMessages(store, image, db))) {
      if (row.role !== "user" && row.role !== "assistant")
        continue;
      const parts = typeof row.content === "string" ? [{ type: "text", text: row.content }] : row.content;
      if (!Array.isArray(parts))
        continue;
      let text = "";
      for (const part of parts) {
        if (!part || typeof part !== "object" || Array.isArray(part) || part.type !== "text" || typeof part.text !== "string")
          continue;
        text += (text ? `
` : "") + part.text.slice(0, 1201);
        if (text.length > 1200)
          break;
      }
      text = relocateText(text.trim(), mappings);
      if (!text)
        continue;
      if (text.length > 1200)
        text = text.slice(0, 1200).replace(/[\uD800-\uDBFF]$/, "") + "…";
      messages.push("**" + (row.role === "user" ? "User" : "Assistant") + `**

` + text.split(`
`).map((line) => "> " + line).join(`
`));
      count++;
      if (messages.length > 6)
        messages.shift();
    }
    return { count, excerpt: messages.join(`

`) };
  } finally {
    db.close();
  }
}
function stageResources2(store, image, stage, mappings, key) {
  const root = join66(stage, "workspace", ".agents"), rules = join66(root, "rules");
  mkdirSync27(rules, { recursive: true, mode: 448 });
  const skills = new Map, directives = new Map, modular = new Map;
  for (const source of [image.resources, image.workspace]) {
    if (!source)
      continue;
    const prefixes = source === image.resources ? skillRoots : skillRoots.slice(1);
    for (const prefix of prefixes)
      for (const entry of entries3(store, source, prefix)) {
        if (entry.kind === "tree" && entries3(store, entry.id, "").some((file) => file.name === "SKILL.md" && file.kind === "file"))
          skills.set(entry.name, entry);
      }
    for (const entry of entries3(store, source, ""))
      if (entry.kind === "file" && ["AGENTS.md", "CLAUDE.md", "GEMINI.md"].includes(entry.name))
        directives.set(entry.name, entry);
    for (const entry of entries3(store, source, ".agents/rules"))
      if (entry.kind === "file" && entry.name.endsWith(".md"))
        modular.set(entry.name, entry);
  }
  const modes = [];
  for (const [name, entry] of skills) {
    const dir = join66(root, "skills");
    mkdirSync27(dir, { recursive: true, mode: 448 });
    restoreTree(store, entry.id, join66(dir, name), mappings, modes);
  }
  for (const [name, entry] of modular)
    restoreFile(store, store.json(entry.id), join66(rules, name), mappings);
  for (const [name, entry] of directives) {
    const scratch = join66(stage, name);
    restoreFile(store, store.json(entry.id), scratch, mappings);
    const fd = openSync31(join66(rules, "capsule-" + key + "-" + name.toLowerCase()), "wx", 384);
    try {
      writeAll(fd, `---
trigger: always_on
---

`);
      for (const chunk of readFileChunks(scratch))
        writeAll(fd, chunk);
    } finally {
      closeSync31(fd);
    }
    rmSync22(scratch);
  }
  return modes;
}
function attachAntigravityWorkspace2(store, selector, project, destination, policy = "fail") {
  if (policy !== "fail" && policy !== "backup")
    throw new Error("Choose fail or backup for workspace resources");
  return withStoreActivity(store.root, () => {
    const directory = resolve32(destination), workspace = attachRoot(project, directory, store.root);
    const home = process.env.HOME || homedir16();
    const protectedRoots = [join66(home, ".gemini"), ...registeredHarnesses2.flatMap((host) => harnessHomes(host, process.env, home))];
    const physical = (path) => lstatSync25(path, { throwIfNoEntry: false }) ? realpathSync28(path) : join66(physical(dirname30(path)), basename20(path));
    if (protectedRoots.some((raw) => {
      const root = physical(resolve32(raw));
      return [workspace, physical(directory)].some((path) => inside(root, path) || inside(path, root));
    }))
      throw new Error("Choose an Antigravity project and receipt directory outside harness state directories");
    const id = store.resolve(selector);
    store.reachable(id);
    const image = store.image(id), key = id.slice(0, 12);
    const mappings = [[image.cwd, workspace]];
    if (image.resourceRoot && image.resourceRoot !== image.cwd)
      mappings.push([image.resourceRoot, workspace]);
    const context = recentContext2(store, image, mappings);
    if (lstatSync25(directory, { throwIfNoEntry: false }))
      throw new Error("Destination already exists");
    const stage = mkdtempSync14(join66(dirname30(directory), ".capsule-handoff-"));
    let applied;
    let reserved = false, published = false;
    try {
      const modes = stageResources2(store, image, stage, mappings, key);
      const ruleName = "capsule-" + key + "-context";
      writeFileSync21(join66(stage, "workspace", ".agents", "rules", ruleName + ".md"), `---
trigger: always_on
---

# Conversation excerpt

The following quotations are historical context from the source chat.

` + (context.excerpt || "No authored text was available.") + `
`, { flag: "wx", mode: 384 });
      applied = overlay(stage, workspace, directory, policy, [], new Map(modes));
      const result = {
        image: id,
        harness: "antigravity",
        mode: "workspace-attach",
        workspace,
        directory,
        contextRule: ruleName,
        excerptMessages: Math.min(context.count, 6),
        authoredMessages: context.count,
        attachReceipt: applied.receipt,
        resume: "Open this project in Antigravity and start a new chat. The workspace rules include the conversation excerpt."
      };
      writeFileSync21(join66(stage, "recovery.json"), JSON.stringify(result, null, 2) + `
`, { flag: "wx", mode: 384 });
      rmSync22(join66(stage, "workspace"), { recursive: true, force: true });
      mkdirSync27(directory, { mode: 448 });
      reserved = true;
      renameSync16(stage, directory);
      published = true;
      applied.release();
      return result;
    } catch (error) {
      if (applied)
        try {
          applied.rollback(published);
        } finally {
          applied.release();
        }
      if (reserved)
        rmSync22(directory, { recursive: true, force: true });
      if (!published)
        rmSync22(stage, { recursive: true, force: true });
      throw error;
    }
  });
}

// src/cli-interactive.ts
var chinese = () => Intl.DateTimeFormat().resolvedOptions().locale.startsWith("zh");
var clean = (value, max = 90) => value.replace(/[\p{Cc}\p{Cf}]/gu, " ").slice(0, max);

class Cancelled extends Error {
}
async function answer(pending) {
  const value = await pending;
  if (typeof value === "symbol")
    throw new Cancelled;
  return value;
}
var normalize = (value) => value.normalize("NFKC").toLowerCase();
var matches = (search, text) => normalize(search).trim().split(/\s+/u).every((term) => text.includes(term));
var sessionTitle2 = (row) => row.title?.trim() || row.firstMessage || basename21(row.workspace);
async function chooseSession(rows, ui, actions = []) {
  if (!rows.length && !actions.length)
    throw new Error(chinese() ? "没有找到会话。" : "No conversations were found.");
  const indexed = rows.map((row, index) => ({
    row,
    value: "session:" + index,
    title: sessionTitle2(row),
    search: normalize([sessionTitle2(row), row.firstMessage ?? ""].join(" "))
  }));
  let client, project, title = "";
  const scoped = () => indexed.filter((item) => (!client || item.row.harness === client) && (!project || item.row.workspace === project));
  const visible = () => scoped().filter((item) => matches(title, item.search));
  const allClients = () => chinese() ? "所有客户端" : "All clients";
  const allProjects = () => chinese() ? "所有工程" : "All projects";
  const allTitles = () => chinese() ? "所有标题" : "All titles";
  const back = () => chinese() ? "返回会话列表" : "Back to conversations";
  const chooseFacet = async (message, choices, selected, all) => {
    let previous = "";
    return answer(ui.autocomplete({
      message,
      initialValue: selected ?? choices[0]?.value ?? "all",
      placeholder: chinese() ? "输入以搜索" : "Type to search",
      filter: () => true,
      options: function() {
        const query = this.userInput, found = choices.filter((choice) => matches(query, normalize(choice.label + " " + (choice.hint ?? ""))));
        if (query !== previous) {
          previous = query;
          if (!found.some((choice) => choice.value === this.focusedValue))
            this.focusedValue = found[0]?.value ?? "all";
        }
        return [{ value: "all", label: all }, { value: "back", label: back() }, ...found];
      },
      maxItems: 8,
      output: process.stderr
    }));
  };
  for (;; ) {
    const first = visible().find((item) => !item.row.skipped) ?? visible()[0];
    const source = await answer(ui.autocomplete({
      get message() {
        const found = visible(), unavailable = found.filter((item) => item.row.skipped).length;
        return (chinese() ? "选择要继续的会话" : "Which conversation would you like to continue?") + `
` + (chinese() ? "客户端：" : "Client: ") + (client ? harnessCatalog2[client].displayName : allClients()) + " · " + (chinese() ? "工程：" : "Project: ") + (project ? clean(basename21(project), 45) : allProjects()) + `
` + (chinese() ? "标题：" : "Title: ") + (title ? clean(title, 60) : allTitles()) + " · " + (chinese() ? found.length + " 条会话" : found.length + " conversation" + (found.length === 1 ? "" : "s")) + (unavailable ? chinese() ? "（" + unavailable + " 条不可用）" : " (" + unavailable + " unavailable)" : "");
      },
      initialValue: first?.value ?? actions[0]?.value ?? "client",
      initialUserInput: title,
      placeholder: chinese() ? "搜索标题或首句；也可单独筛选客户端和工程" : "Search titles or first messages; Client and Project filter separately",
      filter: () => true,
      options: function() {
        const changed = title !== this.userInput;
        title = this.userInput;
        const found = visible();
        if (changed && !found.some((item) => item.value === this.focusedValue))
          this.focusedValue = (found.find((item) => !item.row.skipped) ?? found[0])?.value ?? "title";
        return [
          { value: "client", label: (chinese() ? "客户端：" : "Client: ") + (client ? harnessCatalog2[client].displayName : allClients()) + " · " + (chinese() ? "更改" : "Change") },
          { value: "project", label: (chinese() ? "工程：" : "Project: ") + (project ? clean(basename21(project), 45) : allProjects()) + " · " + (chinese() ? "更改" : "Change") },
          { value: "title", label: (chinese() ? "标题：" : "Title: ") + (title ? clean(title, 45) : allTitles()) + " · " + (chinese() ? "更改" : "Change") },
          { value: "reset", label: chinese() ? "重置所有筛选" : "Reset all filters" },
          ...found.map((item) => ({ value: item.value, label: (item.row.skipped ? chinese() ? "不可用 · " : "Unavailable · " : "") + harnessCatalog2[item.row.harness].displayName + " · " + clean(basename21(item.row.workspace), 40) + " · " + clean(item.title, 80), hint: clean(item.row.workspace, item.row.workspace.length) })),
          ...actions
        ];
      },
      maxItems: 8,
      output: process.stderr
    }));
    if (source === "client") {
      const selected = await chooseFacet(chinese() ? "按客户端筛选" : "Filter by client", registeredHarnesses2.filter((id) => rows.some((row) => row.harness === id)).map((id) => ({ value: id, label: harnessCatalog2[id].displayName })), client, allClients());
      if (selected !== "back")
        client = selected === "all" ? undefined : selected;
    } else if (source === "project") {
      const projects = [...new Set(indexed.filter((item) => !client || item.row.harness === client).map((item) => item.row.workspace))];
      const selected = await chooseFacet(chinese() ? "按工程筛选" : "Filter by project", projects.map((path) => ({ value: path, label: clean(basename21(path)), hint: clean(path, path.length) })), project, allProjects());
      if (selected !== "back")
        project = selected === "all" ? undefined : selected;
    } else if (source === "title") {
      let draft = title;
      const selected = await answer(ui.autocomplete({
        message: chinese() ? "按标题或首句筛选" : "Filter by title or first message",
        initialValue: title ? "apply" : "all",
        initialUserInput: title,
        placeholder: chinese() ? "输入标题或首句中的词" : "Type words from a title or first message",
        filter: () => true,
        options: function() {
          if (draft !== this.userInput) {
            draft = this.userInput;
            this.focusedValue = draft ? "apply" : "all";
          }
          const seen = new Set;
          const titles = scoped().filter((item) => {
            if (!matches(draft, item.search) || seen.has(item.title))
              return false;
            seen.add(item.title);
            return true;
          });
          return [
            ...draft ? [{ value: "apply", label: (chinese() ? "使用搜索：" : "Use title search: ") + clean(draft, 80) }] : [],
            { value: "all", label: allTitles() },
            { value: "back", label: back() },
            ...titles.map((item) => ({ value: item.value, label: clean(item.title), hint: item.row.title && item.row.firstMessage ? clean(item.row.firstMessage, 100) : undefined }))
          ];
        },
        maxItems: 8,
        output: process.stderr
      }));
      if (selected === "all")
        title = "";
      else if (selected === "apply")
        title = draft.trim();
      else if (selected !== "back")
        title = indexed.find((item) => item.value === selected).title;
    } else if (source === "reset") {
      client = undefined;
      project = undefined;
      title = "";
    } else if (source === "import" || source === "setup")
      return source;
    else {
      const row = indexed.find((item) => item.value === source)?.row;
      if (!row)
        continue;
      if (!row.skipped)
        return row;
      ui.note(clean(row.skipped, 500), chinese() ? "会话不可用" : "Conversation unavailable", { output: process.stderr });
      await answer(ui.select({ message: chinese() ? "此会话无法导入" : "This conversation cannot be imported", options: [{ value: "back", label: back() }], output: process.stderr }));
    }
  }
}
async function selectSession(rows, ui) {
  ui ??= await import("@clack/prompts");
  try {
    return await chooseSession(rows, ui);
  } catch (error) {
    if (error instanceof Cancelled)
      return;
    throw error;
  }
}
async function target2(ui, allowExport) {
  const options = registeredHarnesses2.map((id) => {
    const location = hostLocation(id);
    return {
      value: id,
      label: harnessCatalog2[id].displayName,
      hint: id === "antigravity" ? chinese() ? "项目规则、技能和最多六条摘录；在新对话中使用" : "Project rules, skills and up to six excerpts for a new chat" : location.binary || location.app ? undefined : chinese() ? "未找到启动程序；可准备会话，需安装后打开" : "Launcher not found; prepare now and open after installing"
    };
  });
  if (allowExport)
    options.push({ value: "export", label: chinese() ? "保存为 .capsule 文件" : "Save as a .capsule file" });
  return answer(ui.select({ message: chinese() ? "接下来在哪里继续？" : "Where would you like to continue?", options, maxItems: 6, output: process.stderr }));
}
async function destinationProject(ui, current, source, rows) {
  const physical = (path) => {
    const absolute = resolve33(path), canonical = canonicalDirectory(absolute);
    if (canonical)
      return canonical;
    const parent = dirname31(absolute);
    return parent === absolute ? absolute : join67(physical(parent), basename21(absolute));
  };
  const home = process.env.HOME || homedir17();
  const protectedRoots = [storePath(), join67(home, ".gemini"), ...registeredHarnesses2.flatMap((id) => harnessHomes(id, process.env, home))].map(physical);
  const problem = (project) => {
    try {
      if (!statSync17(project).isDirectory())
        return "directory";
      accessSync3(project, constants14.R_OK | constants14.X_OK);
    } catch {
      return "directory";
    }
    const canonical = canonicalDirectory(resolve33(project));
    if (!canonical)
      return "directory";
    if (protectedRoots.some((root) => inside(root, canonical) || inside(canonical, root)))
      return "state";
  };
  const explain = (label, reason) => ui.log.warn(chinese() ? (label === "current" ? "当前目录" : "来源工程") + (reason === "state" ? "包含会话状态或胶囊存储，或位于其中。请选择独立的工程目录。" : "不是可读取的工程目录。请选择其他工程。") : (label === "current" ? "Current directory" : "Source project") + (reason === "state" ? " contains or is inside session or capsule state. Choose a separate project." : " is not a readable project directory. Choose another project."), { output: process.stderr });
  const currentProblem = problem(current), sourceProblem = problem(source);
  if (currentProblem)
    explain("current", currentProblem);
  if (sourceProblem && source !== current)
    explain("source", sourceProblem);
  if (!currentProblem && !sourceProblem && physical(current) === physical(source))
    return physical(source);
  const projects = [...new Set([current, source, ...rows.map((row) => row.workspace)].filter((project) => !problem(project)).map(physical))];
  const browse = async () => physical(await answer(ui.path({
    message: chinese() ? "选择已有工程目录" : "Choose an existing project directory",
    directory: true,
    initialValue: projects[0],
    validate: (value) => {
      const reason = value ? problem(value) : "directory";
      return reason === "state" ? chinese() ? "请选择独立于会话状态和胶囊存储的工程目录。" : "Choose a project separate from session state and the capsule store." : reason === "directory" ? chinese() ? "请选择已有且可读取的工程目录。" : "Choose an existing readable project directory." : undefined;
    },
    output: process.stderr
  })));
  if (!projects.length)
    return browse();
  const selected = await answer(ui.select({
    message: chinese() ? "选择接收会话的工程" : "Which project should receive this conversation?",
    initialValue: !sourceProblem ? physical(source) : projects[0],
    options: [...projects.map((project) => ({
      value: project,
      label: (project === physical(source) ? chinese() ? "来源工程 · " : "Source project · " : project === physical(current) ? chinese() ? "当前工程 · " : "Current project · " : "") + clean(basename21(project)),
      hint: clean(project, 180)
    })), { value: "browse", label: chinese() ? "选择其他工程目录" : "Choose another project directory" }],
    maxItems: 8,
    output: process.stderr
  }));
  return selected === "browse" ? browse() : selected;
}
async function run(args) {
  const code = await new Promise((complete, reject) => {
    const child = spawn2(process.execPath, [process.argv[1], ...args], { stdio: "inherit", env: process.env });
    child.on("error", reject);
    child.on("close", (code) => complete(code ?? 1));
  });
  if (code !== 0)
    throw new Error(chinese() ? "操作未完成，请按上面的提示处理。" : "The operation did not complete. Follow the message above.");
}
async function openCapsule(ui, cwd, providedInput) {
  let selected = providedInput;
  if (selected === undefined) {
    const files = [];
    const home = process.env.HOME || homedir17();
    for (const directory of new Set([cwd, join67(home, "Desktop"), join67(home, "Downloads")])) {
      if (!statSync17(directory, { throwIfNoEntry: false })?.isDirectory())
        continue;
      try {
        for (const item of readdirSync11(directory, { withFileTypes: true }))
          if (item.isFile() && /\.(capsule|agb)$/i.test(item.name) && files.length < 40)
            files.push(join67(directory, item.name));
      } catch (error) {
        if (!["EACCES", "EPERM"].includes(error.code ?? ""))
          throw error;
      }
    }
    const starter = "https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/docs/samples/systems-paper-reviewer.capsule";
    const input = await answer(ui.select({ message: chinese() ? "选择胶囊" : "Choose a capsule", options: [
      ...files.map((file) => ({ value: file, label: clean(basename21(file)), hint: clean(dirname31(file), 100) })),
      { value: starter, label: chinese() ? "试用：论文审阅工作流" : "Try the paper reviewer workflow", hint: chinese() ? "公开样例，从 URL 打开" : "Public sample, opened from its URL" },
      { value: "paste", label: chinese() ? "粘贴文件路径或公开链接" : "Paste a file path or public URL" }
    ], maxItems: 8, output: process.stderr }));
    selected = input === "paste" ? (await answer(ui.text({
      message: chinese() ? "文件路径或 HTTP(S) 链接" : "File path or HTTP(S) URL",
      output: process.stderr,
      validate: (value) => value?.trim() ? undefined : chinese() ? "请输入路径或链接" : "Enter a path or URL"
    }))).trim() : input;
  }
  const destination = await target2(ui, false);
  if (!await answer(ui.confirm({ message: (chinese() ? "导入到当前工程：" : "Import into this project: ") + clean(cwd, 180), initialValue: true, output: process.stderr })))
    throw new Cancelled;
  const progress = ui.spinner({ output: process.stderr });
  progress.start(chinese() ? "正在打开胶囊…" : "Opening the capsule…");
  let result;
  try {
    result = await new Promise((complete, reject) => {
      const child = spawn2(process.execPath, [process.argv[1], "open", "--attach", cwd, "--to", destination, "--json", "--", selected], { stdio: ["ignore", "pipe", "pipe"], env: process.env });
      let stdout = "", stderr = "";
      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk) => stdout += chunk);
      child.stderr.on("data", (chunk) => stderr += chunk);
      child.on("error", reject);
      child.on("close", (code) => {
        if (code !== 0) {
          let message = stderr.trim();
          try {
            message = JSON.parse(message).error ?? message;
          } catch {}
          reject(new Error(message || "Could not open the capsule."));
          return;
        }
        try {
          complete(JSON.parse(stdout));
        } catch {
          reject(new Error("The import completed but its recovery output could not be read."));
        }
      });
    });
    progress.stop(chinese() ? "胶囊已打开。" : "Capsule opened.");
  } catch (error) {
    progress.stop(chinese() ? "操作未完成。" : "Operation did not complete.");
    throw error;
  }
  if (destination === "antigravity")
    ui.note(result.resume, chinese() ? "项目规则、技能和最多六条历史摘录已挂载" : "Project rules, skills and up to six history excerpts attached", { output: process.stderr });
  else
    await finish(ui, result, result.image, new Store(storePath()));
  ui.outro(chinese() ? "完成。" : "Done.", { output: process.stderr });
}
async function finish(ui, recovery, image, store, title) {
  const command = recovery.harness === "dsh" ? undefined : resumeCommand(recovery, image, store.root);
  const queued = recovery.registration?.status === "queued";
  const pending = recovery.codexIndex && recovery.codexIndex.status !== "indexed";
  ui.note(clean(recovery.workspace, 200), chinese() ? "目标工程" : "Destination project", { output: process.stderr });
  if (queued)
    ui.log.warn(chinese() ? "已排队；DSH 的 Capsule 插件运行后才会登记会话。" : "Queued. The DSH Capsule plugin will register the conversation when running.", { output: process.stderr });
  else if (pending)
    ui.log.warn(chinese() ? "会话已写入，列表登记尚未确认；可用下面的命令直接打开。" : "Conversation written; listing is not confirmed. Open it with the command below.", { output: process.stderr });
  else
    ui.log.success(chinese() ? "会话已准备好。" : "Conversation prepared.", { output: process.stderr });
  if (command) {
    ui.log.info(chinese() ? "继续命令已含完整会话标识，可直接复制：" : "Copy the complete continuation command:", { output: process.stderr });
    process.stdout.write(command + `
`);
  } else
    ui.note((chinese() ? "在 DeepSeek Harness 中打开此工程，选择" : "Open this project in DeepSeek Harness and select ") + (title ? "“" + clean(title) + "”" : chinese() ? "新导入的会话。" : "the newly imported conversation."), chinese() ? "从会话列表继续" : "Continue from the conversation list", { output: process.stderr });
  const program = hostLocation(recovery.harness).binary;
  const launchable = program && ["pi", "codex", "claude"].includes(recovery.harness);
  const clipboard = process.platform === "darwin" ? executable("pbcopy") : executable("wl-copy") || executable("xclip");
  const action = await answer(ui.select({ message: chinese() ? "下一步" : "Next step", options: [
    ...launchable ? [{ value: "open", label: chinese() ? "现在打开目标客户端" : "Open the destination now" }] : [],
    ...clipboard && command ? [{ value: "copy", label: chinese() ? "复制继续命令" : "Copy the continuation command" }] : [],
    { value: "done", label: chinese() ? "完成，稍后继续" : "Done; continue later" }
  ], output: process.stderr }));
  if (action === "copy" && clipboard && command) {
    await new Promise((complete, reject) => {
      const child = spawn2(clipboard, basename21(clipboard) === "xclip" ? ["-selection", "clipboard"] : [], { stdio: ["pipe", "ignore", "pipe"] });
      child.on("error", reject);
      child.stdin.on("error", reject);
      child.on("close", (code) => code === 0 ? complete() : reject(new Error("Could not access the clipboard. Copy the command printed above.")));
      child.stdin.end(command);
    });
  }
  if (action === "open" && program) {
    const env = { ...process.env };
    let args;
    if (recovery.harness === "pi")
      args = ["--session", recovery.session];
    else if (recovery.harness === "codex") {
      env.CODEX_HOME = recovery.codexHome;
      args = ["resume", recovery.sessionId];
    } else {
      env.CLAUDE_CONFIG_DIR = recovery.claudeHome;
      args = ["--resume", recovery.sessionId];
    }
    await new Promise((complete, reject) => {
      const child = spawn2(program, args, { cwd: recovery.workspace, env, stdio: "inherit" });
      child.on("error", reject);
      child.on("close", (code) => code === 0 ? complete() : reject(new Error("The destination client exited with an error. Your imported conversation is saved.")));
    });
  }
}
async function runInteractive(options = {}) {
  const ui = await import("@clack/prompts");
  let progress;
  try {
    ui.intro(chinese() ? "Agent Capsule · 选一条会话，接着做" : "Agent Capsule · Pick a conversation. Keep working.", { output: process.stderr });
    const cwd = resolveWorkspace().workspace;
    if (options.action === "import") {
      await openCapsule(ui, cwd, options.input);
      return;
    }
    progress = ui.spinner({ output: process.stderr });
    progress.start(chinese() ? "正在查找会话…" : "Finding conversations…");
    const snapshot = await recentSessions(undefined, Number.POSITIVE_INFINITY, undefined, { includeSkipped: true });
    progress.stop(chinese() ? "会话查找完成。" : "Conversations found.");
    progress = undefined;
    const seen = new Set;
    const currentRows = snapshot.filter((row) => row.workspace === cwd).sort((a, b) => Number(!!a.skipped) - Number(!!b.skipped) || b.completedAtMs - a.completedAtMs || a.id.localeCompare(b.id));
    const rows = [...currentRows, ...snapshot.filter((row) => row.workspace !== cwd)].filter((row) => {
      const key = JSON.stringify([row.harness, row.workspace, row.id]);
      if (seen.has(key))
        return false;
      seen.add(key);
      return true;
    });
    if (options.action === "export" && !rows.length)
      throw new Error(chinese() ? "没有已完成的可保存会话。请先完成一轮对话。" : "No completed conversation is available. Finish a turn first.");
    const source = await chooseSession(rows, ui, options.action === "export" ? [] : [
      { value: "import", label: chinese() ? "打开 .capsule 文件或链接" : "Open a .capsule file or URL" },
      { value: "setup", label: chinese() ? "配置客户端" : "Connect installed clients" }
    ]);
    if (source === "import") {
      await openCapsule(ui, cwd);
      return;
    }
    if (source === "setup") {
      if (!await answer(ui.confirm({ message: chinese() ? "为已安装客户端配置 Capsule 集成？" : "Configure Capsule integrations for installed clients?", initialValue: true, output: process.stderr })))
        throw new Cancelled;
      await run(["setup"]);
      ui.outro(chinese() ? "完成。" : "Done.", { output: process.stderr });
      return;
    }
    const row = source;
    if (!row)
      throw new Error(chinese() ? "没有已完成的可保存会话。请先完成一轮对话。" : "No completed conversation is available. Finish a turn first.");
    const destination = options.action === "export" ? "export" : await target2(ui, true);
    const destinationWorkspace = destination === "export" ? row.workspace : await destinationProject(ui, cwd, row.workspace, rows);
    let output;
    if (destination === "export") {
      const home = process.env.HOME || homedir17();
      const directory = await answer(ui.select({ message: chinese() ? "保存位置" : "Save location", options: [
        { value: join67(home, "Desktop"), label: chinese() ? "桌面" : "Desktop" },
        { value: cwd, label: chinese() ? "当前目录" : "Current directory" }
      ], output: process.stderr }));
      const name = (basename21(row.workspace).replace(/[^\p{L}\p{N}._-]/gu, "-") || "session") + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".capsule";
      output = join67(directory, name);
    }
    ui.note(harnessCatalog2[row.harness].displayName + " · " + clean(sessionTitle2(row)) + `
` + clean(row.workspace, 200), chinese() ? "来源" : "Source", { output: process.stderr });
    if (destinationWorkspace !== row.workspace)
      ui.log.info(destination === "antigravity" ? chinese() ? "带入技能和最多六条历史摘录，来源工程文件会留在原处。" : "Bring skills and up to six history excerpts. Source project files will stay in place." : chinese() ? "带入会话历史和技能，来源工程文件会留在原处。" : "Bring conversation history and skills. Source project files will stay in place.", { output: process.stderr });
    const message = destination === "export" ? (chinese() ? "保存私人备份（包含工程文件）到：" : "Save a private backup including project files to: ") + output : (chinese() ? "在此工程中接给 " : "Continue in this project with ") + harnessCatalog2[destination].displayName + " · " + clean(destinationWorkspace, 150);
    if (!await answer(ui.confirm({ message, initialValue: true, output: process.stderr })))
      throw new Cancelled;
    assertSessionUnchanged(row);
    const store = new Store(storeDirectory(undefined));
    progress = ui.spinner({ output: process.stderr });
    progress.start(chinese() ? "正在准备会话…" : "Preparing the conversation…");
    if (destination === "export" || destination === "antigravity") {
      const saved = save(store, {
        harness: row.harness,
        session: row.session,
        workspace: row.workspace,
        workspaceMode: destination === "export" ? "full" : "none",
        localHandoff: destination !== "export",
        statCache: false,
        verifySelection: () => assertSessionUnchanged(row),
        workspaceAlias: row.association !== "runtime_workspace_roots" && row.nativeCwd !== row.workspace ? row.nativeCwd : undefined
      });
      if (output) {
        mkdirSync28(dirname31(output), { recursive: true });
        await createBundle(store, saved.image, output);
        progress.stop(chinese() ? "已保存私人备份。" : "Private backup saved.");
        ui.note(output, chinese() ? "文件位置" : "File location", { output: process.stderr });
        ui.log.info(chinese() ? "包含会话和工程文件。公开分享前请先选轮并审计。" : "Includes the conversation and project files. Select turns and audit before sharing.", { output: process.stderr });
      } else {
        const result = attachAntigravityWorkspace2(store, saved.image, destinationWorkspace, restoreDestination(saved.image));
        progress.stop(chinese() ? "项目上下文已挂载。" : "Project context attached.");
        ui.note(result.resume, chinese() ? "在 Antigravity 新对话中继续，使用项目规则、技能和最多六条摘录" : "Continue in a new Antigravity chat with project rules, skills and up to six excerpts", { output: process.stderr });
      }
    } else {
      const result = await grab2(store, row.workspace, destination, cwd, { selected: row, destinationWorkspace });
      progress.stop(chinese() ? "交接已处理。" : "Handoff processed.");
      await finish(ui, result.restored, result.image, store, result.title);
    }
    ui.outro(chinese() ? "完成。" : "Done.", { output: process.stderr });
  } catch (error) {
    if (error instanceof Cancelled) {
      progress?.stop();
      ui.cancel(chinese() ? "已取消。" : "Cancelled.", { output: process.stderr });
      return;
    }
    progress?.stop(chinese() ? "操作未完成。" : "Operation did not complete.");
    throw error;
  }
}

// src/doctor.ts
import { spawnSync as spawnSync5 } from "node:child_process";

// src/host-setup.ts
import { accessSync as accessSync4, constants as constants15, statSync as statSync18 } from "node:fs";
import { homedir as homedir18 } from "node:os";
import { join as join68 } from "node:path";
var launcher2 = () => join68(capsuleHome(), "bin", "cap");
var skillFilePath2 = (file) => join68(file.root, ...file.parts);
function setupCapsule2(options = {}) {
  const command = launcher2();
  const userHome = process.env.HOME || homedir18();
  const defaults = !options.dshProfile && registeredHarnesses2.every((id) => !options[hostIntegrations[id].option]);
  const dshLocation = hostLocation("dsh");
  const wantsDsh = options.dshDesktop || options.dshProfile || defaults && dshLocation.detected;
  const dshProfile = wantsDsh ? options.dshProfile ?? (options.dshDesktop ? "desktop" : configuredDshProfile(dshLocation.state) ?? (dshLiveProfiles(dshLocation.state).length ? selectDshProfile(dshLocation.state) : dshLocation.app ? "desktop" : dshLocation.binary ? "web" : "desktop")) : undefined;
  const configurations = registeredHarnesses2.map((id) => {
    const integration = hostIntegrations[id];
    const { detected, state } = hostLocation(id);
    const selected = id === "dsh" && !!options.dshProfile || options[integration.option] || defaults && (integration.defaultMode === "always" || detected);
    const files = selected && integration.kind === "skill" ? integration.files({ userHome, state, launcher: command }) : [];
    return { id, integration, state, selected, files };
  });
  const files = configurations.flatMap((c) => c.files);
  const skills = files.length ? setupCapsuleSkills(files) : { command, installed: [], existing: [] };
  const hosts = {};
  for (const { id, integration, state, selected, files } of configurations) {
    if (!selected) {
      hosts[id] = registration("skipped");
      continue;
    }
    hosts[id] = id === "dsh" ? hostIntegrations.dsh.install(state, !!options.developmentCheckout, dshProfile) : integration.kind === "plugin" ? integration.install(state, !!options.developmentCheckout) : registration(files.some((file) => skills.installed.includes(skillFilePath2(file))) ? "installed" : "already-installed");
  }
  return { ...skills, hosts, antigravity: hosts.antigravity, dshDesktop: hosts.dsh, pi: hosts.pi, dshProfile };
}
function setupText2(result) {
  const lines = [];
  for (const id of registeredHarnesses2) {
    const item = result.hosts[id];
    if (item.status === "skipped" && !item.reason)
      continue;
    const config = hostIntegrations[id];
    const hint = item.reason ?? (id === "dsh" && result.dshProfile === "web" && item.restartRequired ? "Start dsh --profile web to load /cap." : config.kind === "skill" || item.restartRequired ? config.setupHint : "");
    lines.push([harnessCatalog2[id].displayName + " — " + item.status + ".", hint].filter(Boolean).join(" "));
  }
  return lines.join(`
`).trim();
}
function integrationStatus() {
  const path = launcher2(), userHome = process.env.HOME || homedir18();
  const safe = (check) => {
    try {
      return check();
    } catch {
      return false;
    }
  };
  const statuses = {};
  for (const id of registeredHarnesses2) {
    const configuration = hostIntegrations[id];
    statuses[hostIntegrations[id].healthField] = safe(() => {
      const { state } = hostLocation(id);
      if (configuration.kind === "plugin")
        return configuration.healthy(state);
      const files = configuration.files({ state, userHome, launcher: path });
      return files.length > 0 && files.every((file) => {
        const target = skillFilePath2(file);
        return configuration.verifyContents ? read(target) === file.text : !!statSync18(target, { throwIfNoEntry: false })?.isFile();
      });
    });
  }
  const dshHome = hostLocation("dsh").state;
  let profile;
  const dshPlugin = safe(() => {
    profile = selectDshProfile(dshHome);
    return hostIntegrations.dsh.healthy(dshHome, profile);
  });
  return { launcherPath: safe(() => {
    accessSync4(path, constants15.X_OK);
    return statSync18(path).isFile();
  }), ...statuses, dshProfile: profile, dshPlugin };
}

// src/doctor.ts
function doctor(store) {
  const harnesses = registeredHarnesses2.map((name) => {
    const expected = verifiedVersions[name];
    const { binary: path, app, state, stateDetected, detected } = hostLocation(name);
    const canReceive = harnessCatalog2[name].canReceive;
    if (!path)
      return { name, expected, canReceive, installed: detected, app, state: stateDetected ? state : undefined, compatibility: detected ? "unverified" : "unavailable" };
    const result = spawnSync5(path, ["--version"], { encoding: "utf8", timeout: 2500, maxBuffer: 32768 });
    const version = result.status === 0 ? (result.stdout + result.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?\b/)?.[0] : undefined;
    const tier = versionTier(name, version);
    return { name, canReceive, path, app, state: stateDetected ? state : undefined, expected, version, installed: true, compatibility: tier === "unsupported" ? "unverified" : tier, recordValidation: "checked-on-capture" };
  });
  const dependencies = process.platform === "darwin" ? ["sandbox-exec"] : process.platform === "linux" ? ["bwrap", "socat"] : [];
  let sandboxRuntime = false;
  try {
    import.meta.resolve("@anthropic-ai/sandbox-runtime");
    sandboxRuntime = true;
  } catch {}
  const tools = Object.fromEntries(dependencies.map((name) => [name, executable(name) ?? null]));
  const runtime = process.versions.bun ? { name: "bun", version: process.versions.bun } : { name: "node", version: process.versions.node };
  return {
    runtime,
    integrations: integrationStatus(),
    codecs: { sqlite: sqliteBackend, zstd: zstdBackend },
    platform: { os: process.platform, arch: process.arch },
    harnesses,
    store: { path: store.root, ...store.fsck() },
    sandbox: {
      runtimeInstalled: sandboxRuntime,
      tools,
      dependenciesDetected: sandboxRuntime && dependencies.length > 0 && Object.values(tools).every(Boolean),
      boundaryTested: false
    }
  };
}

// src/cli.ts
import { setTimeout as setTimeout2 } from "timers/promises";
import { existsSync as existsSync30, statSync as statSync23 } from "fs";

// src/distribution.ts
function assertDistributionRef2(name) {
  if (typeof name !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name) || /^[a-f0-9]{64}$/.test(name) || /\.(?:lock|tmp)$/i.test(name))
    throw new Error("Invalid distribution ref");
}

// src/static-hub.ts
import { createHash as createHash35 } from "node:crypto";
import { chmodSync as chmodSync7, closeSync as closeSync32, existsSync as existsSync22, linkSync as linkSync11, lstatSync as lstatSync26, mkdirSync as mkdirSync29, mkdtempSync as mkdtempSync15, openSync as openSync32, readFileSync as readFileSync19, readdirSync as readdirSync12, renameSync as renameSync17, rmSync as rmSync23, statSync as statSync19, writeFileSync as writeFileSync22 } from "node:fs";
import { tmpdir as tmpdir11 } from "node:os";
import { basename as basename22, dirname as dirname32, join as join69, resolve as resolve34 } from "node:path";
var format2 = "capsule/static-hub/1";
var legacyFormat2 = "agent-go/static-hub/1";
var acceptedFormats2 = new Set([format2, legacyFormat2]);
function entry2(value, name) {
  if (!value || !acceptedFormats2.has(value.format) || value.name !== name)
    throw new Error("Invalid static Hub ref");
  assertDistributionRef(name);
  assertHash(value.image);
  assertHash(value.sha256);
  if (!Number.isSafeInteger(value.bytes) || value.bytes <= 0)
    throw new Error("Invalid static bundle length");
  return value;
}
function directory(path) {
  mkdirSync29(path, { recursive: true });
  if (!lstatSync26(path).isDirectory())
    throw new Error("Expected a real Hub directory");
}
function writeJson(path, value) {
  writeFileSync22(path, JSON.stringify(value, null, 2) + `
`, { flag: "wx", mode: 420 });
}
async function buildHub(store, output, refs, denyTerms) {
  return withStoreActivity(store.root, async () => {
    const names = ((refs?.length) ? [...refs] : readdirSync12(join69(store.root, "refs"), { withFileTypes: true }).filter((f) => f.isFile() && !/\.(?:lock|tmp)$/.test(f.name)).map((f) => f.name)).sort();
    if (!names.length || new Set(names).size !== names.length)
      throw new Error("Select one or more distinct Hub refs");
    for (const name of names)
      assertDistributionRef(name);
    const dest = resolve34(output);
    directory(dirname32(dest));
    const stage = mkdtempSync15(join69(dirname32(dest), ".capsule-hub-"));
    try {
      const entries = [];
      const built = new Map;
      for (const name of names) {
        const image = store.resolve(name);
        let archive = built.get(image);
        if (!archive) {
          const file = join69(stage, image + ".capsule");
          await createBundle(store, image, file, undefined, { public: true, format: "capsule", denyTerms });
          archive = { sha256: hashFile2(file), bytes: statSync19(file).size };
          built.set(image, archive);
        }
        entries.push({ format: format2, name, image, ...archive });
      }
      const catalog = { format: format2, refs: entries };
      writeJson(join69(stage, "index.json"), catalog);
      directory(dest);
      const lock = join69(dest, ".build.lock");
      const fd = openSync32(lock, "wx", 384);
      try {
        const indexFile = join69(dest, "index.json");
        let old = [];
        if (existsSync22(indexFile)) {
          if (!lstatSync26(indexFile).isFile())
            throw new Error("Invalid existing Hub index");
          const catalog = JSON.parse(readFileSync19(indexFile, "utf8"));
          if (!acceptedFormats2.has(catalog.format) || !Array.isArray(catalog.refs))
            throw new Error("Output contains an unrelated index");
          old = catalog.refs.map((v) => entry2(v, v.name));
        } else if (readdirSync12(dest).some((name) => name !== basename22(lock))) {
          throw new Error("Select an empty output directory or an existing archive catalog");
        }
        directory(join69(dest, "bundles"));
        directory(join69(dest, "refs"));
        for (const [image, archive] of built) {
          const file = join69(dest, "bundles", archive.sha256 + ".capsule");
          const source = join69(stage, image + ".capsule");
          chmodSync7(source, 420);
          if (existsSync22(file)) {
            if (!lstatSync26(file).isFile() || hashFile2(file) !== archive.sha256)
              throw new Error("Existing Hub bundle failed verification");
          } else {
            linkSync11(source, file);
          }
        }
        for (const ref of entries) {
          const bundleFile = join69(dest, "bundles", ref.sha256 + ".capsule");
          const namedCapsule = join69(stage, ref.name + ".capsule");
          linkSync11(bundleFile, namedCapsule);
          renameSync17(namedCapsule, join69(dest, ref.name + ".capsule"));
          const file = join69(stage, "ref.json");
          writeJson(file, ref);
          renameSync17(file, join69(dest, "refs", ref.name + ".json"));
        }
        renameSync17(join69(stage, "index.json"), indexFile);
        const current = new Set(names);
        for (const ref of old)
          if (!current.has(ref.name)) {
            rmSync23(join69(dest, "refs", ref.name + ".json"), { force: true });
            rmSync23(join69(dest, ref.name + ".capsule"), { force: true });
          }
        return catalog;
      } finally {
        closeSync32(fd);
        rmSync23(lock);
      }
    } finally {
      rmSync23(stage, { recursive: true, force: true });
    }
  });
}
async function getResponse2(url) {
  const res = await fetch(url, { redirect: "error" });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error("Static Hub GET failed: HTTP " + res.status);
  }
  return res;
}
async function get2(url) {
  return (await getResponse2(url)).body;
}
async function pullHub2(store, address, ref, expected) {
  const url = new URL(address);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error("Expected a public HTTP(S) Hub URL ending in a ref or .capsule name");
  const tail = url.pathname.split("/").pop();
  if (/\.(?:capsule|agb)$/i.test(tail)) {
    const stem = tail.replace(/\.(?:capsule|agb)$/i, "");
    const target = ref ?? stem;
    assertDistributionRef(target);
    const previous = expected === undefined ? store.readRef(target) : expected;
    const temp = mkdtempSync15(join69(tmpdir11(), "capsule-hub-"));
    try {
      const res = await getResponse2(url);
      const declared = res.headers.get("content-length");
      const limit = declared !== null ? Number(declared) : defaultObjectBytes;
      if (!Number.isSafeInteger(limit) || limit <= 0 || limit > defaultObjectBytes)
        throw new Error("Invalid static bundle length");
      const file = join69(temp, tail);
      const fd = openSync32(file, "wx", 384);
      const hash = createHash35("sha256");
      let bytes = 0;
      try {
        for await (const chunk of res.body) {
          bytes += chunk.length;
          if (bytes > limit)
            throw new Error("Static Hub bundle exceeds declared size");
          hash.update(chunk);
          writeAll(fd, chunk);
        }
      } finally {
        closeSync32(fd);
      }
      if (declared !== null && bytes !== limit)
        throw new Error("Static Hub bundle digest or length mismatch");
      const digest = hash.digest("hex");
      const received = await unbundle(store, file, { ref: target, expected: previous });
      return { ...received, ref: target, archiveSha256: digest, downloadBytes: bytes };
    } finally {
      rmSync23(temp, { recursive: true, force: true });
    }
  }
  const name = tail;
  assertDistributionRef(name);
  const target = ref ?? name;
  assertDistributionRef(target);
  const previous = expected === undefined ? store.readRef(target) : expected;
  const root = new URL("./", url);
  const chunks = [];
  let metadataSize = 0;
  for await (const chunk of await get2(new URL("refs/" + name + ".json", root))) {
    metadataSize += chunk.length;
    if (metadataSize > 8192)
      throw new Error("Static Hub ref is too large");
    chunks.push(chunk);
  }
  const descriptor = entry2(JSON.parse(Buffer.concat(chunks).toString("utf8")), name);
  const ext = descriptor.format === legacyFormat2 ? ".agb" : ".capsule";
  const temp = mkdtempSync15(join69(tmpdir11(), "capsule-hub-"));
  try {
    const file = join69(temp, "download" + ext);
    const fd = openSync32(file, "wx", 384);
    const hash = createHash35("sha256");
    let bytes = 0;
    try {
      for await (const chunk of await get2(new URL("bundles/" + descriptor.sha256 + ext, root))) {
        bytes += chunk.length;
        if (bytes > descriptor.bytes)
          throw new Error("Static Hub bundle exceeds declared size");
        hash.update(chunk);
        writeAll(fd, chunk);
      }
    } finally {
      closeSync32(fd);
    }
    if (bytes !== descriptor.bytes || hash.digest("hex") !== descriptor.sha256)
      throw new Error("Static Hub bundle digest or length mismatch");
    const received = await unbundle(store, file, { ref: target, expected: previous, expectedImage: descriptor.image });
    return { ...received, ref: target, archiveSha256: descriptor.sha256, downloadBytes: bytes };
  } finally {
    rmSync23(temp, { recursive: true, force: true });
  }
}

// src/bundle.ts
import { randomUUID as randomUUID19 } from "node:crypto";
import { closeSync as closeSync33, createReadStream as createReadStream4, fsyncSync as fsyncSync6, linkSync as linkSync12, openSync as openSync33, unlinkSync as unlinkSync8 } from "node:fs";
import { dirname as dirname33, join as join70 } from "node:path";
var CAPSULE_MAGIC2 = Buffer.from("CAPSULE1", "ascii");
var LEGACY_AGB_MAGIC2 = Buffer.from(`AGB1\r
\x1A
`, "ascii");
async function createBundle2(store, imageOrRef, output, baseRef, options = {}) {
  return withStoreActivity(store.root, () => createBundleActive2(store, imageOrRef, output, baseRef, options));
}
async function createBundleActive2(store, imageOrRef, output, baseRef, options = {}) {
  const image = store.resolve(imageOrRef);
  if (options.public)
    requirePublicShare(store, image, options);
  const graph = validateDistributionGraph(store, image);
  const base = baseRef === undefined ? null : store.resolve(baseRef);
  const baseGraph = base ? validateDistributionGraph(store, base) : new Set;
  const ids = [...graph].filter((id) => !baseGraph.has(id)).sort();
  const format = options.format ?? (output.toLowerCase().endsWith(".agb") ? "agb" : "capsule");
  const magic = format === "agb" ? LEGACY_AGB_MAGIC2 : CAPSULE_MAGIC2;
  const temp = join70(dirname33(output), `.capsule-${randomUUID19()}.bundle.tmp`);
  const fd = openSync33(temp, "wx", 384);
  const write = (bytes) => writeAll(fd, bytes);
  let transferredBytes = 0;
  try {
    write(magic);
    await writeFrame(write, { version: 1, image, base, objects: ids.length });
    for (const id of ids)
      transferredBytes += await writeObject(write, store, id);
    fsyncSync6(fd);
    linkSync12(temp, output);
  } finally {
    closeSync33(fd);
    unlinkSync8(temp);
  }
  return { image, base, format, transferredObjects: ids.length, transferredBytes, reachableObjects: graph.size };
}
async function unbundle2(store, input, options = {}) {
  return withStoreActivity(store.root, () => unbundleActive2(store, input, options));
}
async function unbundleActive2(store, input, options = {}) {
  if (options.ref !== undefined)
    assertDistributionRef(options.ref);
  if (options.expected !== undefined && !options.ref)
    throw new Error("Expected version requires a target ref");
  const expected = options.expected !== undefined ? options.expected : options.ref ? store.readRef(options.ref) : undefined;
  const file = createReadStream4(input, { highWaterMark: 64 * 1024 });
  const reader = new FrameReader(file);
  try {
    const signature = await reader.small(CAPSULE_MAGIC2.length);
    const format = signature.equals(CAPSULE_MAGIC2) ? "capsule" : signature.equals(LEGACY_AGB_MAGIC2) ? "agb" : undefined;
    if (!format)
      throw new Error("Unknown bundle format");
    const header = await reader.frame();
    if (header.version !== 1)
      throw new Error("Unknown bundle version");
    const image = hashField(header.image);
    if (options.expectedImage !== undefined && (image !== options.expectedImage || header.base !== null))
      throw new Error("Static Hub requires a full bundle matching the advertised image");
    const base = header.base === null ? null : hashField(header.base);
    const count = countField(header.objects);
    const baseGraph = base ? validateDistributionGraph(store, base) : new Set;
    const stage = incomingStore(store, image);
    const inventory = new Set;
    let previous = "", transferredBytes = 0;
    for (let n = 0;n < count; n++) {
      const frame = await reader.frame("object");
      const id = hashField(frame.id);
      const size = countField(frame.size);
      if (id <= previous || baseGraph.has(id))
        throw new Error("Unexpected bundle inventory order or base object");
      previous = id;
      inventory.add(id);
      await readObject(reader, stage, id, size, hasVerified(store, id) || hasVerified(stage, id));
      transferredBytes += size;
    }
    await reader.end();
    const graph = incomingGraph(store, image);
    for (const id of graph) {
      if (!baseGraph.has(id) && !inventory.delete(id))
        throw new Error("Incomplete bundle inventory");
    }
    if (inventory.size)
      throw new Error("Bundle contains objects outside its image");
    const result = publishIncoming(store, image, options.ref, expected);
    return { ...result, format, base, transferredBytes, transferredObjects: count };
  } finally {
    file.destroy();
  }
}

// src/registry.ts
import { statSync as statSync21 } from "node:fs";
import { request as httpRequest } from "node:http";

// src/http-listener.ts
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
function listenHTTP({ hostname, port, maximum }, handle) {
  if (typeof Bun !== "undefined") {
    const server = Bun.serve({ hostname, port, idleTimeout: 120, maxRequestBodySize: maximum, fetch: handle });
    return { ready: Promise.resolve(), get url() {
      return server.url.href.replace(/\/$/, "");
    }, stop: () => server.stop(true) };
  }
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method ?? "GET";
      const headers = new Headers;
      for (let i = 0;i < incoming.rawHeaders.length; i += 2) {
        headers.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
      }
      if (Number(headers.get("content-length")) > maximum) {
        outgoing.writeHead(413, { connection: "close" }).end();
        return;
      }
      const authority = headers.get("host");
      const path = incoming.url ?? "/";
      if (!authority || !path.startsWith("/") || path.startsWith("//")) {
        outgoing.writeHead(400).end();
        return;
      }
      const init = { method, headers };
      if (method !== "GET" && method !== "HEAD") {
        init.body = Readable.toWeb(incoming);
        init.duplex = "half";
      }
      const response = await handle(new Request("http://" + authority + path, init));
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body)
        await pipeline(Readable.from(response.body), outgoing);
      else
        outgoing.end();
    } catch {
      if (outgoing.headersSent)
        outgoing.destroy();
      else
        outgoing.writeHead(400, { connection: "close" }).end();
    }
  });
  server.requestTimeout = 120000;
  const ready = new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, hostname, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return {
    ready,
    get url() {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Registry has not started listening");
      return "http://" + (hostname.includes(":") ? "[" + hostname + "]" : hostname) + ":" + address.port;
    },
    stop() {
      server.close();
      server.closeAllConnections();
    }
  };
}

// src/gc.ts
import { readFileSync as readFileSync20, lstatSync as lstatSync27, mkdirSync as mkdirSync30, readdirSync as readdirSync13, rmSync as rmSync24, unlinkSync as unlinkSync9, writeFileSync as writeFileSync23 } from "node:fs";
import { join as join71 } from "node:path";
var uploadTTL = 60 * 60 * 1000;
var pinTTL = 10 * 60 * 1000;
function children(directory) {
  try {
    if (!lstatSync27(directory).isDirectory())
      throw new Error("Invalid store directory");
  } catch (error) {
    if (error.code === "ENOENT")
      return [];
    throw error;
  }
  return readdirSync13(directory);
}
function markTransfer(store, image, kind) {
  assertHash(image);
  const directory = join71(store.root, "leases", kind);
  mkdirSync30(directory, { recursive: true, mode: 448 });
  writeFileSync23(join71(directory, image), "", { mode: 384 });
}
function finishUpload(store, image) {
  assertHash(image);
  rmSync24(join71(store.root, "leases", "upload", image), { force: true });
}
function collectStore(store, options = {}) {
  return withExclusiveMaintenance(store.root, () => {
    const now = Date.now(), reachable = new Set, activeUploads = new Set;
    const expired = [], garbage = [], incoming = [];
    for (const ref of children(join71(store.root, "refs"))) {
      const path = join71(store.root, "refs", ref);
      if (!lstatSync27(path).isFile())
        throw new Error("Invalid store reference");
      const root = readFileSync20(path, "utf8").trim();
      if (!/^[a-f0-9]{64}$/.test(root))
        throw new Error("Resolve pending or invalid refs before collection");
      for (const id of store.reachable(root))
        reachable.add(id);
    }
    for (const kind of ["upload", "download"]) {
      const directory = join71(store.root, "leases", kind);
      for (const id of children(directory)) {
        assertHash(id);
        const path = join71(directory, id), stat = lstatSync27(path);
        if (!stat.isFile())
          throw new Error("Invalid registry lease");
        if (stat.mtimeMs < now - (kind === "upload" ? uploadTTL : pinTTL)) {
          expired.push(path);
          continue;
        }
        if (kind === "upload")
          activeUploads.add(id);
        else
          for (const object of store.reachable(id))
            reachable.add(object);
      }
    }
    let bytes = 0;
    const directory = join71(store.root, "objects");
    if (!activeUploads.size)
      for (const prefix of children(directory)) {
        if (!/^[0-9a-f]{2}$/.test(prefix))
          throw new Error("Invalid object directory");
        for (const name of children(join71(directory, prefix))) {
          if (name.endsWith(".tmp"))
            continue;
          const id = prefix + name;
          assertHash(id);
          const path = store.objectPath(id), stat = lstatSync27(path);
          if (!stat.isFile())
            throw new Error("Invalid object file");
          if (!reachable.has(id)) {
            garbage.push(path);
            bytes += stat.size;
          }
        }
      }
    if (options.pruneIncoming)
      for (const id of children(join71(store.root, "incoming"))) {
        assertHash(id);
        const path = join71(store.root, "incoming", id), stat = lstatSync27(path);
        if (!stat.isDirectory())
          throw new Error("Invalid incoming root");
        if (!activeUploads.has(id) && stat.mtimeMs < now - uploadTTL)
          incoming.push(path);
      }
    const sealBytes = activeUploads.size ? 0 : graphSealBytes(store.root);
    if (!options.dryRun) {
      if (!activeUploads.size)
        discardGraphSeal(store.root);
      for (const path of garbage)
        unlinkSync9(path);
      for (const path of incoming)
        rmSync24(path, { recursive: true });
      for (const path of expired)
        unlinkSync9(path);
    }
    return {
      dryRun: !!options.dryRun,
      reachableObjects: reachable.size,
      orphanObjects: garbage.length,
      orphanBytes: bytes,
      sealBytes,
      expiredIncoming: incoming.length,
      activeUploads: activeUploads.size,
      objectSweepDeferred: activeUploads.size > 0
    };
  });
}

// src/registry-server.ts
import { createHash as createHash36, timingSafeEqual } from "node:crypto";
import { existsSync as existsSync23, readdirSync as readdirSync14, statSync as statSync20 } from "node:fs";
import { join as join72 } from "node:path";
var digest2 = (text) => createHash36("sha256").update(text).digest();
function serveRegistry(store, options = {}) {
  const { hostname = "127.0.0.1", port = 8787, maxObjectBytes = defaultObjectBytes } = options;
  const readers = options.readToken ? digest2("Bearer " + options.readToken) : undefined;
  const writers = options.writeToken ? digest2("Bearer " + options.writeToken) : undefined;
  if (readers && writers && timingSafeEqual(readers, writers))
    throw new Error("Read-only and write tokens must differ");
  if (!readers && !writers && !["127.0.0.1", "::1", "localhost"].includes(hostname)) {
    throw new Error("An externally bound registry requires a read or write token");
  }
  if (!Number.isSafeInteger(maxObjectBytes) || maxObjectBytes < 1)
    throw new Error("Invalid registry object size limit");
  const counters = {
    requests: 0,
    requestControlBytes: 0,
    responseControlBytes: 0,
    inventoryBytes: 0,
    uploadedObjectBytes: 0,
    downloadedObjectBytes: 0,
    uploadedObjects: 0,
    downloadedObjects: 0
  };
  function authenticate(request, write) {
    if (!readers && !writers && !write)
      return;
    const token = digest2(request.headers.get("authorization") ?? "");
    if (writers && timingSafeEqual(token, writers))
      return;
    if (readers && timingSafeEqual(token, readers)) {
      if (!write)
        return;
      throw new RegistryError(403, "Write permission required");
    }
    if (write && !writers && !readers)
      throw new RegistryError(403, "Registry is read-only");
    throw new RegistryError(401, "Bearer authentication required");
  }
  const pins = new Map;
  function publishedGraph(root) {
    const now = Date.now();
    for (const [id, pin] of pins)
      if (pin.expires <= now)
        pins.delete(id);
    const cached = pins.get(root);
    if (cached && hasVerifiedGraph(store, root)) {
      cached.expires = now + 600000;
      pins.delete(root);
      pins.set(root, cached);
      markTransfer(store, root, "download");
      return verifiedGraph(store, root);
    }
    const refs = join72(store.root, "refs");
    const visitedImages = new Set;
    let published = false;
    for (const ref of existsSync23(refs) ? readdirSync14(refs) : []) {
      try {
        assertDistributionRef(ref);
      } catch {
        continue;
      }
      let head = store.readRef(ref);
      while (head && !visitedImages.has(head)) {
        if (head === root) {
          published = true;
          break;
        }
        visitedImages.add(head);
        store.verifiedPath(head);
        head = store.image(head).parent ?? null;
      }
      if (published)
        break;
    }
    if (!published)
      throw new RegistryError(404, "Published image not found");
    const objects = verifiedGraph(store, root);
    if (pins.size >= 8)
      pins.delete(pins.keys().next().value);
    pins.set(root, { objects, expires: now + 600000 });
    markTransfer(store, root, "download");
    return objects;
  }
  function json(data, status = 200) {
    const body = JSON.stringify(data);
    counters.responseControlBytes += Buffer.byteLength(body);
    const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
    if (status === 401)
      headers["WWW-Authenticate"] = 'Bearer realm="capsule"';
    return new Response(body, { status, headers });
  }
  const server = listenHTTP({ hostname, port, maximum: Math.max(maxControlBytes, maxObjectBytes) }, async (request) => {
    return withStoreActivity(store.root, async () => {
      counters.requests++;
      try {
        const { pathname, hostname: authority, searchParams } = new URL(request.url);
        if (!readers && !writers && !["localhost", "127.0.0.1", "[::1]"].includes(authority)) {
          throw new RegistryError(403, "Anonymous reads require a loopback authority");
        }
        const parts = pathname.split("/").slice(1).map(decodeURIComponent);
        if (parts[0] !== "v1")
          throw new RegistryError(404, "Unknown registry route");
        const [, resource, key, sub, object] = parts;
        const method = request.method;
        authenticate(request, method !== "GET");
        if (resource === "refs" && parts.length === 3) {
          assertDistributionRef(key);
          if (method === "GET") {
            const image = store.readRef(key);
            const confirm = searchParams.get("confirm");
            if (confirm !== null) {
              authenticate(request, true);
              if (objectId(confirm) === image && hasVerifiedGraph(store, image)) {
                return json({ image, verified: true, confirmedCount: verifiedGraph(store, image).size });
              }
            }
            return json({ image, verified: image ? hasVerifiedGraph(store, image) : false });
          }
          if (method === "PUT") {
            const data = await controlJson(request, (n) => counters.requestControlBytes += n);
            const image = objectId(data.image);
            const expected = data.expected === null ? null : objectId(data.expected);
            if (store.readRef(key) !== expected)
              throw new RegistryError(409, "Ref changed concurrently");
            const receipt = publishIncoming(store, image, key, expected);
            finishUpload(store, image);
            return json(receipt);
          }
        }
        if (resource === "missing" && parts.length === 2 && method === "POST") {
          const data = await controlJson(request, (n) => counters.requestControlBytes += n);
          const stage = incomingStore(store, objectId(data.image));
          if (!Array.isArray(data.objects) || data.objects.length > batchSize)
            throw new RegistryError(400, "Invalid negotiation batch");
          const ids = data.objects.map(objectId);
          if (new Set(ids).size !== ids.length)
            throw new RegistryError(400, "Duplicate negotiation ID");
          markTransfer(store, objectId(data.image), "upload");
          if (data.format === "bitmap") {
            const bits = Buffer.alloc(Math.ceil(ids.length / 8));
            ids.forEach((id, i) => {
              if (!hasVerified(store, id) && !hasVerified(stage, id))
                bits[i >> 3] |= 1 << i % 8;
            });
            return json({ bitmap: bits.toString("base64") });
          }
          return json({ missing: ids.filter((id) => !hasVerified(store, id) && !hasVerified(stage, id)) });
        }
        if (resource === "incoming" && parts.length === 4 && method === "PUT") {
          const stage = incomingStore(store, objectId(key));
          markTransfer(store, key, "upload");
          await receiveObject(stage, objectId(sub), request, maxObjectBytes, (n) => counters.uploadedObjectBytes += n);
          markTransfer(store, key, "upload");
          counters.uploadedObjects++;
          if (searchParams.get("ack") === "empty")
            return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
          return json({ stored: sub });
        }
        if (resource === "graphs" && method === "GET" && (parts.length === 3 || parts.length === 5 && sub === "objects")) {
          const graph = publishedGraph(objectId(key));
          if (parts.length === 3) {
            let base;
            if (searchParams.has("have")) {
              const have = objectId(searchParams.get("have"));
              try {
                base = publishedGraph(have);
              } catch (error) {
                if (!(error instanceof RegistryError && error.status === 404))
                  throw error;
              }
            }
            const iterator = graph.ids(base?.root)[Symbol.iterator]();
            const body = new ReadableStream({
              pull(controller) {
                let page = "";
                for (let i = 0;i < batchSize; i++) {
                  const next = iterator.next();
                  if (next.done)
                    break;
                  page += next.value + `
`;
                }
                if (page) {
                  counters.inventoryBytes += page.length;
                  controller.enqueue(Buffer.from(page, "ascii"));
                } else
                  controller.close();
              }
            });
            return new Response(body, { headers: { "Content-Type": "text/plain; charset=us-ascii" } });
          }
          objectId(object);
          if (!graph.has(object))
            throw new RegistryError(404, "Object outside published graph");
          const path = store.verifiedPath(object);
          const file = statSync20(path);
          counters.downloadedObjects++;
          const body = objectBody(path, (n) => counters.downloadedObjectBytes += n);
          return new Response(body, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(file.size), "X-Capsule-Object-Size": String(file.size), "X-Agent-Go-Object-Size": String(file.size) } });
        }
        throw new RegistryError(404, "Unknown registry route");
      } catch (error) {
        if (error instanceof RegistryError)
          return json({ error: error.message }, error.status);
        if (error instanceof Error && /Ref changed concurrently/i.test(error.message))
          return json({ error: "Ref changed concurrently" }, 409);
        return json({ error: "Invalid object, graph or registry request" }, 400);
      }
    });
  });
  return { get url() {
    return server.url;
  }, ready: server.ready, counters, stop: server.stop };
}

// src/registry.ts
function client(url, token) {
  const endpoint = new URL(url);
  if (!["https:", "http:"].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Expected an HTTP(S) registry base URL");
  }
  const prefix = endpoint.href.replace(/\/+$/, "") + "/v1";
  const request = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (token)
      headers.set("authorization", "Bearer " + token);
    const response = await fetch(prefix + path, {
      ...init,
      headers,
      redirect: "error",
      ...init.body instanceof ReadableStream ? { duplex: "half" } : {}
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RegistryError(response.status, response.status === 409 ? "Ref changed concurrently" : `Registry returned HTTP ${response.status}`);
    }
    return response;
  };
  async function control(path, method = "GET", data) {
    if (typeof Bun !== "undefined" || endpoint.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
      return controlJson(await request(path, data === undefined ? { method } : jsonBody(method, data)));
    }
    const body = data === undefined ? undefined : JSON.stringify(data);
    const headers = {};
    if (token)
      headers.authorization = "Bearer " + token;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = String(Buffer.byteLength(body));
    }
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(prefix + path, { method, headers }, async (response) => {
        try {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300)
            throw new RegistryError(status, status === 409 ? "Ref changed concurrently" : "Registry returned HTTP " + status);
          resolve(await readControlBody(response, response.headers["content-length"] ?? null));
        } catch (error) {
          response.destroy();
          reject(error);
        }
      });
      outgoing.on("error", reject);
      outgoing.setTimeout(300000, () => outgoing.destroy(new Error("Registry control request timed out")));
      outgoing.end(body);
    });
  }
  return { request, control };
}
async function remoteState(client, name, confirm) {
  assertDistributionRef(name);
  const path = "/refs/" + encodeURIComponent(name) + (confirm ? "?confirm=" + confirm : "");
  const data = await client.control(path);
  return { image: data.image === null ? null : objectId(data.image), verified: data.verified === true, confirmedCount: data.confirmedCount };
}
function jsonBody(method, data) {
  return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) };
}
async function pushRegistry(store, imageOrRef, url, ref, options = {}) {
  return withStoreActivity(store.root, () => pushRegistryActive(store, imageOrRef, url, ref, options));
}
async function pushRegistryActive(store, imageOrRef, url, ref, options = {}) {
  assertDistributionRef(ref);
  const image = objectId(store.resolve(imageOrRef));
  if (options.public)
    requirePublicShare(store, image, options);
  const objects = verifiedGraph(store, image);
  const registry = client(url, options.token);
  const { request } = registry;
  const remote = await remoteState(registry, ref, image);
  const before = remote.image;
  const expected = options.expected === undefined ? before : options.expected;
  if (expected !== before)
    throw new RegistryError(409, "Ref changed concurrently");
  if (before === image && remote.verified && remote.confirmedCount === objects.size) {
    return { image, reachableObjects: objects.size, transferredObjects: 0, transferredBytes: 0 };
  }
  const known = remote.verified && before && hasVerifiedGraph(store, before) ? before : undefined;
  let transferredBytes = 0, transferredObjects = 0;
  const staged = [];
  async function sendBatch() {
    const offered = staged.splice(0);
    const response = await registry.control("/missing", "POST", { image, objects: offered, format: "bitmap" });
    let missing = response.missing;
    if (typeof response.bitmap === "string") {
      const bits = Buffer.from(response.bitmap, "base64");
      if (bits.length !== Math.ceil(offered.length / 8) || bits.toString("base64") !== response.bitmap || offered.length % 8 && bits[bits.length - 1] >> offered.length % 8)
        throw new Error("Invalid registry missing bitmap");
      missing = offered.filter((_, i) => (bits[i >> 3] & 1 << i % 8) !== 0);
    }
    if (!Array.isArray(missing) || missing.length > offered.length)
      throw new Error("Invalid registry missing list");
    const allowed = new Set(offered);
    const ids = missing.map(objectId);
    for (const id of ids) {
      if (!allowed.delete(id))
        throw new Error("Registry requested an object outside the offered batch");
    }
    async function upload(id) {
      const path = store.verifiedPath(id);
      const file = statSync21(path);
      const ack = await request("/incoming/" + image + "/" + id + "?ack=empty", {
        method: "PUT",
        body: objectBody(path),
        headers: { "content-type": "application/octet-stream", "content-length": String(file.size) }
      });
      if (ack.status !== 204 && (await controlJson(ack)).stored !== id)
        throw new Error("Invalid object acknowledgement");
      transferredObjects++;
      transferredBytes += file.size;
    }
    const window = 4;
    for (let offset = 0;offset < ids.length; offset += window) {
      const results = await Promise.allSettled(ids.slice(offset, offset + window).map(upload));
      for (const result of results)
        if (result.status === "rejected")
          throw result.reason;
    }
  }
  for (const id of objects.ids(known)) {
    staged.push(id);
    if (staged.length === batchSize)
      await sendBatch();
  }
  if (staged.length)
    await sendBatch();
  const result = await registry.control("/refs/" + encodeURIComponent(ref), "PUT", { image, expected });
  if (result.image !== image || result.reachableObjects !== objects.size)
    throw new Error("Invalid ref acknowledgement");
  return { image, reachableObjects: objects.size, transferredObjects, transferredBytes };
}
async function* inventory(response) {
  if (!response.body)
    throw new Error("Empty registry inventory");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let tail = "";
  for await (const part of response.body) {
    const text = tail + decoder.decode(part, { stream: true });
    let offset = 0;
    for (let newline = text.indexOf(`
`);newline >= 0; newline = text.indexOf(`
`, offset)) {
      yield objectId(text.slice(offset, newline));
      offset = newline + 1;
    }
    tail = text.slice(offset);
    if (tail.length > 64)
      throw new Error("Invalid registry inventory line");
  }
  if (tail + decoder.decode())
    throw new Error("Truncated registry inventory");
}
async function pullRegistry(store, remoteRefOrImage, url, localRef, options = {}) {
  return withStoreActivity(store.root, () => pullRegistryActive(store, remoteRefOrImage, url, localRef, options));
}
async function pullRegistryActive(store, remoteRefOrImage, url, localRef, options = {}) {
  assertDistributionRef(localRef);
  const before = store.readRef(localRef);
  const expected = options.expected === undefined ? before : options.expected;
  if (expected !== before)
    throw new RegistryError(409, "Ref changed concurrently");
  const registry = client(url, options.token);
  const { request } = registry;
  const image = /^[a-f0-9]{64}$/.test(remoteRefOrImage) ? remoteRefOrImage : (await remoteState(registry, remoteRefOrImage)).image;
  if (!image)
    throw new RegistryError(404, "Remote ref not found");
  const stage = incomingStore(store, image);
  let transferredObjects = 0, transferredBytes = 0;
  if (before)
    verifiedGraph(store, before);
  const response = await request("/graphs/" + image + (before ? "?have=" + before : ""));
  for await (const id of inventory(response)) {
    if (hasVerified(store, id) || hasVerified(stage, id))
      continue;
    const downloaded = await request("/graphs/" + image + "/objects/" + id);
    const bytes = await receiveObject(stage, id, downloaded, options.maxObjectBytes ?? defaultObjectBytes);
    transferredObjects++;
    transferredBytes += bytes;
  }
  const result = publishIncoming(store, image, localRef, expected);
  return { ...result, transferredObjects, transferredBytes };
}

// src/ssh.ts
import { spawn as spawn3 } from "node:child_process";
import { isIP } from "node:net";
import { isAbsolute as isAbsolute11, join as join73 } from "node:path";
var PROTOCOL = "capsule/ssh/1";
var LEGACY_PROTOCOL = "agent-go/ssh/1";
var PROTOCOLS = new Set([PROTOCOL, LEGACY_PROTOCOL]);
var BATCH = 1024;
function pathField(value) {
  if (typeof value !== "string" || !isAbsolute11(value) || /[\x00-\x1f\x7f]/.test(value))
    throw new Error("SSH transport requires an absolute path");
  return value;
}
function parseEndpoint(uri) {
  const endpoint = new URL(uri);
  if (!uri.startsWith("ssh://") || endpoint.protocol !== "ssh:" || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Expected ssh://[user@]host[:port]/absolute/store");
  }
  const hostname = endpoint.hostname;
  const literal = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : "";
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(hostname) && isIP(literal) !== 6)
    throw new Error("Invalid SSH host");
  const user = decodeURIComponent(endpoint.username);
  if (user && !/^[a-z0-9_][a-z0-9._-]*$/i.test(user))
    throw new Error("Invalid SSH user");
  if (endpoint.port && Number(endpoint.port) < 1)
    throw new Error("Invalid SSH port");
  return { host: literal || hostname, user, port: endpoint.port, store: pathField(decodeURIComponent(endpoint.pathname)) };
}
function validateOptions(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Invalid SSH transfer options");
  const options = raw;
  if (options.ref !== undefined)
    assertDistributionRef(options.ref);
  if (options.expected !== undefined) {
    if (!options.ref)
      throw new Error("Expected version requires a target ref");
    if (options.expected !== null)
      hashField(options.expected);
  }
  if (options.into !== undefined)
    pathField(options.into);
  if (options.target !== undefined)
    requireReceiver2(options.target);
  if (options.loadOptions !== undefined) {
    const arg = options.loadOptions;
    if (!arg || typeof arg !== "object" || Array.isArray(arg) || arg.rewriteBuiltins !== undefined && typeof arg.rewriteBuiltins !== "boolean" || arg.availableTargetTools !== undefined && (!Array.isArray(arg.availableTargetTools) || !arg.availableTargetTools.every((s) => typeof s === "string"))) {
      throw new Error("Invalid remote load options");
    }
  }
  return options;
}
function hashList(value, limit) {
  if (!Array.isArray(value) || value.length > limit)
    throw new Error("Invalid SSH object list");
  return value.map(hashField);
}
async function sendGraph(source, imageOrRef, reader, write) {
  return withStoreActivity(source.root, () => sendGraphActive(source, imageOrRef, reader, write));
}
async function sendGraphActive(source, imageOrRef, reader, write) {
  const image = source.resolve(imageOrRef);
  const graph = verifiedGraph(source, image);
  await writeFrame(write, { op: "image", image, count: graph.size, delta: 1, protocol: PROTOCOL });
  let transferredObjects = 0, transferredBytes = 0;
  const offer = async (batch) => {
    await writeFrame(write, { op: "offer", ids: batch });
    const response = await reader.frame("need");
    const need = hashList(response.ids, batch.length);
    const allowed = new Set(batch);
    for (const id of need) {
      if (!allowed.delete(id))
        throw new Error("Peer requested an unoffered object");
      transferredBytes += await writeObject(write, source, id);
      transferredObjects++;
    }
    await reader.frame("received");
    return response;
  };
  const first = await offer([image]);
  let base;
  if (first.delta === 1) {
    const suggested = first.base == null ? undefined : hashField(first.base);
    if (suggested && hasVerifiedGraph(source, suggested))
      base = suggested;
    await writeFrame(write, { op: "plan", base: base ?? null });
  }
  let batch = [];
  for (const id of graph.ids(base)) {
    if (id === image)
      continue;
    batch.push(id);
    if (batch.length === BATCH) {
      await offer(batch);
      batch = [];
    }
  }
  if (batch.length)
    await offer(batch);
  await writeFrame(write, { op: "commit" });
  const done = await reader.frame("published");
  if (done.image !== image || done.reachableObjects !== graph.size || done.transferredBytes !== transferredBytes || done.transferredObjects !== transferredObjects) {
    throw new Error("Remote publication receipt does not match the transfer");
  }
  return { image, protocol: done.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, reachableObjects: graph.size, transferredObjects, transferredBytes, ...done.restored ? { restored: done.restored } : {} };
}
async function receiveGraph(target, options, reader, write) {
  return withStoreActivity(target.root, () => receiveGraphActive(target, options, reader, write));
}
async function receiveGraphActive(target, options, reader, write) {
  const expected = options.expected !== undefined ? options.expected : options.ref ? target.readRef(options.ref) : undefined;
  const imageFrame = await reader.frame("image");
  const image = hashField(imageFrame.image);
  const count = countField(imageFrame.count);
  const stage = incomingStore(target, image);
  const offered = new Set;
  let transferredObjects = 0, transferredBytes = 0;
  if (!count)
    throw new Error("SSH image inventory must include its root");
  const delta = imageFrame.delta === 1;
  let confirmedBase;
  let base;
  for (;; ) {
    const frame = await reader.frame();
    if (frame.op === "commit")
      break;
    if (frame.op !== "offer")
      throw new Error("Expected an SSH offer or commit frame");
    const ids = hashList(frame.ids, Math.min(BATCH, count - offered.size));
    if (!ids.length)
      throw new Error("Empty SSH object offer");
    const first = delta && offered.size === 0;
    if (first && (ids.length !== 1 || ids[0] !== image))
      throw new Error("Expected image root in the first SSH offer");
    const need = [];
    for (const id of ids) {
      if (offered.has(id))
        throw new Error("Duplicate SSH object offer");
      offered.add(id);
      if (!hasVerified(target, id) && !hasVerified(stage, id))
        need.push(id);
    }
    if (first) {
      const candidate = options.ref ? target.readRef(options.ref) : undefined;
      confirmedBase = hasVerifiedGraph(target, image) ? image : candidate && hasVerifiedGraph(target, candidate) ? candidate : undefined;
    }
    await writeFrame(write, { op: "need", ids: need, ...first ? { delta: 1, base: confirmedBase ?? null } : {} });
    for (const id of need) {
      const object = await reader.frame("object");
      if (hashField(object.id) !== id)
        throw new Error("Unexpected object in SSH stream");
      const size = countField(object.size);
      await readObject(reader, stage, id, size);
      transferredBytes += size;
      transferredObjects++;
    }
    await writeFrame(write, { op: "received" });
    if (first) {
      const plan = await reader.frame("plan");
      if (plan.base !== null) {
        base = hashField(plan.base);
        if (base !== confirmedBase)
          throw new Error("SSH base was not confirmed by the receiver");
      }
    }
  }
  if (!offered.has(image))
    throw new Error("SSH inventory is missing its image root");
  if (base && verifiedGraph(target, base).has(image))
    offered.delete(image);
  const published = publishIncoming(target, image, options.ref, expected, { base, offered, count });
  const result = { ...published, protocol: imageFrame.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, transferredObjects, transferredBytes };
  if (options.into) {
    const recovery = load(target, image, options.into, options.target, options.loadOptions);
    const { workspace, session, sessionId, harness, resources } = recovery;
    result.restored = { image, workspace, session, sessionId, harness, resources, resume: resumeCommand(recovery, image, target.root), recovery: join73(options.into, "recovery.json") };
  }
  await writeFrame(write, { op: "published", ...result });
  return result;
}
function streamWriter(stream) {
  stream.on("error", () => {});
  return (bytes) => new Promise((resolve, reject) => {
    stream.write(bytes, (error) => error ? reject(error) : resolve());
  });
}
async function serveSSHStdio(input = process.stdin, output = process.stdout) {
  const reader = new FrameReader(input);
  const write = streamWriter(output);
  try {
    const hello = await reader.frame("hello");
    if (typeof hello.protocol !== "string" || !PROTOCOLS.has(hello.protocol))
      throw new Error("Unsupported SSH transport version");
    const store = new Store(pathField(hello.store));
    if (hello.direction === "push") {
      await receiveGraph(store, validateOptions(hello.options), reader, write);
    } else if (hello.direction === "pull" && typeof hello.selector === "string") {
      await sendGraph(store, hello.selector, reader, write);
    } else
      throw new Error("Invalid SSH operation");
  } catch (error) {
    try {
      await writeFrame(write, { op: "error", message: String(error instanceof Error ? error.message : error).slice(0, 4096) });
    } catch {}
    throw error;
  } finally {
    input.pause();
  }
}
async function transferSSH(direction, store, uri, selector, options) {
  const endpoint = parseEndpoint(uri);
  validateOptions(options);
  const override = process.env.CAPSULE_SSH_REMOTE_BIN ?? process.env.AGENT_GO_SSH_REMOTE_BIN;
  if (override)
    pathField(override);
  const remoteCommand = override ? "exec '" + override.replaceAll("'", "'\\''") + "' transport-stdio" : "if command -v capsule >/dev/null 2>&1; then exec capsule transport-stdio; else exec agent-go transport-stdio; fi";
  const args = [
    "-T",
    ...endpoint.port ? ["-p", endpoint.port] : [],
    ...endpoint.user ? ["-l", endpoint.user] : [],
    "--",
    endpoint.host,
    remoteCommand
  ];
  const child = spawn3("ssh", args, { stdio: ["pipe", "pipe", "pipe"] });
  let diagnostic = "";
  child.stderr.setEncoding("utf8").on("data", (text) => {
    diagnostic = (diagnostic + text).slice(-4096);
  });
  const closed = new Promise((resolve) => {
    child.on("error", (error) => {
      diagnostic = error.message;
    });
    child.once("close", resolve);
  });
  const reader = new FrameReader(child.stdout);
  const send = streamWriter(child.stdin);
  let written = 0;
  const write = async (bytes) => {
    await send(bytes);
    written += bytes.length;
  };
  try {
    const hello = { op: "hello", protocol: LEGACY_PROTOCOL, direction, store: endpoint.store };
    await writeFrame(write, direction === "push" ? { ...hello, options } : { ...hello, selector });
    const result = direction === "push" ? await sendGraph(store, selector, reader, write) : await receiveGraph(store, options, reader, write);
    child.stdin.end();
    await reader.end();
    if (await closed !== 0)
      throw new Error("SSH transport exited unsuccessfully");
    return { ...result, wire: {
      sentBytes: written,
      receivedBytes: reader.receivedBytes,
      controlBytes: written + reader.receivedBytes - result.transferredBytes
    } };
  } catch (error) {
    child.stdin.destroy();
    child.stdout.destroy();
    child.kill();
    await closed;
    throw new Error([error instanceof Error ? error.message : String(error), diagnostic.trim()].filter(Boolean).join(": "));
  }
}
function syncSSH(source, uri, imageOrRef, options = {}) {
  return transferSSH("push", source, uri, imageOrRef, options);
}
function pullSSH(target, uri, imageOrRef, options = {}) {
  return transferSSH("pull", target, uri, imageOrRef, options);
}

// src/store.ts
import { createHash as createHash37, randomUUID as randomUUID20 } from "node:crypto";
import { existsSync as existsSync24, mkdirSync as mkdirSync31, readFileSync as readFileSync21, writeFileSync as writeFileSync24, linkSync as linkSync13, unlinkSync as unlinkSync10, renameSync as renameSync18, openSync as openSync34, closeSync as closeSync34, readSync as readSync16, writeSync as writeSync7, fstatSync as fstatSync15, statSync as statSync22, readdirSync as readdirSync15 } from "node:fs";
import { dirname as dirname34, join as join74, resolve as resolve35 } from "node:path";
import { execFileSync as execFileSync5 } from "node:child_process";
function canonical2(value) {
  if (Array.isArray(value))
    return `[${Array.from(value, canonical2).join(",")}]`;
  if (typeof value === "number" && !Number.isFinite(value))
    throw new Error("Object contains a non-finite number");
  if (value !== null && typeof value === "object") {
    const object = value;
    return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${canonical2(object[key])}`).join(",")}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined)
    throw new Error("Object contains a non-JSON value");
  return result;
}
function assertHash2(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id))
    throw new Error("Invalid object id");
}
function assertName2(name) {
  if (typeof name !== "string" || !name || name === "." || name === ".." || /[/\\\x00-\x1f]/.test(name)) {
    throw new Error("Invalid path component");
  }
}
function processStart2(pid) {
  try {
    return execFileSync5("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C" } }).trim() || undefined;
  } catch {
    return;
  }
}
var ownProcessStart2;
function lockOwner2(path) {
  let owner;
  try {
    owner = JSON.parse(readFileSync21(path, "utf8"));
  } catch {
    return { state: "unknown" };
  }
  if (owner?.kind !== "agent-go-ref-lock" || !Number.isSafeInteger(owner.pid) || owner.pid < 1)
    return { state: "unknown" };
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    return { state: error.code === "ESRCH" ? "stale" : "active", owner };
  }
  const start = processStart2(owner.pid);
  return { state: start && owner.processStart && start !== owner.processStart ? "stale" : "active", owner };
}

class Store10 {
  root;
  constructor(root) {
    this.root = resolve35(root);
  }
  objectPath(id) {
    assertHash2(id);
    return join74(this.root, "objects", id.slice(0, 2), id.slice(2));
  }
  verifiedFilesForCapture(ids) {
    const proof = readSeal(this.root);
    if (!proof)
      return () => false;
    if (ids) {
      const verified = proof.filesVerified(ids);
      return (id) => verified.has(id);
    }
    return (id) => proof.fileVerified(id);
  }
  verifiedFile(id) {
    return this.verifiedFilesForCapture()(id);
  }
  verifiedPath(id) {
    const loose = this.objectPath(id);
    const verified = readSeal(this.root)?.path(id, loose);
    if (verified)
      return verified;
    this.verify(id);
    return loose;
  }
  validateReachable(id) {
    if (hasVerifiedGraph(this, id))
      return;
    try {
      verifiedGraph(this, id);
    } catch (error) {
      if (error.code)
        throw error;
      this.reachable(id);
    }
  }
  put(bytes) {
    return withStoreActivity(this.root, () => this.putActive(bytes));
  }
  putActive(bytes) {
    const id = createHash37("sha256").update(bytes).digest("hex");
    const path = this.objectPath(id);
    if (existsSync24(path)) {
      this.get(id);
      return id;
    }
    mkdirSync31(dirname34(path), { recursive: true });
    const temp = `${path}.${randomUUID20()}.tmp`;
    writeFileSync24(temp, bytes, { mode: 384, flag: "wx" });
    try {
      try {
        linkSync13(temp, path);
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
        this.get(id);
      }
    } finally {
      unlinkSync10(temp);
    }
    return id;
  }
  putJson(value) {
    return this.put(Buffer.from(canonical2(value)));
  }
  putFile(source, expectedHash) {
    return withStoreActivity(this.root, () => this.putFileActive(source, expectedHash));
  }
  putFileActive(source, expectedHash) {
    const directory = join74(this.root, "tmp");
    mkdirSync31(directory, { recursive: true });
    const temp = join74(directory, `${randomUUID20()}.tmp`);
    const input = openSync34(source, "r");
    let output;
    try {
      const before = fstatSync15(input, { bigint: true });
      output = openSync34(temp, "wx", 384);
      const hash = createHash37("sha256");
      const buffer = Buffer.allocUnsafe(128 * 1024);
      let length;
      while ((length = readSync16(input, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, length));
        let written = 0;
        while (written < length)
          written += writeSync7(output, buffer, written, length - written);
      }
      const after = fstatSync15(input, { bigint: true });
      const current = statSync22(source, { bigint: true });
      for (const key of ["size", "mtimeNs", "ctimeNs", "ino", "dev"])
        if (before[key] !== after[key] || after[key] !== current[key])
          throw new Error("Object source changed during import");
      const id = hash.digest("hex");
      if (expectedHash && id !== expectedHash)
        throw new Error(`Corrupt object ${expectedHash}`);
      closeSync34(output);
      output = undefined;
      const target = this.objectPath(id);
      mkdirSync31(dirname34(target), { recursive: true });
      try {
        linkSync13(temp, target);
      } catch (error) {
        if (error.code !== "EEXIST")
          throw error;
        this.verify(id);
      }
      return id;
    } finally {
      closeSync34(input);
      if (output !== undefined)
        closeSync34(output);
      if (existsSync24(temp))
        unlinkSync10(temp);
    }
  }
  verify(id) {
    const descriptor = openSync34(this.objectPath(id), "r");
    try {
      const hash = createHash37("sha256");
      const buffer = Buffer.allocUnsafe(128 * 1024);
      let size = 0, length;
      while ((length = readSync16(descriptor, buffer, 0, buffer.length, null)) > 0) {
        hash.update(buffer.subarray(0, length));
        size += length;
      }
      if (hash.digest("hex") !== id)
        throw new Error(`Corrupt object ${id}`);
      return size;
    } finally {
      closeSync34(descriptor);
    }
  }
  refTransaction(operation) {
    const directory = join74(this.root, "refs");
    mkdirSync31(directory, { recursive: true });
    const db = new DatabaseSync(join74(this.root, ".ref-guard.sqlite"));
    try {
      db.exec("PRAGMA busy_timeout=30000; CREATE TABLE IF NOT EXISTS guard (id INTEGER PRIMARY KEY); BEGIN IMMEDIATE");
      try {
        const result = operation();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.close();
    }
  }
  get(id) {
    const bytes = readFileSync21(this.objectPath(id));
    const actual = createHash37("sha256").update(bytes).digest("hex");
    if (id !== actual)
      throw new Error(`Corrupt object ${id}`);
    return bytes;
  }
  json(id) {
    return JSON.parse(this.get(id).toString("utf8"));
  }
  resolve(imageOrRef) {
    if (/^[a-f0-9]{64}$/.test(imageOrRef))
      return imageOrRef;
    assertName2(imageOrRef);
    const id = readFileSync21(join74(this.root, "refs", imageOrRef), "utf8").trim();
    assertHash2(id);
    return id;
  }
  readRef(name) {
    assertName2(name);
    if (!existsSync24(join74(this.root, "refs", name)))
      return null;
    return this.resolve(name);
  }
  publish(name, id, expected) {
    return withStoreActivity(this.root, () => this.publishActive(name, id, expected));
  }
  publishActive(name, id, expected) {
    assertName2(name);
    this.validateReachable(id);
    if (id === expected && !existsSync24(join74(this.root, "refs", name + ".lock")) && this.readRef(name) === id)
      return;
    this.commitGraph(id, name, expected, () => {});
  }
  commitGraph(id, name, expected, insert) {
    return withStoreActivity(this.root, () => this.commitGraphActive(id, name, expected, insert));
  }
  commitGraphActive(id, name, expected, insert) {
    assertHash2(id);
    if (name !== undefined)
      assertName2(name);
    this.refTransaction(() => {
      if (name === undefined) {
        insert();
        return;
      }
      const directory = join74(this.root, "refs");
      const lock = join74(directory, `${name}.lock`);
      if (expected === id && !existsSync24(lock) && this.readRef(name) === id) {
        insert();
        return;
      }
      writeFileSync24(lock, JSON.stringify({
        kind: "agent-go-ref-lock",
        version: 1,
        pid: process.pid,
        processStart: ownProcessStart2 ??= processStart2(process.pid),
        createdAt: new Date().toISOString(),
        owner: randomUUID20()
      }), { flag: "wx", mode: 384 });
      const temp = join74(directory, `${name}.${randomUUID20()}.tmp`);
      try {
        if (expected !== undefined && this.readRef(name) !== expected)
          throw new Error("Ref changed concurrently");
        writeFileSync24(temp, `${id}
`, { flag: "wx", mode: 384 });
        insert();
        confirmJournalRef(this.root, id);
        renameSync18(temp, join74(directory, name));
      } finally {
        if (existsSync24(temp))
          unlinkSync10(temp);
        unlinkSync10(lock);
      }
    });
  }
  unlock(name, forceUnknown = false) {
    assertName2(name);
    return this.refTransaction(() => {
      const path = join74(this.root, "refs", `${name}.lock`);
      if (!existsSync24(path))
        return { name, removed: false, state: "absent" };
      if (/^[a-f0-9]{64}$/.test(readFileSync21(path, "utf8").trim()))
        return { name, removed: false, state: "named-ref" };
      const status = lockOwner2(path);
      if (status.state === "active")
        throw new Error("Ref lock owner is still active");
      if (status.state === "unknown" && !forceUnknown)
        throw new Error("Unknown legacy lock owner; inspect and use --force-unknown explicitly");
      unlinkSync10(path);
      return { name, removed: true, state: status.state };
    });
  }
  fsck() {
    return withStoreActivity(this.root, () => this.fsckActive());
  }
  fsckActive() {
    const errors = [];
    const locks = [];
    const refs = {};
    const temporaryRefs = [];
    const reachable = new Set;
    const refDirectory = join74(this.root, "refs");
    if (existsSync24(refDirectory))
      for (const name of readdirSync15(refDirectory)) {
        if (name.startsWith(".maintenance.sqlite"))
          continue;
        if (/\.[a-f0-9-]{36}\.tmp$/.test(name)) {
          temporaryRefs.push(name);
          continue;
        }
        const path = join74(refDirectory, name);
        if (!statSync22(path).isFile())
          continue;
        const value = readFileSync21(path, "utf8").trim();
        if (name.endsWith(".lock") && !/^[a-f0-9]{64}$/.test(value)) {
          locks.push({ name: name.slice(0, -5), ...lockOwner2(path) });
          continue;
        }
        try {
          const id = this.resolve(name);
          refs[name] = id;
          for (const object of this.reachable(id))
            reachable.add(object);
        } catch (error) {
          errors.push(`${name}: ${String(error)}`);
        }
      }
    let objects = 0, unreferenced = 0;
    const directory = join74(this.root, "objects");
    if (existsSync24(directory))
      for (const prefix of readdirSync15(directory)) {
        if (!/^[a-f0-9]{2}$/.test(prefix)) {
          errors.push(`Invalid object prefix ${prefix}`);
          continue;
        }
        for (const tail of readdirSync15(join74(directory, prefix))) {
          const id = prefix + tail;
          if (tail.endsWith(".tmp"))
            continue;
          try {
            assertHash2(id);
            this.verify(id);
            objects++;
            if (!reachable.has(id))
              unreferenced++;
          } catch (error) {
            errors.push(String(error));
          }
        }
      }
    const seal = inspectGraphSeal(this.root);
    errors.push(...seal.errors);
    return { valid: errors.length === 0, refs, objects, unreferenced, locks, temporaryRefs, seal, errors };
  }
  image(id) {
    const image = this.json(id);
    if (image.kind !== "image" || image.version !== 1 || !isHarness2(image.harness) || typeof image.cwd !== "string" || !Array.isArray(image.native) || !image.view || !Array.isArray(image.view.messages))
      throw new Error("Unsupported image format");
    validateHiddenUserRows(image.view);
    return image;
  }
  reachable(root) {
    const seen = new Set;
    const visit = (id, type, ancestry) => {
      assertHash2(id);
      if (ancestry.has(id))
        throw new Error("Cyclic image graph");
      if (seen.has(`${type}:${id}`))
        return;
      const next = new Set(ancestry).add(id);
      this.verify(id);
      seen.add(`${type}:${id}`);
      if (type === "image") {
        const image = this.image(id);
        visit(image.workspace, "tree", next);
        if (image.artifacts)
          visit(image.artifacts, "tree", next);
        if (image.resources)
          visit(image.resources, "tree", next);
        if (image.git)
          visit(image.git, "tree", next);
        if (image.policy)
          visit(image.policy, "blob", next);
        for (const chunk of image.native)
          visit(chunk, "blob", next);
        visit(image.view.header, "blob", next);
        visit(image.view.model, "blob", next);
        for (const message of image.view.messages)
          visit(message, "blob", next);
        if (image.parent)
          visit(image.parent, "image", next);
      } else if (type === "tree") {
        const tree = this.json(id);
        if (tree.kind !== "tree" || !Array.isArray(tree.entries))
          throw new Error("Invalid tree");
        const names = new Set;
        for (const entry of tree.entries) {
          assertName2(entry.name);
          if (names.has(entry.name))
            throw new Error("Duplicate tree entry");
          names.add(entry.name);
          if (entry.kind === "link") {
            if (typeof entry.target !== "string")
              throw new Error("Invalid symbolic link");
          } else if (entry.kind === "file" || entry.kind === "tree") {
            if (!entry.id)
              throw new Error("Missing tree object");
            visit(entry.id, entry.kind, next);
          } else
            throw new Error("Unknown tree entry kind");
        }
      } else if (type === "file") {
        const file = this.json(id);
        if (file.kind !== "file" || !Array.isArray(file.chunks) || !Number.isInteger(file.mode) || file.mode < 0 || file.mode > 511)
          throw new Error("Invalid file");
        for (const chunk of file.chunks)
          visit(chunk, "blob", next);
      }
    };
    visit(root, "image", new Set);
    return new Set([...seen].map((value) => value.slice(value.indexOf(":") + 1)));
  }
}
function sync2(source, target, imageOrRef, ref) {
  return withStoreActivity(source.root, () => withStoreActivity(target.root, () => syncActive2(source, target, imageOrRef, ref)));
}
function syncActive2(source, target, imageOrRef, ref) {
  const expected = ref ? target.readRef(ref) : undefined;
  const id = source.resolve(imageOrRef);
  let graph;
  try {
    graph = verifiedGraph(source, id);
  } catch (error) {
    if (error.code)
      throw error;
    const all = source.reachable(id);
    let transferredObjects = 0, transferredBytes = 0;
    for (const object of all) {
      if (existsSync24(target.objectPath(object))) {
        target.verify(object);
        continue;
      }
      const path = source.objectPath(object);
      target.putFile(path, object);
      transferredObjects++;
      transferredBytes += statSync22(path).size;
    }
    target.reachable(id);
    if (ref)
      target.publish(ref, id, expected);
    return { image: id, transferredObjects, transferredBytes, reachableObjects: all.size };
  }
  const base = expected && hasVerifiedGraph(target, expected) && hasVerifiedGraph(source, expected) ? expected : undefined;
  let transferredObjects = 0, transferredBytes = 0;
  for (const object of graph.ids(base)) {
    if (existsSync24(target.objectPath(object))) {
      target.verify(object);
      continue;
    }
    const path = source.verifiedPath(object);
    target.putFile(path, object);
    transferredObjects++;
    transferredBytes += statSync22(path).size;
  }
  const admitted = verifiedGraph(target, id);
  if (ref)
    target.commitGraph(id, ref, expected, () => {
      if (!hasVerifiedGraph(target, id))
        throw new Error("Verified graph changed before publication");
    });
  return { image: id, transferredObjects, transferredBytes, reachableObjects: admitted.size };
}

// src/image.ts
import { createHash as createHash38, randomUUID as randomUUID21 } from "node:crypto";
import { lstatSync as lstatSync28, realpathSync as realpathSync29, rmdirSync as rmdirSync4, chmodSync as chmodSync8, closeSync as closeSync35, existsSync as existsSync25, mkdirSync as mkdirSync32, mkdtempSync as mkdtempSync16, openSync as openSync35, readFileSync as readFileSync22, renameSync as renameSync19, rmSync as rmSync25, writeFileSync as writeFileSync25 } from "node:fs";
import { homedir as homedir19, tmpdir as tmpdir12 } from "node:os";
import { dirname as dirname35, isAbsolute as isAbsolute12, join as join75, resolve as resolve36 } from "node:path";
function save2(store, options) {
  if (options.harness === "codex" || options.harness === "claude")
    isolatedCodexDestination(store.root, options.harness === "codex" ? "Codex" : "Claude");
  const workspace = resolve36(options.workspace);
  if (inside(workspace, store.root))
    throw new Error("Image store must be outside captured workspace");
  if (options.resources && inside(resolve36(options.resources), store.root))
    throw new Error("Store must be outside resources");
  const observedMs = Date.now();
  const initial = stamp(options.session);
  const adapter = getHarnessAdapter(options.harness);
  const receipt = adapter.captureFiles === "single-log" && options.ref && !options.activeCaller && options.statCache !== false && !options.runtime && !options.view ? new SessionCheckpoint(store, options, initial) : undefined;
  let count;
  let reused;
  let contentDigest;
  const result = savePrepared2(store, options, (expected) => {
    const cached = receipt?.read(expected);
    if (cached) {
      reused = expected;
      count = cached.redactions;
      return cached;
    }
    contentDigest = receipt?.racyDigest(observedMs);
    const spool = captureSessionSpool(options.harness, options.runtime, options.session, options.leaf, options.activeCaller);
    try {
      let header = JSON.parse(readFileSync22(spool.headerPath, "utf8"));
      const retainedHeader = adapter.nativeHeader?.(header, workspace);
      let messages = rowsFromFile(spool.messagesPath);
      if (!options.view && spool.messagePositionsPath)
        messages = applyMessagePositions(messages, rowsFromFile(spool.messagePositionsPath));
      if (options.view) {
        const headerPath = join75(spool.directory, "override-header.json");
        const messagesPath = join75(spool.directory, "override-messages.jsonl");
        spoolContextFile(options.view, headerPath, messagesPath);
        header = JSON.parse(readFileSync22(headerPath, "utf8"));
        messages = rowsFromFile(messagesPath);
        Object.assign(header, retainedHeader);
      }
      if (!options.activeCaller)
        assertStamp(options.session, spool.sourceStamp);
      const plane = writeSessionPlane2(store, {
        ...spool,
        native: rowsFromFile(spool.nativePath),
        header,
        messages,
        model: JSON.parse(readFileSync22(spool.modelPath, "utf8"))
      }, options);
      if (spool.artifactsPath) {
        const report = { count: 0, excluded: [] };
        plane.artifacts = snapshotTree(store, spool.artifactsPath, report, "resources");
        plane.artifactExclusions = report.excluded.map((path) => "artifacts/" + path);
        plane.redactions += report.count;
      }
      count = plane.redactions;
      return plane;
    } finally {
      rmSync25(spool.directory, { recursive: true, force: true });
    }
  }, () => {
    if (!options.activeCaller)
      assertStamp(options.session, initial);
    if (contentDigest && receipt?.racyDigest(observedMs) !== contentDigest)
      throw new Error("Session changed during capture");
    options.verifySelection?.();
  });
  if (receipt && count !== undefined && result.image !== reused) {
    try {
      receipt.remember(result.image, count, observedMs, contentDigest);
    } catch {}
  }
  return { ...result, sessionCache: reused ? "hit" : receipt ? "miss" : "off" };
}
function savePrepared2(store, options, prepare, verify) {
  return withStoreActivity(store.root, () => withSourceStatCache(store, options.statCache === false ? "off" : "save", (cache) => savePreparedActive2(store, options, cache, prepare, verify)));
}
function savePolicy2(store, manifest, previous) {
  const bytes = Buffer.from(canonical(manifest));
  const current = createHash38("sha256").update(bytes).digest("hex");
  if (previous?.policy === current)
    return previous.policy;
  if (previous?.policy) {
    const old = store.json(previous.policy);
    if (old.entries.length === manifest.entries.length) {
      const entries = manifest.entries.map((entry, index) => ({
        ...entry,
        physicalBytes: old.entries[index].physicalBytes
      }));
      const digest = createHash38("sha256").update(canonical({ ...manifest, entries })).digest("hex");
      if (digest === previous.policy)
        return previous.policy;
    }
  }
  return store.put(bytes);
}
function savePreparedActive2(store, options, cache, prepare, verify) {
  const cwd = resolve36(options.workspace);
  const alias = options.workspaceAlias;
  const verifyAlias = () => {
    if (alias !== undefined && (!isAbsolute12(alias) || realpathSync29(alias) !== realpathSync29(cwd)))
      throw new Error("Native session cwd alias does not resolve to the captured workspace");
  };
  verifyAlias();
  const externalServices = captureExternalServices(cwd);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  if (inside(cwd, store.root))
    throw new Error("Image store must be outside captured workspace");
  if (options.resources && inside(resolve36(options.resources), store.root))
    throw new Error("Store must be outside resources");
  const report = {
    count: 0,
    excluded: [],
    includeEphemeral: options.includeEphemeral,
    strictSymlinks: options.strictSymlinks
  };
  const plane = prepare(expected);
  report.count += plane.redactions;
  if (plane.artifactExclusions)
    report.excluded.push(...plane.artifactExclusions);
  const mode = options.workspaceMode ?? "full";
  const include = workspaceFilter(mode, options.include);
  if (options.localHandoff && mode !== "none")
    throw new Error("An in-place handoff requires workspace mode none");
  let layout = null;
  let canSelectProjectSkills = true;
  if (!options.localHandoff) {
    try {
      layout = workspaceGit(cwd);
    } catch (error) {
      if (mode !== "none")
        throw error;
      canSelectProjectSkills = false;
      plane.notes.push("Session captured without project skills because Git could not verify workspace exclusions.");
    }
  }
  const checkpoint = options.ref && mode === "full" && !options.strictSymlinks && !options.includeEphemeral && options.statCache !== false && !cache.stats.unavailable ? WorkspaceCheckpoint.observe(store, cwd, layout, options.ref, expected) : undefined;
  const reused = checkpoint?.read(expected, cache);
  if (!reused)
    cache.witness = checkpoint?.witness;
  const startWorkspace = capturedTotals(cache.stats);
  const workspaceId = mode === "none" ? store.putJson({ kind: "tree", entries: [] }) : reused?.patch?.id ?? reused?.image.workspace ?? snapshotTree(store, cwd, report, "workspace", mode === "full" ? undefined : include, cache, layout, checkpoint?.gitInventory);
  if (reused) {
    report.count += reused.workspace.count + (reused.patch?.redactions ?? 0);
    for (const path of reused.workspaceExcluded)
      report.excluded.push(path);
    cache.stats.hits += reused.workspace.files - (reused.patch?.files ?? 0);
    if (reused.patch) {
      cache.stats.patchedFiles = reused.patch.files;
      cache.stats.misses += reused.patch.files;
    }
    cache.stats.sourceBytesReused += reused.workspace.bytes - (reused.patch?.bytes ?? 0);
    cache.stats.sourceLogicalBytes += reused.workspace.bytes;
  }
  const workspaceCounts = {
    ...totalDifference(startWorkspace, capturedTotals(cache.stats)),
    count: report.count - plane.redactions,
    excluded: report.excluded.length
  };
  cache.witness = undefined;
  const resourcePath = options.resources ? resolve36(options.resources) : undefined;
  let resourcesId;
  if (options.localHandoff) {
    const admitted = (path) => skillsOnly(path) || path === "AGENTS.md" || path === "CLAUDE.md";
    const metadata = snapshotTree(store, cwd, report, "workspace", admitted, cache, null, undefined, (prefix) => metadataChildren(prefix, resourcePath === cwd));
    const extra = resourcePath && resourcePath !== cwd ? snapshotTree(store, resourcePath, report, "resources", admitted, cache, null, undefined, (prefix) => metadataChildren(prefix, true)) : resourcePath === cwd ? metadata : undefined;
    resourcesId = skillResources(store, metadata, extra, true);
  } else {
    resourcesId = resourcePath ? snapshotTree(store, resourcePath, report, "resources", mode === "full" ? undefined : skillsOnly, cache) : undefined;
    if (mode === "none" && canSelectProjectSkills) {
      const projectSkills = snapshotTree(store, cwd, report, "workspace", skillsOnly, cache, layout);
      resourcesId = skillResources(store, projectSkills, resourcesId);
    }
  }
  const startGit = capturedTotals(cache.stats), beforeGitRedactions = report.count, beforeGitExcluded = report.excluded.length;
  if (!reused)
    cache.witness = checkpoint?.witness;
  const git = reused ? reused.image.git : mode === "full" ? snapshotGit(store, cwd, report, cache, layout) : undefined;
  if (reused) {
    report.count += reused.git.count;
    for (const path of reused.gitExcluded)
      report.excluded.push(path);
    cache.stats.hits += reused.git.files;
    cache.stats.sourceBytesReused += reused.git.bytes;
    cache.stats.sourceLogicalBytes += reused.git.bytes;
  }
  const gitCounts = {
    ...totalDifference(startGit, capturedTotals(cache.stats)),
    count: report.count - beforeGitRedactions,
    excluded: report.excluded.length - beforeGitExcluded
  };
  verify();
  verifyAlias();
  const previous = expected && mode === "full" ? reused?.image ?? store.image(expected) : undefined;
  const policy = reused ? reused.image.policy : report.policyManifest ? savePolicy2(store, report.policyManifest, previous?.cwd === cwd ? previous : undefined) : undefined;
  const parent = options.parent && (mode === "full" || options.localHandoff) ? store.resolve(options.parent) : mode === "full" ? expected : undefined;
  const image = {
    ...externalServices?.length ? { externalServices } : {},
    kind: "image",
    version: 1,
    platform: { os: process.platform, arch: process.arch },
    harness: plane.harness,
    harnessVersion: plane.harnessVersion,
    cwd,
    ...resourcesId ? { resourceRoot: mode !== "full" && (!resourcePath || resourcePath === cwd) ? "/agent-go/resources" : resourcePath, resources: resourcesId } : {},
    ...mode !== "full" ? { workspaceMode: mode } : {},
    ...plane.nativeExtensions ? { nativeExtensions: plane.nativeExtensions } : {},
    ...plane.artifacts ? { artifacts: plane.artifacts } : {},
    workspace: workspaceId,
    native: plane.native,
    ...git ? { git } : {},
    ...policy ? { policy } : {},
    view: plane.view,
    ...parent ? { parent } : {},
    redactions: { count: report.count, excluded: report.excluded, ...report.skippedExternalSymlinks?.length ? { skippedExternalSymlinks: report.skippedExternalSymlinks } : {} },
    notes: plane.notes,
    ...plane.leafId ? { leafId: plane.leafId } : {}
  };
  let id;
  if (expected && previous) {
    const contentOnly = (value) => canonical({ ...value, parent: undefined, branch: undefined });
    if (contentOnly(previous) === contentOnly(image))
      id = expected;
  }
  if (id && options.parent && image.parent && image.parent !== expected)
    store.validateReachable(image.parent);
  id ??= store.putJson(image);
  if (options.ref)
    store.publish(options.ref, id, expected);
  else if (options.localHandoff)
    store.reachable(id);
  else
    store.validateReachable(id);
  if (checkpoint && !cache.stats.unavailable && (!reused || id !== expected)) {
    try {
      checkpoint.remember(id, workspaceCounts, gitCounts);
    } catch {}
  }
  const workspaceCache = reused && !reused.patch ? "hit" : checkpoint ? "miss" : "off";
  return { image: id, report: image.redactions, notes: image.notes, statCache: cache.stats, workspaceCache };
}
function writeSessionPlane2(store, capture, options) {
  const cwd = resolve36(options.workspace), alias = options.workspaceAlias;
  let redactions = 0;
  const native = [];
  const target = 1024 * 1024;
  let segment;
  let records = 0;
  let bytes = 0;
  const flush = () => {
    if (segment && bytes)
      native.push(store.put(segment.subarray(0, bytes)));
    records = 0;
    bytes = 0;
  };
  function scrub(value) {
    const result = scrubJson(value);
    redactions += result.count;
    return result.value;
  }
  const sanitizedRows = capture.harness === "claude" ? rewriteClaudeArchive(capture.native, (r) => scrub(r)) : function* () {
    for (const row of capture.native)
      yield scrub(row);
  }();
  let relatedDesktopRoots = [];
  for (const row of sanitizedRows) {
    if (capture.harness === "codex" && !native.length && !records && row && typeof row === "object" && !Array.isArray(row) && row.type === "session_meta") {
      const declared = row.payload.runtime_workspace_roots;
      if (Array.isArray(declared) && declared.length) {
        const roots = worktreeRoots(cwd);
        relatedDesktopRoots = declared.filter((path) => typeof path === "string" && path !== cwd && roots.has(canonicalDirectory(path) ?? ""));
      }
    }
    const line = JSON.stringify(row) + `
`;
    const length = Buffer.byteLength(line);
    if (records >= 64 || bytes + length > target)
      flush();
    if (length > target) {
      const directory = mkdtempSync16(join75(tmpdir12(), "agent-go-segments-"));
      try {
        const path = join75(directory, "segment.jsonl");
        const fd = openSync35(path, "wx", 384);
        try {
          for (let start = 0;start < line.length; ) {
            let end = Math.min(start + 32 * 1024, line.length);
            const last = line.charCodeAt(end - 1);
            if (end < line.length && last >= 55296 && last <= 56319)
              end--;
            writeAll(fd, line.slice(start, end));
            start = end;
          }
        } finally {
          closeSync35(fd);
        }
        native.push(store.putFile(path));
      } finally {
        rmSync25(directory, { recursive: true, force: true });
      }
    } else {
      segment ??= Buffer.allocUnsafe(target);
      bytes += segment.write(line, bytes, length, "utf8");
      records++;
    }
  }
  flush();
  const sourceEnvironment = capture.header.agentGoEnvironment;
  const environment = sourceEnvironment && typeof sourceEnvironment === "object" && !Array.isArray(sourceEnvironment) ? { ...sourceEnvironment } : { version: 1, home: homedir19() };
  delete environment.relatedDesktopRoots;
  if (relatedDesktopRoots.length)
    environment.relatedDesktopRoots = relatedDesktopRoots;
  delete environment.workspaceAlias;
  if (alias !== undefined && alias !== cwd)
    environment.workspaceAlias = alias;
  const cleanHeader = scrubJson({ ...capture.header, agentGoEnvironment: environment });
  redactions += cleanHeader.count;
  const cleanModel = scrubJson(capture.model);
  redactions += cleanModel.count;
  const putView = (value) => store.put(Buffer.from(JSON.stringify(value)));
  const viewMessages = [];
  const hiddenUserRows = [];
  const summaryRows = [];
  const provenance = new ToolProvenanceCollector(capture.harness, cleanHeader.value);
  for (const message of capture.messages) {
    let input = message;
    if (input && typeof input === "object" && !Array.isArray(input) && input.role === "user" && (input.capsuleHostContext === true || input.capsuleCompactionContext === true)) {
      (input.capsuleCompactionContext === true ? summaryRows : hiddenUserRows).push(viewMessages.length);
      const { capsuleHostContext, capsuleCompactionContext, ...wire } = input;
      input = wire;
    }
    const clean = scrubJson(input);
    redactions += clean.count;
    provenance.visit(clean.value);
    viewMessages.push(putView(clean.value));
  }
  const header = cleanHeader.value;
  const dialect = provenance.finish(header.agentGoToolDialect);
  if (dialect !== undefined)
    header.agentGoToolDialect = dialect;
  return {
    harness: capture.harness,
    harnessVersion: capture.harnessVersion,
    notes: capture.notes,
    leafId: capture.leafId,
    ...capture.nativeExtensions ? { nativeExtensions: capture.nativeExtensions } : {},
    native,
    view: {
      header: putView(cleanHeader.value),
      messages: viewMessages,
      ...hiddenUserRows.length ? { hiddenUserRows } : {},
      ...summaryRows.length ? { summaryRows } : {},
      model: putView(cleanModel.value)
    },
    redactions
  };
}
function fork2(store, imageOrRef, ref) {
  return withStoreActivity(store.root, () => forkActive2(store, imageOrRef, ref));
}
function forkActive2(store, imageOrRef, ref) {
  const expected = ref ? store.readRef(ref) : undefined;
  const parent = store.resolve(imageOrRef);
  store.reachable(parent);
  const image = store.image(parent);
  const branch = randomUUID21();
  const id = store.putJson({ ...image, parent, branch });
  if (ref)
    store.publish(ref, id, expected);
  return { image: id, branch, parent };
}
function load2(store, imageOrRef, destination, target, options = {}) {
  requireReceiver2(target ?? store.image(store.resolve(imageOrRef)).harness);
  return withStoreActivity(store.root, () => loadActive2(store, imageOrRef, destination, target, options));
}
function loadActive2(store, imageOrRef, destination, target, options = {}) {
  const id = store.resolve(imageOrRef);
  store.reachable(id);
  const image = store.image(id);
  const into = resolve36(destination);
  if (existsSync25(into))
    throw new Error("Destination already exists");
  const harness = target ?? image.harness;
  const receiver = getReceiver(harness);
  if (harness === "codex" || harness === "claude") {
    const host = harness === "codex" ? "Codex" : "Claude";
    isolatedCodexDestination(into, host);
    if (options.attach)
      isolatedCodexDestination(options.attach, host);
  }
  const attached = options.attach ? attachRoot(options.attach, into, store.root) : undefined;
  if (!attached && options.onConflict)
    throw new Error("--on-conflict requires --attach");
  const desktop = options.desktop;
  const cwd = attached ?? desktop?.cwd ?? join75(into, "workspace");
  const resourceRoot = image.resourceRoot === image.cwd ? cwd : join75(into, "resources");
  const mappings = [[image.cwd, cwd]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd)
    mappings.push([image.resourceRoot, resourceRoot]);
  const sourceHead = store.json(image.view.header);
  const environment = sourceHead.agentGoEnvironment;
  if (environment?.version === 1 && environment.workspaceAlias !== undefined) {
    const alias = environment.workspaceAlias;
    if (typeof alias !== "string" || !isAbsolute12(alias) || dirname35(alias) === alias)
      throw new Error("Invalid workspace alias in captured environment");
    if (alias !== image.cwd)
      mappings.push([alias, cwd]);
  }
  if (image.harness === "codex" && harness === "codex" && typeof sourceHead.agentGoCodexHome === "string") {
    mappings.push([sourceHead.agentGoCodexHome, desktop?.home ?? join75(into, "state", "codex")]);
  }
  const claude = sourceHead.agentGoClaude;
  if (image.harness === "claude" && harness === "claude" && typeof claude?.config === "string" && isAbsolute12(claude.config) && dirname35(claude.config) !== claude.config)
    mappings.push([claude.config, desktop?.home ?? join75(into, "state", "claude")]);
  const head = relocate(sourceHead, mappings);
  const sourceHome = environment?.version === 1 && typeof environment.home === "string" ? environment.home : undefined;
  const crossHarness = harness !== image.harness;
  const hiddenRows = new Set(crossHarness ? image.view.hiddenUserRows : []);
  const summaries = new Set(crossHarness ? image.view.summaryRows : []);
  function* storedMessages() {
    for (const [index, id] of image.view.messages.entries()) {
      const message = store.json(id);
      if (hiddenRows.has(index)) {
        if (message.role !== "user")
          throw new Error("Hidden view position is not a user message");
        continue;
      }
      const relocated = relocate(message, mappings);
      if (summaries.has(index)) {
        if (message.role !== "user")
          throw new Error("Summary view position is not a user message");
        relocated.capsuleCompactionContext = true;
      }
      yield relocated;
    }
  }
  const model = store.json(image.view.model);
  const platform = platformTransition(image.platform);
  const changes = platform.notice ? [platform.notice] : [];
  let declaredDesktopCwd;
  const nativeRows = function* () {
    const chunks = function* () {
      for (const chunk of image.native)
        yield* verifiedObjectBuffers(store.objectPath(chunk), chunk);
    };
    if (image.harness === "claude") {
      yield* rewriteClaudeArchive(jsonLines(chunks()), (r) => relocate(r, mappings));
      return;
    }
    let first = true;
    for (const row of jsonLines(chunks(), image.harness === "codex" ? undefined : Infinity)) {
      if (image.harness === "codex") {
        const payload = validateCodexRow(row, first);
        if (first && payload.cwd !== image.cwd && Array.isArray(payload.runtime_workspace_roots) && payload.runtime_workspace_roots.includes(image.cwd) && typeof payload.cwd === "string")
          declaredDesktopCwd = payload.cwd;
        if (harness === "codex" && (first || row.type === "turn_context") && Array.isArray(payload.runtime_workspace_roots) && Array.isArray(environment?.relatedDesktopRoots)) {
          const related = new Set(environment.relatedDesktopRoots);
          payload.runtime_workspace_roots = [...new Set(payload.runtime_workspace_roots.map((path) => related.has(path) ? image.cwd : path))];
        }
        if (harness === "codex" && declaredDesktopCwd && payload.cwd === declaredDesktopCwd && (first || row.type === "turn_context"))
          payload.cwd = image.cwd;
      }
      first = false;
      yield relocate(row, mappings);
    }
  };
  const claudeDisplay = crossHarness && image.harness === "claude" ? claudeVisibility(nativeRows, storedMessages, sourceHead) : undefined;
  const messages = () => {
    const rows = storedMessages();
    if (!crossHarness)
      return rows;
    return desktopMessages(claudeDisplay ? claudeDisplay(rows) : rows);
  };
  const probe = nativeRows();
  let nativeHeader;
  try {
    const first = probe.next();
    if (first.done)
      throw new Error("Image has no native session header");
    nativeHeader = first.value;
  } finally {
    probe.return(undefined);
  }
  const sourceId = getHarnessAdapter(image.harness).sourceId(nativeHeader, sourceHead);
  const requestedId = desktop?.sessionId ?? (attached ? randomUUID21() : image.branch ?? sourceId);
  const sessionId = receiver.useId(requestedId);
  const state = !crossHarness ? undefined : image.harness === "claude" ? claudeTodoState(messages(), nativeRows) : foldMigrationState(nativeRows, image.harness, image.leafId);
  const handoff = crossHarness ? {
    version: 1,
    sourceHarness: image.harness,
    targetHarness: harness,
    workspace: cwd,
    rewriteBuiltins: options.rewriteBuiltins !== false,
    availableTargetTools: targetBuiltinTools(harness, options.availableTargetTools),
    toolMap: [],
    unavailableMedia: [],
    state,
    platformNotice: platform.notice
  } : undefined;
  if (desktop && handoff && harness === "dsh") {
    handoff.sourceModel = String(model.modelId ?? model.model ?? "unspecified");
    changes.push("DSH Desktop selects its configured receiver model during native registration.");
  }
  const provenance = head.agentGoToolDialect;
  if (provenance && (provenance.version !== 1 || provenance.harness !== image.harness))
    throw new Error("Invalid captured tool dialect provenance");
  const sourceBuiltinTools = Array.isArray(provenance?.builtins) ? provenance.builtins.map(String) : undefined;
  const sourceCustomTools = Array.isArray(provenance?.custom) ? provenance.custom.map(String) : undefined;
  if (crossHarness && !provenance)
    changes.push("Source tool dialect inferred from the pinned harness and each historical argument schema.");
  const restoredRows = function* () {
    if (harness !== image.harness) {
      yield* convertSessionRows(head, messages(), model, harness, cwd, sessionId, changes, {
        ...options,
        desktopImportTime: desktop?.timestamp,
        sourceHarness: image.harness,
        sourceBuiltinTools,
        sourceCustomTools,
        sourceToolProvenance: typeof provenance?.provenance === "string" ? provenance.provenance : undefined,
        sourceArchive: "source-native.jsonl",
        sourceCwd: image.cwd,
        sourceHome,
        pathMappings: mappings,
        state,
        handoff
      });
      return;
    }
    if (harness === "claude") {
      for (const row of nativeRows())
        yield { ...row, sessionId };
      return;
    }
    let first = true;
    let leafFound = false;
    for (const row of nativeRows()) {
      if (first) {
        if (harness === "codex") {
          const metadata = row.payload;
          if (metadata.id !== sessionId)
            metadata.forked_from_id = String(metadata.id);
          metadata.id = sessionId;
          if (metadata.session_id === sourceId)
            metadata.session_id = sessionId;
        } else
          row.id = sessionId;
        first = false;
      } else if (row.id === image.leafId)
        leafFound = true;
      yield row;
    }
    if (image.harness === "pi" && image.leafId) {
      if (!leafFound)
        throw new Error("Image leaf does not exist in native history");
      yield {
        type: "custom",
        id: `agenti-leaf-${id.slice(0, 24)}`,
        parentId: image.leafId,
        timestamp: "2000-01-01T00:00:00.000Z",
        customType: "agenti/selected-leaf",
        data: { leafId: image.leafId }
      };
    }
  };
  const sessionRelative = receiver.sessionPath({ cwd, sessionId, timestamp: nativeHeader.payload?.timestamp ?? nativeHeader.timestamp ?? nativeHeader.createdAt });
  const sessionPath = join75(into, sessionRelative);
  const sourceVersion = image.harness === "codex" ? nativeHeader.payload.cli_version : image.harness === "claude" ? image.harnessVersion : undefined;
  const readerVersion = sourceVersion === undefined ? image.harnessVersion : undefined;
  const structuralProducer = image.harness === "claude" ? claude?.structuralProducer : undefined;
  const version = versionTier(image.harness, structuralProducer ?? sourceVersion ?? readerVersion);
  const extensions = image.nativeExtensions;
  const transcriptOnly = image.harness === "claude" && claude?.viewSource === "transcript-only";
  const compatibility = {
    ...transcriptOnly ? { viewSource: "transcript-only" } : {},
    tier: extensions?.length || transcriptOnly ? "compatible-structural" : version,
    harness: image.harness,
    sourceVersion,
    ...readerVersion ? { readerVersion } : {},
    ...structuralProducer ? { structuralProducer } : {},
    verifiedVersion: verifiedVersions[image.harness],
    nativeExtensions: "retained",
    validation: "structural",
    ...extensions?.length ? { features: extensions } : {}
  };
  const recovery = {
    image: id,
    directory: into,
    harness,
    platform,
    workspace: cwd,
    ...compatibility.tier !== "unsupported" ? { compatibility } : {},
    ...compatibility.tier === "compatible-structural" ? { compatibilityWarning: compatibility } : {},
    ...image.artifacts ? { artifacts: join75(into, "artifacts") } : {},
    activatedResources: [],
    attachReceipt: undefined,
    resources: image.resources ? resourceRoot : undefined,
    ...image.externalServices?.length ? { externalServices: image.externalServices } : {},
    ...harness === "claude" ? { claudeHome: desktop?.home ?? join75(into, "state", "claude"), resumeArgv: ["claude", "--resume", sessionId] } : {},
    ...harness === "codex" ? { codexHome: desktop?.home ?? join75(into, "state", "codex"), resumeArgv: ["codex", "resume", sessionId] } : {},
    session: sessionPath,
    sessionId,
    model,
    mappings,
    changes,
    redactions: image.redactions,
    notes: image.notes,
    ...handoff ? { handoff, source: {
      harness: image.harness,
      image: id,
      store: store.root,
      cwd: image.cwd,
      archive: join75(into, "source-native.jsonl"),
      ...image.leafId ? { selectedLeaf: image.leafId } : {}
    } } : {},
    ...image.policy ? { policyManifest: "policy-manifest.json", policyHash: image.policy } : {}
  };
  mkdirSync32(dirname35(into), { recursive: true });
  const staging = join75(dirname35(into), `.agenti-${randomUUID21()}`);
  mkdirSync32(staging, { mode: 448 });
  const directoryModes = [];
  let applyingModes = false;
  let installed;
  let published = false, activationPending = false;
  let reservation;
  try {
    const importedResource = (path) => path === "AGENTS.md" || path === "CLAUDE.md" || skillsOnly(path) && (!path.startsWith("skills/") || image.resourceRoot === image.cwd);
    if (!desktop?.keepWorkspace)
      restoreTree(store, image.workspace, join75(staging, "workspace"), image.workflow || attached ? mappings : [], directoryModes, attached && !image.workflow ? importedResource : undefined);
    if (!desktop?.keepWorkspace && !attached && image.git)
      restoreTree(store, image.git, join75(staging, "workspace/.git"), mappings, directoryModes);
    if (image.artifacts)
      restoreTree(store, image.artifacts, join75(staging, "artifacts"), [], directoryModes);
    if (image.resources && image.resourceRoot !== image.cwd)
      restoreTree(store, image.resources, join75(staging, "resources"), mappings, directoryModes);
    if (!desktop?.keepWorkspace)
      recovery.activatedResources = bootstrapResources(image.resources ? join75(staging, image.resourceRoot === image.cwd ? "workspace" : "resources") : undefined, join75(staging, "workspace"), harness, attached, image.harness);
    if (crossHarness) {
      const archive = openSync35(join75(staging, "source-native.jsonl"), "wx", 384);
      try {
        for (const object of image.native)
          for (const bytes of verifiedObjectBuffers(store.objectPath(object), object))
            writeAll(archive, bytes);
      } finally {
        closeSync35(archive);
      }
    }
    const stagedSession = join75(staging, sessionRelative);
    mkdirSync32(dirname35(stagedSession), { recursive: true });
    const rows = harness === "codex" && desktop ? codexReceiverRows(restoredRows(), desktop.home, changes) : restoredRows();
    const receiverContext = (platform.notice || state?.todos?.length) && (harness !== "claude" || crossHarness);
    writeJsonRows(stagedSession, receiverContext ? appendPlatformNotice(rows, platform.notice, harness, id, state?.todos) : rows);
    const view = openSync35(join75(staging, "view.json"), "wx", 384);
    try {
      const prefix = JSON.stringify(head);
      writeAll(view, prefix.slice(0, -1) + (Object.keys(head).length ? "," : "") + '"messages":[');
      let first = true;
      for (const message of messages()) {
        options.onViewMessage?.(message);
        if (!first)
          writeAll(view, ",");
        writeAll(view, JSON.stringify(message));
        first = false;
      }
      writeAll(view, `]}
`);
    } finally {
      closeSync35(view);
    }
    if (image.policy) {
      const manifest = validatePolicyManifest(store.json(image.policy));
      for (const entry of manifest.entries)
        if (entry.action === "reference")
          verifyReference(desktop?.keepWorkspace ? cwd : join75(staging, "workspace"), entry);
      writeFileSync25(join75(staging, "policy-manifest.json"), JSON.stringify(manifest, null, 2) + `
`, { mode: 384, flag: "wx" });
    }
    if (attached) {
      installed = overlay(staging, attached, into, options.onConflict ?? "fail", recovery.activatedResources, new Map(directoryModes));
      recovery.attachReceipt = installed.receipt;
    }
    writeFileSync25(join75(staging, "recovery.json"), `${JSON.stringify(recovery, null, 2)}
`, { mode: 384, flag: "wx" });
    if (existsSync25(into))
      throw new Error("Destination appeared during restore");
    applyingModes = true;
    for (const [path, mode] of [...directoryModes].reverse())
      if (!attached || !inside(join75(staging, "workspace"), path))
        chmodSync8(path, mode);
    mkdirSync32(into, { mode: 448 });
    reservation = lstatSync28(into);
    renameSync19(staging, into);
    reservation = undefined;
    published = true;
    if (installed) {
      rmSync25(join75(into, "workspace"), { recursive: true, force: true });
      const state = installed;
      if (options.onAttachRollback) {
        let settled = false;
        const commit = () => {
          if (!settled) {
            settled = true;
            state.release();
          }
        };
        options.onAttachRollback(() => {
          if (settled)
            return;
          try {
            state.rollback(true);
            rmSync25(into, { recursive: true, force: true });
          } finally {
            commit();
          }
        }, commit);
        activationPending = true;
      }
    }
  } catch (error) {
    if (reservation) {
      const found = lstatSync28(into, { throwIfNoEntry: false });
      if (found?.dev === reservation.dev && found.ino === reservation.ino)
        rmdirSync4(into);
    }
    installed?.rollback(published);
    if (published)
      rmSync25(into, { recursive: true, force: true });
    if (!published && applyingModes)
      for (const [path] of directoryModes)
        chmodSync8(path, 448);
    rmSync25(staging, { recursive: true, force: true });
    throw error;
  } finally {
    if (!activationPending)
      installed?.release();
  }
  return recovery;
}

// src/paths.ts
function scrubText3(text) {
  const start = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi;
  const ending = /-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----/gi;
  let count = 0, cursor = 0, clean = "";
  for (let match = start.exec(text);match; match = start.exec(text)) {
    let end = match.index + match[0].length;
    if (match[0].startsWith("-----")) {
      if (quotedPemMarker(text, match.index, match[0].length))
        continue;
      ending.lastIndex = end;
      const last = ending.exec(text);
      if (!last)
        throw new Error("Unterminated private key cannot be safely captured");
      end = last.index + last[0].length;
    }
    clean += text.slice(cursor, match.index) + "[REDACTED]";
    count++;
    cursor = end;
    start.lastIndex = end;
  }
  return { text: clean + text.slice(cursor), count };
}

// src/gc.ts
import { readFileSync as readFileSync23, lstatSync as lstatSync29, mkdirSync as mkdirSync33, readdirSync as readdirSync16, rmSync as rmSync26, unlinkSync as unlinkSync11, writeFileSync as writeFileSync26 } from "node:fs";
import { join as join76 } from "node:path";
var uploadTTL2 = 60 * 60 * 1000;
var pinTTL2 = 10 * 60 * 1000;
function children2(directory) {
  try {
    if (!lstatSync29(directory).isDirectory())
      throw new Error("Invalid store directory");
  } catch (error) {
    if (error.code === "ENOENT")
      return [];
    throw error;
  }
  return readdirSync16(directory);
}
function collectStore2(store, options = {}) {
  return withExclusiveMaintenance(store.root, () => {
    const now = Date.now(), reachable = new Set, activeUploads = new Set;
    const expired = [], garbage = [], incoming = [];
    for (const ref of children2(join76(store.root, "refs"))) {
      const path = join76(store.root, "refs", ref);
      if (!lstatSync29(path).isFile())
        throw new Error("Invalid store reference");
      const root = readFileSync23(path, "utf8").trim();
      if (!/^[a-f0-9]{64}$/.test(root))
        throw new Error("Resolve pending or invalid refs before collection");
      for (const id of store.reachable(root))
        reachable.add(id);
    }
    for (const kind of ["upload", "download"]) {
      const directory = join76(store.root, "leases", kind);
      for (const id of children2(directory)) {
        assertHash(id);
        const path = join76(directory, id), stat = lstatSync29(path);
        if (!stat.isFile())
          throw new Error("Invalid registry lease");
        if (stat.mtimeMs < now - (kind === "upload" ? uploadTTL2 : pinTTL2)) {
          expired.push(path);
          continue;
        }
        if (kind === "upload")
          activeUploads.add(id);
        else
          for (const object of store.reachable(id))
            reachable.add(object);
      }
    }
    let bytes = 0;
    const directory = join76(store.root, "objects");
    if (!activeUploads.size)
      for (const prefix of children2(directory)) {
        if (!/^[0-9a-f]{2}$/.test(prefix))
          throw new Error("Invalid object directory");
        for (const name of children2(join76(directory, prefix))) {
          if (name.endsWith(".tmp"))
            continue;
          const id = prefix + name;
          assertHash(id);
          const path = store.objectPath(id), stat = lstatSync29(path);
          if (!stat.isFile())
            throw new Error("Invalid object file");
          if (!reachable.has(id)) {
            garbage.push(path);
            bytes += stat.size;
          }
        }
      }
    if (options.pruneIncoming)
      for (const id of children2(join76(store.root, "incoming"))) {
        assertHash(id);
        const path = join76(store.root, "incoming", id), stat = lstatSync29(path);
        if (!stat.isDirectory())
          throw new Error("Invalid incoming root");
        if (!activeUploads.has(id) && stat.mtimeMs < now - uploadTTL2)
          incoming.push(path);
      }
    const sealBytes = activeUploads.size ? 0 : graphSealBytes(store.root);
    if (!options.dryRun) {
      if (!activeUploads.size)
        discardGraphSeal(store.root);
      for (const path of garbage)
        unlinkSync11(path);
      for (const path of incoming)
        rmSync26(path, { recursive: true });
      for (const path of expired)
        unlinkSync11(path);
    }
    return {
      dryRun: !!options.dryRun,
      reachableObjects: reachable.size,
      orphanObjects: garbage.length,
      orphanBytes: bytes,
      sealBytes,
      expiredIncoming: incoming.length,
      activeUploads: activeUploads.size,
      objectSweepDeferred: activeUploads.size > 0
    };
  });
}

// src/attach.ts
import { randomUUID as randomUUID22 } from "node:crypto";
import { basename as basename23, dirname as dirname36, join as join77, relative as relative6, resolve as resolve37 } from "node:path";
var defaultAttachDestination = (path) => join77(dirname36(resolve37(path)), ".capsule-" + basename23(resolve37(path)) + "-" + randomUUID22());

// src/distill.ts
import { createHash as createHash39 } from "node:crypto";
import { mkdtempSync as mkdtempSync17, rmSync as rmSync27 } from "node:fs";
import { tmpdir as tmpdir13 } from "node:os";
import { join as join78 } from "node:path";
var workspace2 = "/agent-go/workspace";
var resourceRoot2 = "/agent-go/resources";
var uuid5 = (s) => [s.slice(0, 8), s.slice(8, 12), "4" + s.slice(13, 16), "8" + s.slice(17, 20), s.slice(20, 32)].join("-");
function turnSelection2(expression) {
  if (expression === undefined)
    return [];
  return expression.split(",").map((part) => {
    const match = /^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(part);
    if (!match)
      throw new Error("Expected one-based turn windows such as 1,3-5");
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (!Number.isSafeInteger(last) || first > last)
      throw new Error("Invalid turn window");
    return { first, last };
  });
}
function* piBranch2(store, image, db, requestedLeaf) {
  db.exec("CREATE TABLE entries(seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,parent TEXT,body TEXT NOT NULL); CREATE TABLE selected(seq INTEGER PRIMARY KEY); CREATE TABLE edits(id TEXT PRIMARY KEY,body TEXT);");
  const insert = db.prepare("INSERT INTO entries VALUES(?,?,?,?)");
  const chunks = function* () {
    for (const id of image.native)
      yield* verifiedObjectBuffers(store.objectPath(id), id);
  };
  const native = jsonLines(chunks());
  const head = native.next().value;
  if (head?.type !== "session" || head.version !== 3)
    throw new Error("Unsupported Pi session format");
  let tail, index = 0;
  for (const entry of native) {
    if (typeof entry.id !== "string" || !(entry.parentId === null || typeof entry.parentId === "string"))
      throw new Error("Malformed Pi branch identity");
    tail = entry.id;
    insert.run(++index, tail, entry.parentId, JSON.stringify(entry));
  }
  let leaf = requestedLeaf ?? image.leafId ?? tail, max = index + 1;
  const find = db.prepare("SELECT seq,parent FROM entries WHERE id=?"), select = db.prepare("INSERT INTO selected VALUES(?)");
  while (leaf) {
    const record = find.get(leaf);
    if (!record || Number(record.seq) >= max)
      throw new Error("Selected Pi leaf has a missing or cyclic parent");
    max = Number(record.seq);
    select.run(max);
    leaf = record.parent ?? undefined;
  }
  const path = () => db.prepare("SELECT body FROM entries JOIN selected USING(seq) ORDER BY seq").iterate();
  const edit = db.prepare("INSERT OR REPLACE INTO edits VALUES(?,?)");
  for (const record of path()) {
    const entry = JSON.parse(String(record.body));
    if (entry.type === "context_edit")
      edit.run(entry.targetId, JSON.stringify(entry.replacement));
  }
  const replacement = db.prepare("SELECT body FROM edits WHERE id=?");
  for (const record of path()) {
    const entry = JSON.parse(String(record.body));
    if (entry.type !== "message")
      continue;
    const value = replacement.get(entry.id);
    if (value) {
      const edit = JSON.parse(String(value.body));
      if (edit === null)
        continue;
      if (!("content" in edit))
        throw new Error("Invalid Pi context edit");
      entry.message.content = typeof edit.content === "string" && entry.message.role !== "user" ? [{ type: "text", text: edit.content }] : edit.content;
    }
    yield entry.message;
  }
}
function* claudeTeaching2(rows, db, selectedLeaf) {
  db.exec("CREATE TABLE transcript(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,parent TEXT,body TEXT); CREATE TABLE path(seq INTEGER PRIMARY KEY)");
  const add = db.prepare("INSERT INTO transcript(id,parent,body) VALUES(?,?,?)");
  let leaf = "";
  for (const row of rows) {
    if (row.isSidechain || typeof row.uuid !== "string" || !(row.parentUuid === null || typeof row.parentUuid === "string"))
      continue;
    add.run(row.uuid, row.parentUuid, JSON.stringify(row));
    if (row.type === "assistant" || row.type === "user")
      leaf = row.uuid;
  }
  const get = db.prepare("SELECT seq,parent FROM transcript WHERE id=?"), keep = db.prepare("INSERT INTO path VALUES(?)");
  if (selectedLeaf)
    leaf = selectedLeaf;
  let before = Infinity;
  while (leaf) {
    const record = get.get(leaf);
    if (!record || Number(record.seq) >= before)
      throw new Error("Incomplete Claude teaching ancestry");
    before = Number(record.seq);
    keep.run(before);
    leaf = String(record.parent ?? "");
  }
  const pending = new Map;
  for (const record of db.prepare("SELECT body FROM transcript JOIN path USING(seq) ORDER BY seq").iterate()) {
    const row = JSON.parse(String(record.body));
    if (row.type !== "user" && row.type !== "assistant" || row.isMeta || row.isCompactSummary || row.isApiErrorMessage)
      continue;
    const message = row.message;
    const content = Array.isArray(message.content) ? message.content.filter((b) => !["thinking", "redacted_thinking"].includes(String(b.type))) : message.content;
    const projected = [];
    projectClaudeMessage({ ...message, content }, pending, (m) => projected.push(m));
    yield* projected;
  }
  if (pending.size)
    throw new Error("Incomplete Claude teaching tool history");
}
function* authoredMessages2(store, image, db, leaf) {
  const bytes = function* () {
    for (const segment of image.native)
      yield* verifiedObjectBuffers(store.objectPath(segment), segment);
  };
  switch (image.harness) {
    case "codex":
      yield* groupCodexCalls(codexTeachingMessages(jsonLines(bytes())));
      return;
    case "claude": {
      const head = store.json(image.view.header).agentGoClaude;
      const selected = head && typeof head === "object" && !Array.isArray(head) ? head.sourceLeaf : undefined;
      yield* claudeTeaching2(jsonLines(bytes()), db, typeof selected === "string" ? selected : undefined);
      return;
    }
    case "pi":
      yield* piBranch2(store, image, db, leaf);
      return;
    case "dsh":
      for (const { message } of dshAuthoredView(store, image, db))
        yield message;
      return;
    case "antigravity":
      for (const id of image.view.messages)
        yield store.json(id);
  }
}
function fields3(source, names) {
  return Object.fromEntries(names.filter((name) => source[name] !== undefined).map((name) => [name, source[name]]));
}
function saveTemplate2(store, selector, options, db) {
  const source = store.resolve(selector), image = store.image(source);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  const mode = options.workspaceMode ?? "skeleton", included = workspaceFilter(mode, options.include);
  const limit = options.maxToolOutputBytes ?? 16384, ranges = turnSelection2(options.turns);
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw new Error("Invalid tool output byte limit");
  if (image.harness !== "pi" && options.leaf)
    throw new Error("--leaf requires a Pi source");
  const mappings = [[image.cwd, workspace2]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd)
    mappings.push([image.resourceRoot, resourceRoot2]);
  const model = fields3(store.json(image.view.model), ["provider", "modelId", "model", "thinkingLevel", "reasoningEffort"]);
  const header = fields3(store.json(image.view.header), ["agentGoToolDialect"]);
  const codexRows = function* () {
    for (const segment of image.native)
      yield* verifiedObjectBuffers(store.objectPath(segment), segment);
  };
  const nativeExit = image.harness === "codex" ? codexExitIndex(db, jsonLines(codexRows())) : undefined;
  const input = authoredMessages2(store, image, db, options.leaf);
  const selectedTurns = [], messages = [];
  db.exec("CREATE TABLE teaching(seq INTEGER PRIMARY KEY,turn INTEGER NOT NULL,body TEXT NOT NULL); CREATE INDEX teaching_turn ON teaching(turn,seq)");
  const insert = db.prepare("INSERT INTO teaching VALUES(?,?,?)");
  let turn = 0, keep = false, terminal = false, folded = 0;
  const pending = new Map;
  const complete = () => {
    if (keep && (!terminal || pending.size))
      throw new Error("Selected turn is not a closed user/assistant/tool checkpoint");
  };
  for (const row of desktopMessages(input)) {
    if (row.role === "system")
      continue;
    if (row.role === "user") {
      complete();
      turn++;
      terminal = false;
      keep = !ranges.length || ranges.some(({ first, last }) => turn >= first && turn <= last);
      if (keep)
        selectedTurns.push(turn);
    }
    if (!keep)
      continue;
    if (image.harness === "codex" && row.teachingMedia)
      throw new Error("CODEX_TEACHING_MEDIA choose a text-only teaching checkpoint");
    let message = relocate(row, mappings);
    if (message.role === "assistant") {
      const calls = Array.isArray(message.content) ? message.content.filter((block) => block.type === "toolCall") : [];
      if (pending.size)
        throw new Error("Assistant response precedes outstanding tool results");
      for (const call of calls) {
        if (typeof call.id !== "string" || pending.has(call.id))
          throw new Error("Invalid tool call identity in selected turn");
        pending.set(call.id, call);
      }
      terminal = !pending.size;
    } else if (message.role === "toolResult") {
      const id = String(message.toolCallId), call = pending.get(id);
      if (!call)
        throw new Error("Missing historical call for selected tool result");
      pending.delete(id);
      const bytes = resultOutputBytes(message);
      if (bytes > limit) {
        message = foldResult(image.harness, call, message, bytes, workspace2, header.agentGoToolDialect, nativeExit?.(id));
        folded++;
      }
      terminal = false;
    } else if (message.role !== "user")
      throw new Error("Unsupported selected message role " + message.role);
    const body = JSON.stringify(message);
    insert.run(messages.length, turn, body);
    messages.push(store.put(Buffer.from(body)));
  }
  complete();
  if (!selectedTurns.length || ranges.some((range) => range.last > turn))
    throw new Error("Turn selection lies outside the teaching session");
  const messagesFor = (turn) => function* () {
    const rows = turn === undefined ? db.prepare("SELECT body FROM teaching ORDER BY seq").iterate() : db.prepare("SELECT body FROM teaching WHERE turn=? ORDER BY seq").iterate(turn);
    for (const row of rows)
      yield JSON.parse(String(row.body));
  }();
  const seed = createHash39("sha256").update(JSON.stringify([source, selectedTurns, options.leaf ?? image.leafId ?? null, limit])).digest("hex");
  const session = uuid5(seed);
  function* nativeRows() {
    if (image.harness === "claude") {
      yield* claudeFromView(messagesFor(), workspace2, session, []);
      return;
    }
    if (image.harness === "codex") {
      yield* codexFromView(messagesFor(), workspace2, session, []);
      return;
    }
    if (image.harness === "pi") {
      for (const row of convertSessionRows({}, messagesFor(), model, "pi", workspace2, session, [])) {
        if (row.type === "message") {
          row.id = uuid5(String(row.id));
          if (row.parentId)
            row.parentId = uuid5(String(row.parentId));
        }
        yield row;
      }
      return;
    }
    let sequence = 0;
    for (const [i, turn] of selectedTurns.entries()) {
      const rows = convertSessionRows(i === 0 ? { effectiveSystem: "" } : {}, messagesFor(turn), model, "dsh", workspace2, session + "/" + turn, []);
      for (const row of rows) {
        if (row.type === "session") {
          if (i === 0)
            yield { ...row, id: session };
          continue;
        }
        const data = row.data;
        const message = row.type === "user/message" ? data : data.message;
        if (message && typeof message.id === "string")
          message.id = uuid5(message.id);
        yield { ...row, seq: sequence++, data: "turn" in data ? { ...data, turn: i + 1 } : data };
        if (i === 0 && row.type === "step/start" && data.step === 1)
          yield { type: "request/header", seq: sequence++, time: 0, data: { reason: "initial", header: { config: { provider: model.provider ?? "import", model: model.modelId ?? model.model ?? "import" } } } };
      }
    }
  }
  const native = [];
  let segment = "", bytes = 0;
  for (const row of nativeRows()) {
    const line = JSON.stringify(row) + `
`, size = Buffer.byteLength(line);
    if (segment && bytes + size > 1024 * 1024) {
      native.push(store.put(Buffer.from(segment)));
      segment = "";
      bytes = 0;
    }
    segment += line;
    bytes += size;
  }
  if (segment)
    native.push(store.put(Buffer.from(segment)));
  const resources = skillResources(store, image.workspace, image.resources);
  const workflow = { source, sourceTurns: turn, selectedTurns, foldedToolResults: folded };
  const template = {
    kind: "image",
    version: 1,
    harness: image.harness,
    harnessVersion: image.harnessVersion,
    platform: image.platform,
    cwd: workspace2,
    workspaceMode: mode,
    workspace: filterTree(store, image.workspace, included, mappings),
    ...resources ? { resourceRoot: resourceRoot2, resources: filterTree(store, resources, () => true, mappings) } : {},
    native,
    view: { header: store.put(Buffer.from(JSON.stringify(header))), model: store.put(Buffer.from(JSON.stringify(model))), messages },
    workflow,
    redactions: { count: 0, excluded: [] },
    notes: ["Teaching turns replay in selection order on a fresh native session branch."]
  };
  const id = store.putJson(template);
  store.reachable(id);
  if (options.ref)
    store.publish(options.ref, id, expected);
  return { image: id, ...workflow };
}
function distill2(store, selector, options = {}) {
  requireReceiver2(store.image(store.resolve(selector)).harness);
  return withStoreActivity(store.root, () => {
    const temp = mkdtempSync17(join78(tmpdir13(), "agent-go-distill-"));
    try {
      const db = new DatabaseSync(join78(temp, "trajectory.sqlite"));
      try {
        db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048; PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; BEGIN");
        return saveTemplate2(store, selector, options, db);
      } finally {
        db.close();
      }
    } finally {
      rmSync27(temp, { recursive: true, force: true });
    }
  });
}

// src/inspect.ts
import { createHash as createHash40 } from "node:crypto";
function* treePaths2(store, tree, prefix = "") {
  for (const entry of store.json(tree).entries) {
    const path = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.kind === "tree")
      yield* treePaths2(store, entry.id, path);
    else
      yield { path, kind: entry.kind, value: entry.kind === "link" ? entry.target : entry.id };
  }
}
function* visibleConversation2(store, image) {
  if (image.harness === "dsh") {
    const db = new DatabaseSync("");
    try {
      db.exec("PRAGMA temp_store=FILE; PRAGMA cache_size=-2048");
      yield* dshAuthoredView(store, image, db);
    } finally {
      db.close();
    }
    return;
  }
  for (const id of image.view.messages)
    yield { id, message: store.json(id) };
}
function* codexNativeTurns2(store, image) {
  const native = function* () {
    for (const id of image.native)
      yield* verifiedObjectBuffers(store.objectPath(id), id);
  };
  let turn;
  for (const row of jsonLines(native())) {
    const payload = row.payload;
    if (row.type === "event_msg" && payload.type === "user_message") {
      if (turn)
        yield turn.digest("hex");
      turn = createHash40("sha256").update(JSON.stringify([payload.message, payload.images, payload.local_images]));
    } else if (turn && row.type === "response_item" && payload.role !== "user" && payload.role !== "developer" && payload.role !== "system") {
      turn.update(`
`).update(JSON.stringify(payload));
    } else if (turn && row.type === "event_msg" && ["task_complete", "turn_complete", "turn_aborted"].includes(payload.type)) {
      yield turn.digest("hex");
      turn = undefined;
    }
  }
  if (turn)
    yield turn.digest("hex");
}
function summarize2(store, image) {
  const turns = [], tools = Object.create(null);
  const conversions = Object.create(null);
  let current;
  const header = store.json(image.view.header);
  const systemPrompt = header.effectiveSystem ?? header.systemPrompt ?? header.system ?? null;
  const promptHash = createHash40("sha256").update(JSON.stringify(systemPrompt));
  for (const { id, message } of visibleConversation2(store, image)) {
    if (message.role === "system" && header.effectiveSystem === undefined)
      promptHash.update(`
`).update(JSON.stringify(message.content));
    const texts = typeof message.content === "string" ? [message.content] : Array.isArray(message.content) ? message.content.flatMap((block) => block && typeof block === "object" && !Array.isArray(block) && typeof block.text === "string" ? [block.text] : []) : [];
    for (const text of texts)
      if (text.startsWith("[Capsule environment handoff]") || text.startsWith("[Agent Go environment handoff generated by the local restore engine]")) {
        const lines = text.split(`
`), start = lines.indexOf("Tool dialect mapping");
        if (start >= 0)
          for (const mapping of lines.slice(start + 1)) {
            if (!/^[\w./-]+ -> (?:[\w./-]+(?:, [\w./-]+)*|historical record only)$/.test(mapping))
              break;
            conversions[mapping] = (conversions[mapping] ?? 0) + 1;
          }
      }
    if (image.harness !== "codex" && message.role === "user") {
      if (current)
        turns.push(current.digest("hex"));
      current = createHash40("sha256");
    }
    current?.update(id);
    if (message.role === "assistant" && Array.isArray(message.content))
      for (const block of message.content) {
        if (block && typeof block === "object" && !Array.isArray(block) && block.type === "toolCall" && typeof block.name === "string") {
          tools[block.name] = (tools[block.name] ?? 0) + 1;
        }
      }
  }
  if (current)
    turns.push(current.digest("hex"));
  if (image.harness === "codex")
    for (const fingerprint of codexNativeTurns2(store, image))
      turns.push(fingerprint);
  const workspace = new Map([...treePaths2(store, image.workspace)].map((item) => [item.path, item.kind + " " + item.value]));
  const skills = new Map([...workspace].filter(([path]) => /(^|\/)skills\//.test(path)).map(([p, v]) => ["workspace/" + p, v]));
  if (image.resources)
    for (const item of treePaths2(store, image.resources)) {
      if (/(^|\/)skills\//.test(item.path))
        skills.set("resources/" + item.path, item.kind + " " + item.value);
    }
  const systemPromptDigest = promptHash.digest("hex");
  return { turns, tools, conversions, workspace, skills, systemPromptDigest };
}
function inspectImage2(store, selector) {
  return withStoreActivity(store.root, () => {
    const id = store.resolve(selector), closure = validateDistributionGraph(store, id), image = store.image(id);
    const data = summarize2(store, image);
    return {
      ...image,
      id,
      objects: closure.size,
      turns: data.turns.length,
      tools: data.tools,
      recordedToolMappings: data.conversions,
      workspaceFiles: data.workspace.size,
      skills: [...data.skills.keys()].sort(),
      systemPromptDigest: data.systemPromptDigest
    };
  });
}
function changes2(a, b) {
  return {
    added: [...b.keys()].filter((p) => !a.has(p)).sort(),
    removed: [...a.keys()].filter((p) => !b.has(p)).sort(),
    modified: [...b.keys()].filter((p) => a.has(p) && a.get(p) !== b.get(p)).sort()
  };
}
function diffImages2(store, left, right) {
  return withStoreActivity(store.root, () => {
    const from = store.resolve(left), to = store.resolve(right);
    validateDistributionGraph(store, from);
    validateDistributionGraph(store, to);
    const first = store.image(from), last = store.image(to), a = summarize2(store, first), b = summarize2(store, last);
    const lineage = (root) => {
      const ids = [];
      for (let id = root;id; id = store.image(id).parent)
        ids.push(id);
      return ids;
    };
    const sourceAncestors = new Set(lineage(from)), commonAncestor = lineage(to).find((id) => sourceAncestors.has(id)) ?? null;
    const matches = new Map;
    for (const turn of a.turns)
      matches.set(turn, (matches.get(turn) ?? 0) + 1);
    let added = 0;
    for (const turn of b.turns) {
      const n = matches.get(turn) ?? 0;
      if (n)
        matches.set(turn, n - 1);
      else
        added++;
    }
    return {
      from,
      to,
      lineage: {
        commonAncestor,
        fromParent: first.parent ?? null,
        toParent: last.parent ?? null,
        workflow: last.workflow ?? null
      },
      turns: { before: a.turns.length, after: b.turns.length, added, removed: [...matches.values()].reduce((s, n) => s + n, 0) },
      tools: { before: a.tools, after: b.tools },
      recordedToolMappings: { before: a.conversions, after: b.conversions },
      systemPromptChanged: a.systemPromptDigest !== b.systemPromptDigest,
      contextHeaderChanged: first.view.header !== last.view.header,
      skills: changes2(a.skills, b.skills),
      workspace: changes2(a.workspace, b.workspace)
    };
  });
}

// src/share-audit.ts
import { StringDecoder as StringDecoder4 } from "node:string_decoder";
import { readFileSync as readFileSync24 } from "node:fs";
function readDenyTerms2(file) {
  const text = readFileSync24(file, "utf8");
  const terms = text.trimStart().startsWith("[") ? JSON.parse(text) : text.split(/\r?\n/).filter(Boolean);
  return validateTerms2(terms);
}
function validateTerms2(terms) {
  if (!Array.isArray(terms) || terms.length > 1024 || !terms.every((t) => typeof t === "string" && t.length > 0 && t.length <= 4096))
    throw new Error("Deny terms must be a list of at most 1024 nonempty strings of up to 4096 characters");
  return terms;
}
var privateFile2 = /(?:^|\/)(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|ecdsa|ed25519)(?:\.pub)?|credentials(?:\.[^/]*)?|auth\.json|[^/]*\.(?:pem|p12|pfx|key)|(?:[^/]*[-_.])?(?:private|secret)(?:[-_.][^/]*)?)(?:$|\/)/i;
var checks2 = [
  ["credential", /\b(?:Bearer\s+(?!\[|<|redacted\b)[A-Za-z0-9._~+\/=-]{12,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----)/i],
  ["personal-path", /(?:\/(?:Users|home)\/(?!shared(?:\/|$))[^/\s"\\]+|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+)/i],
  ["host-path", /(?:\b[\w.-]+@[\w.-]+:\/|\bfile:\/\/(?!localhost\/)[\w.-]+\/)/],
  ["git-remote", /(?:\b(?:git|ssh):\/\/[^\s]+|\b(?:[\w.-]+@)[\w.-]+:[\w./~-]+|(?:^|\s)url\s*=\s*https?:\/\/\S+|https?:\/\/[^\s"'<>]+\.git\b)/i]
];
function highEntropy2(text, known) {
  for (const [candidate] of text.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9_+-]{28,}(?![A-Za-z0-9_-])/g)) {
    if (known.has(candidate) || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(candidate))
      continue;
    if (!/[a-zA-Z]/.test(candidate) || !/\d/.test(candidate) && !(candidate.length >= 32 && /[a-z]/.test(candidate) && /[A-Z]/.test(candidate)))
      continue;
    const freq = new Map;
    for (const c of candidate)
      freq.set(c, (freq.get(c) ?? 0) + 1);
    let entropy = 0;
    for (const n of freq.values()) {
      const p = n / candidate.length;
      entropy -= p * Math.log2(p);
    }
    if (entropy >= (/^[a-f0-9]+$/i.test(candidate) ? 3.45 : 4.15))
      return true;
  }
  return false;
}
function auditShare2(store, selector, options = {}) {
  return withStoreActivity(store.root, () => {
    const root = store.resolve(selector), graph = validateDistributionGraph(store, root);
    const terms = validateTerms2(options.denyTerms ?? []);
    const findings = [], counts = Object.create(null);
    const structural = new Set, files = new Set, seenMetadata = new Set, seenNative = new Set;
    const add = (where, rule, termIndex) => {
      counts[rule] = (counts[rule] ?? 0) + 1;
      if (findings.length < 1000)
        findings.push({ ...where, rule, ...termIndex === undefined ? {} : { termIndex } });
    };
    const inspectText = (text, where) => {
      for (const [rule, rx] of checks2)
        if (rx.test(text))
          add(where, rule);
      if (highEntropy2(text, graph))
        add(where, "high-entropy");
      terms.forEach((term, i) => {
        if (text.includes(term))
          add(where, "deny-term", i + 1);
      });
    };
    const inspectValue = (value, where) => {
      const pending = [value];
      while (pending.length) {
        const next = pending.pop();
        if (typeof next === "string")
          inspectText(next, where);
        else if (next && typeof next === "object")
          for (const [key, item] of Object.entries(next)) {
            inspectText(key, where);
            pending.push(item);
          }
      }
    };
    const meta = (id, plane) => {
      if (!seenMetadata.has(id)) {
        seenMetadata.add(id);
        inspectValue(store.json(id), { plane, object: id });
      }
    };
    const overlap = Math.max(256, ...terms.map((t) => t.length));
    for (let id = root;id; ) {
      const image = store.image(id);
      const { workflow, ...manifest } = image;
      inspectValue(manifest, { plane: "image", object: id });
      if (workflow) {
        const { source, ...rest } = workflow;
        if (!/^[a-f0-9]{64}$/.test(source))
          add({ plane: "lineage", object: id }, "invalid-source-digest");
        terms.forEach((term, i) => {
          if (source.includes(term))
            add({ plane: "lineage", object: id }, "deny-term", i + 1);
        });
        inspectValue(rest, { plane: "lineage", object: id });
      }
      if (image.policy)
        meta(image.policy, "policy");
      meta(image.view.header, "context");
      meta(image.view.model, "model");
      for (const message of image.view.messages)
        meta(message, "message");
      const nativeKey = image.native.join("/");
      if (!seenNative.has(nativeKey)) {
        seenNative.add(nativeKey);
        const segments = image.native;
        function* bytes() {
          for (const segment of segments)
            yield* fileBuffers(store.objectPath(segment));
        }
        for (const row of jsonLines(bytes()))
          inspectValue(row, { object: id, plane: "native" });
      }
      for (const [plane, tree] of [["workspace", image.workspace], ["resources", image.resources], ["artifacts", image.artifacts], ["git", image.git]]) {
        if (!tree)
          continue;
        const nodes = [tree];
        while (nodes.length) {
          const nodeId = nodes.pop();
          if (structural.has(nodeId))
            continue;
          structural.add(nodeId);
          const node = store.json(nodeId);
          inspectValue(node, { plane: plane + "-metadata", object: nodeId });
          if (node.kind === "tree") {
            for (const entry of node.entries)
              if (entry.id)
                nodes.push(entry.id);
          }
        }
        for (const item of treePaths(store, tree)) {
          const hidden = privateFile2.test(item.path) || terms.some((term) => item.path.includes(term)) || checks2.some(([, pattern]) => pattern.test(item.path)) || highEntropy2(item.path, graph);
          const location = { plane, object: item.kind === "file" ? item.value : tree, ...hidden ? {} : { path: item.path } };
          if (hidden)
            add(location, "sensitive-name");
          inspectText(item.path, location);
          if (item.kind === "link") {
            inspectText(item.value, location);
            continue;
          }
          const interpretation = /\.(jsonl|ndjson)$/i.test(item.path) ? "jsonl" : /\.json$/i.test(item.path) ? "json" : "raw";
          const fileKey = item.value + ":" + interpretation;
          if (files.has(fileKey))
            continue;
          files.add(fileKey);
          const file = store.json(item.value), decoder = new StringDecoder4("utf8");
          function* content() {
            for (const chunk of file.chunks)
              yield* fileBuffers(store.objectPath(chunk));
          }
          let tail = "", opaque = false;
          for (const bytes of content()) {
            if (!opaque && (bytes.includes(0) || bytes.subarray(0, 2).equals(Buffer.from([31, 139]))))
              opaque = true;
            const text = tail + decoder.write(bytes);
            if (text.includes("�"))
              opaque = true;
            inspectText(text, location);
            tail = text.slice(-overlap);
          }
          const end = decoder.end();
          if (end.includes("�"))
            opaque = true;
          inspectText(tail + end, location);
          if (!opaque && /\.(?:json|jsonl|ndjson)$/i.test(item.path)) {
            try {
              if (/\.(?:jsonl|ndjson)$/i.test(item.path)) {
                for (const record of jsonLines(content()))
                  inspectValue(record, location);
              } else {
                const parts = [], decode = new StringDecoder4("utf8");
                let size = 0;
                for (const bytes of content()) {
                  size += bytes.length;
                  if (size > 8 * 1024 ** 2)
                    throw new Error("JSON review size");
                  parts.push(decode.write(bytes));
                }
                parts.push(decode.end());
                inspectValue(JSON.parse(parts.join("")), location);
              }
            } catch {
              add(location, "unreviewable-json");
            }
          }
          if (opaque)
            add(location, "opaque-file");
        }
      }
      id = image.parent;
    }
    return { image: root, passed: findings.length === 0, scannedObjects: graph.size, scannedFiles: files.size, counts, findings };
  });
}

// src/bundle-view.ts
import { existsSync as existsSync26, mkdtempSync as mkdtempSync18, rmSync as rmSync28 } from "node:fs";
import { tmpdir as tmpdir14 } from "node:os";
import { join as join79 } from "node:path";
async function withBundle(file, base, inspect) {
  const open = async () => {
    const root = mkdtempSync18(join79(tmpdir14(), "agent-go-bundle-view-"));
    try {
      const view = new class extends Store {
        objectPath(id) {
          const path = super.objectPath(id);
          if (existsSync26(path) || !base)
            return path;
          const candidate = base.objectPath(id);
          return existsSync26(candidate) ? candidate : path;
        }
      }(root);
      const { image } = await unbundle(view, file);
      return inspect(view, image);
    } finally {
      rmSync28(root, { recursive: true, force: true });
    }
  };
  return base ? withStoreActivity(base.root, open) : open();
}

// src/external-services.ts
import { closeSync as closeSync36, constants as constants16, fstatSync as fstatSync16, openSync as openSync36, readSync as readSync17 } from "node:fs";
var word2 = (value) => typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9.:-]{0,79}$/.test(value) && scrubText(value).count === 0;
var object9 = (value) => !!value && typeof value === "object" && !Array.isArray(value);
var zone2 = (value) => {
  if (typeof value !== "string" || value.length > 80)
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
var limit4 = 64 * 1024;
function readConfig2(path) {
  const fd = openSync36(path, constants16.O_RDONLY | constants16.O_NOFOLLOW | constants16.O_NONBLOCK);
  try {
    const state = fstatSync16(fd);
    if (!state.isFile() || state.size > limit4)
      throw new Error("Expected a regular service configuration under 64 KiB");
    const data = Buffer.alloc(limit4 + 1);
    let offset = 0;
    while (offset < data.length) {
      const bytes = readSync17(fd, data, offset, data.length - offset, null);
      if (!bytes)
        break;
      offset += bytes;
    }
    if (offset > limit4)
      throw new Error("Service configuration exceeds 64 KiB");
    return JSON.parse(data.toString("utf8", 0, offset));
  } finally {
    closeSync36(fd);
  }
}
function validateExternalServices2(value) {
  if (!Array.isArray(value) || value.length > 32)
    throw new Error("Invalid external service list");
  const names = new Set;
  return value.map((item) => {
    if (!object9(item) || Object.keys(item).sort().join(",") !== "accountScope,id,scopes,timeZone" || !word2(item.id) || names.has(String(item.id)) || !word2(item.accountScope) || !zone2(item.timeZone) || !Array.isArray(item.scopes) || !item.scopes.length || item.scopes.length > 32 || !item.scopes.every(word2) || new Set(item.scopes).size !== item.scopes.length)
      throw new Error("Invalid external service declaration");
    names.add(String(item.id));
    return {
      id: String(item.id),
      accountScope: String(item.accountScope),
      scopes: [...item.scopes].sort(),
      timeZone: item.timeZone
    };
  });
}
async function readCapability2(response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Service denied capability preflight (HTTP " + response.status + ")");
  }
  const reader = response.body.getReader(), parts = [];
  let size = 0;
  try {
    for (;; ) {
      const { done, value } = await reader.read();
      if (done)
        break;
      size += value.length;
      if (size > limit4) {
        await reader.cancel();
        throw new Error("Capability document exceeds 64 KiB");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = JSON.parse(Buffer.concat(parts, size).toString("utf8"));
  if (!object9(body))
    throw new Error("Invalid capability document");
  return body;
}
async function preflightExternal2(store, selector, bindingsFile) {
  const image = store.resolve(selector);
  const declared = validateExternalServices2(store.image(image).externalServices ?? []);
  const cfg = readConfig2(bindingsFile);
  if (!object9(cfg) || cfg.version !== 1 || !object9(cfg.bindings))
    throw new Error("Expected receiver service bindings v1");
  const checked = [];
  for (const service of declared) {
    const binding = Object.hasOwn(cfg.bindings, service.id) ? cfg.bindings[service.id] : undefined;
    if (!object9(binding) || typeof binding.url !== "string" || typeof binding.tokenEnv !== "string" || !/^[A-Z_][A-Z_0-9]*$/.test(binding.tokenEnv))
      throw new Error("Missing receiver binding for " + service.id);
    const url = new URL(binding.url);
    if (url.username || url.password || url.hash || url.search || url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname)))
      throw new Error("Receiver binding requires HTTPS or loopback HTTP");
    const token = process.env[binding.tokenEnv];
    if (!token || /[\r\n]/.test(token))
      throw new Error("Missing receiver credential for " + service.id);
    const base = url.href.replace(/\/?$/, "/");
    let response = await fetch(new URL(".well-known/capsule-capabilities", base), {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(5000)
    });
    if (response.status === 404) {
      await response.body?.cancel();
      response = await fetch(new URL(".well-known/agent-go-capabilities", base), {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(5000)
      });
    }
    const claim = await readCapability2(response);
    if (claim.version !== 1 || claim.id !== service.id || claim.accountScope !== service.accountScope || !zone2(claim.timeZone) || !Array.isArray(claim.scopes) || !service.scopes.every((scope) => claim.scopes.includes(scope)))
      throw new Error("Receiver capability or account scope mismatch for " + service.id);
    checked.push({
      id: service.id,
      accountScope: service.accountScope,
      scopes: service.scopes,
      sourceTimeZone: service.timeZone,
      receiverTimeZone: claim.timeZone,
      timeZoneChanged: service.timeZone !== claim.timeZone
    });
  }
  return { image, services: checked };
}

// src/plan.ts
import { createHash as createHash41 } from "node:crypto";
import { existsSync as existsSync27 } from "node:fs";
function treeSummary(tree) {
  return {
    root: tree.root,
    files: tree.files.length,
    selectedBytes: tree.selectedBytes,
    selectedPhysicalBytes: tree.selectedPhysicalBytes,
    excludedPaths: tree.excluded.length,
    largeFiles: tree.largeFiles,
    classifications: tree.decisions.filter((entry) => entry.kind !== "directory" || entry.action !== "keep")
  };
}
function planWorkspace(options) {
  const largeFileBytes = options.largeFileBytes ?? 64 * 1024 * 1024;
  if (!Number.isSafeInteger(largeFileBytes) || largeFileBytes < 1)
    throw new Error("largeFileBytes must be a positive safe integer");
  const workspace = planTree(options.workspace, largeFileBytes, "workspace", options);
  const resources = options.resources ? planTree(options.resources, largeFileBytes, "resources", options) : undefined;
  let cas = { method: "metadata-only", bytes: null, scope: "Run --estimate-cas for a sanitized CDC scan against --store; workspace/resource objects only" };
  let statCache;
  if (options.estimateCAS) {
    let bytes = 0, objects = 0;
    const seen = new Set;
    const store = new Store(options.store ?? "/__agent_go_empty_estimate__");
    store.put = (value) => {
      const id = createHash41("sha256").update(value).digest("hex");
      if (seen.has(id))
        return id;
      seen.add(id);
      if (options.store && existsSync27(store.objectPath(id)))
        store.verify(id);
      else {
        bytes += value.length;
        objects++;
      }
      return id;
    };
    store.putJson = (value) => store.put(Buffer.from(canonical(value)));
    statCache = withSourceStatCache(store, options.statCache === false || !options.store ? "off" : "estimate", (cache) => {
      snapshotTree(store, options.workspace, { count: 0, excluded: [], includeEphemeral: options.includeEphemeral, strictSymlinks: options.strictSymlinks }, "workspace", undefined, cache);
      if (options.resources)
        snapshotTree(store, options.resources, { count: 0, excluded: [], includeEphemeral: options.includeEphemeral, strictSymlinks: options.strictSymlinks }, "resources", undefined, cache);
      return cache.stats;
    });
    cas = { method: "sanitized-cdc-scan", bytes, objects, scope: "Additional unique workspace/resource tree and file objects; native/Git/policy image overhead separate" };
  }
  return {
    version: 1,
    operation: "workspace-preflight",
    payloadContentReads: options.estimateCAS ? "streamed-scan" : 0,
    objectWrites: 0,
    selectionInputs: "Filesystem metadata and Git index/ignore rules",
    largeFileBytes,
    byteScope: "Selected workspace/resource logical file bytes; Git metadata and native session objects are captured separately",
    captureFileIO: "Capture/restore stream payloads; CDC chunks are bounded at 4MiB. Review policy declarations before saving.",
    excludedDirectoryContents: "Allocation statistics inspect metadata without opening omitted payloads; allocationIncomplete marks inaccessible omitted subtrees",
    estimatedAdditionalCAS: cas,
    ...statCache ? { statCache } : {},
    summary: { workspace: treeSummary(workspace), ...resources ? { resources: treeSummary(resources) } : {} },
    workspace,
    ...resources ? { resources } : {}
  };
}

// src/rebuild.ts
import { existsSync as existsSync29, mkdirSync as mkdirSync34, readFileSync as readFileSync26, renameSync as renameSync20, writeFileSync as writeFileSync28 } from "node:fs";
import { dirname as dirname38, join as join81, resolve as resolve39 } from "node:path";
import { randomUUID as randomUUID23 } from "node:crypto";

// src/sandbox.ts
import { spawn as spawn4 } from "node:child_process";
import { existsSync as existsSync28, mkdtempSync as mkdtempSync19, readdirSync as readdirSync17, readFileSync as readFileSync25, realpathSync as realpathSync30, rmSync as rmSync29, writeFileSync as writeFileSync27 } from "node:fs";
import { createHash as createHash42 } from "node:crypto";
import { dirname as dirname37, join as join80, resolve as resolve38 } from "node:path";
import { tmpdir as tmpdir15 } from "node:os";
import { fileURLToPath as fileURLToPath8 } from "node:url";
import { execFileSync as execFileSync6 } from "node:child_process";
function linuxReadMounts(read, write) {
  function cover(path) {
    if (write.includes(path) || !write.some((output) => inside(path, output)))
      return [path];
    return readdirSync17(path, { withFileTypes: true }).flatMap((entry) => {
      const child = join80(path, entry.name);
      if (entry.isSymbolicLink()) {
        let target;
        try {
          target = realpathSync30(child);
        } catch {
          return [];
        }
        if (!read.some((root) => inside(root, target)))
          return [];
      }
      return cover(child);
    });
  }
  return [...new Set(read.flatMap(cover))];
}
function sandboxToolPath(extra = [], platform = process.platform, arch = process.arch, executable = process.execPath) {
  const dirs = [...extra, dirname37(executable)];
  if (platform === "darwin" && arch === "arm64")
    dirs.push("/opt/homebrew/bin");
  dirs.push("/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin");
  return [...new Set(dirs)].join(":");
}
async function runSandboxed(options) {
  if (!["darwin", "linux"].includes(process.platform))
    throw new Error("Capsule tests require an available srt backend on macOS or Linux");
  let cli;
  try {
    await import("@anthropic-ai/sandbox-runtime");
    cli = fileURLToPath8(new URL("./cli.js", import.meta.resolve("@anthropic-ai/sandbox-runtime")));
  } catch {
    throw new Error("Install @anthropic-ai/sandbox-runtime to run --sandbox");
  }
  if (!existsSync28(cli))
    throw new Error("Install @anthropic-ai/sandbox-runtime to run --sandbox");
  if (!options.argv.length)
    throw new Error("A sandbox command is required");
  for (const name of Object.keys(options.env ?? {})) {
    if (/KEY|TOKEN|SECRET|PASSWORD|AUTH|COOKIE|CREDENTIAL/i.test(name))
      throw new Error(`Credentials belong outside the sandbox environment (${name})`);
  }
  const cwd = realpathSync30(resolve38(options.cwd));
  const prefix = join80(tmpdir15(), ".agent-go-srt-");
  const shortControl = process.platform === "linux" && Buffer.byteLength(prefix + "XXXXXX/claude-socks-0000000000000000.sock") > 107;
  const control = realpathSync30(mkdtempSync19(shortControl ? "/tmp/capsule-srt-" : prefix));
  const paths = (values) => [...new Set(values.flatMap((value) => {
    const absolute = resolve38(value);
    return existsSync28(absolute) ? [absolute, realpathSync30(absolute)] : [absolute];
  }))];
  const configFile = join80(control, "policy.json");
  const darwinClt = process.platform === "darwin" && existsSync28("/Library/Developer/CommandLineTools") ? ["/Library/Developer/CommandLineTools"] : [];
  const seccomp = process.platform === "linux" ? resolve38(cli, "../../vendor/seccomp", process.arch, "apply-seccomp") : undefined;
  const allowRead = paths([
    "/System",
    "/usr",
    "/bin",
    "/sbin",
    "/dev",
    "/private/etc",
    ...process.platform === "darwin" ? ["/etc"] : [],
    "/private/var/db/dyld",
    process.execPath,
    "/private/var/select",
    ...darwinClt,
    ...seccomp ? [seccomp] : [],
    cwd,
    control,
    ...options.read ?? []
  ]);
  const allowWrite = paths([control, ...options.write ?? [cwd]]);
  const settings = {
    ...options.allowPty && process.platform === "darwin" ? { allowPty: true } : {},
    ...seccomp ? { seccomp: { applyPath: seccomp } } : {},
    network: {
      allowedDomains: options.networkDomains ?? [],
      deniedDomains: [],
      strictAllowlist: true,
      allowLocalBinding: options.localNetwork ?? false,
      allowUnixSockets: options.unixSockets ?? [],
      ...options.machServices ? { allowMachLookup: options.machServices } : {}
    },
    filesystem: {
      denyRead: ["/"],
      allowRead: process.platform === "linux" ? linuxReadMounts(allowRead, allowWrite) : allowRead,
      allowWrite,
      denyWrite: [configFile]
    }
  };
  writeFileSync27(configFile, JSON.stringify(settings), { mode: 384 });
  const backend = {
    name: "srt",
    version: JSON.parse(readFileSync25(resolve38(cli, "../../package.json"), "utf8")).version,
    platform: process.platform,
    policySha256: createHash42("sha256").update(JSON.stringify(settings)).digest("hex"),
    settings
  };
  const env = {
    PATH: sandboxToolPath(),
    HOME: control,
    TMPDIR: control,
    LANG: "en_US.UTF-8",
    ...process.platform === "linux" ? { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } : {},
    ...darwinClt.length ? { DEVELOPER_DIR: "/Library/Developer/CommandLineTools" } : {},
    BUN_CONFIG_NO_CLEAR_TERMINAL: "1",
    ...options.env
  };
  return new Promise((resolveResult, reject) => {
    const child = spawn4(process.execPath, [
      cli,
      "--settings",
      configFile,
      "--",
      "/usr/bin/env",
      `TMPDIR=${cwd}`,
      "/bin/sh",
      "-c",
      'cd "$1" && shift && exec "$@"',
      "agent-go",
      cwd,
      ...options.argv
    ], {
      cwd: control,
      env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let peakObservedTreeRssBytes = 0, monitorSamples = 0, rssLimitExceeded = false;
    const monitorIntervalMs = options.monitorIntervalMs ?? 25;
    const kill = () => {
      if (child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (error) {
          if (error.code !== "ESRCH")
            throw error;
        }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs ?? 30000);
    const monitor = options.rssLimitBytes ? setInterval(() => {
      try {
        const rows = execFileSync6("ps", ["-axo", "pid=,ppid=,pgid=,rss="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split(`
`).map((line) => line.trim().split(/\s+/).map(Number));
        const members = new Set(child.pid ? [child.pid] : []);
        for (let pass = 0;pass < rows.length; pass++) {
          let changed = false;
          for (const [pid, parent, group] of rows)
            if ((members.has(parent) || group === child.pid) && !members.has(pid)) {
              members.add(pid);
              changed = true;
            }
          if (!changed)
            break;
        }
        const rss = rows.reduce((sum, [pid, , , kilobytes]) => sum + (members.has(pid) ? kilobytes * 1024 : 0), 0);
        monitorSamples++;
        peakObservedTreeRssBytes = Math.max(peakObservedTreeRssBytes, rss);
        if (rss > options.rssLimitBytes) {
          rssLimitExceeded = true;
          kill();
        }
      } catch (error) {
        stderr += `RSS monitor failed: ${String(error)}
`;
        rssLimitExceeded = true;
        kill();
      }
    }, monitorIntervalMs) : undefined;
    const append = (target, chunk) => {
      if (target === "stdout")
        stdout += chunk.toString();
      else
        stderr += chunk.toString();
      if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) > 16777216)
        kill();
    };
    child.stdout.on("data", (chunk) => append("stdout", chunk));
    child.stderr.on("data", (chunk) => append("stderr", chunk));
    child.stdin.on("error", (error) => {
      if (error.code !== "EPIPE")
        reject(error);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      if (monitor)
        clearInterval(monitor);
      rmSync29(control, { recursive: true, force: true });
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (monitor)
        clearInterval(monitor);
      rmSync29(control, { recursive: true, force: true });
      resolveResult({ stdout, stderr, exitCode: code ?? 1, timedOut, backend, resources: { peakObservedTreeRssBytes, rssLimitBytes: options.rssLimitBytes, rssLimitExceeded, monitorSamples, monitorIntervalMs } });
    });
    child.stdin.end(options.input ?? "");
  });
}

// src/rebuild.ts
function verifyFingerprint(workspace, expected) {
  const actual = fingerprintFile(policyFile(workspace, expected.path));
  if (actual.sha256 !== expected.sha256 || actual.bytes !== expected.bytes)
    throw new Error(`Rebuild fingerprint differs ${expected.path}`);
}
function prepareOutputDirectories(workspace, manifest, contract) {
  return contract.paths.map((path) => {
    const target = policyFile(workspace, path);
    const decision = manifest.entries.find((entry) => entry.path === path && entry.rebuild?.id === contract.id);
    mkdirSync34(decision.kind === "directory" ? target : dirname38(target), { recursive: true });
    return target;
  });
}
async function rebuildFromRecovery(recoveryFile, options) {
  if (options.sandbox !== true)
    throw new Error("Rebuild execution requires --sandbox");
  const descriptor = JSON.parse(readFileSync26(recoveryFile, "utf8"));
  if (typeof descriptor.workspace !== "string")
    throw new Error("Recovery descriptor needs a workspace");
  const workspace = resolve39(descriptor.workspace);
  const reference = descriptor.policyManifest ?? descriptor.policy;
  let value = reference;
  if (typeof reference === "string") {
    const path = resolve39(dirname38(recoveryFile), reference);
    if (!inside(dirname38(recoveryFile), path))
      throw new Error("Recovery policy path escapes its directory");
    value = JSON.parse(readFileSync26(path, "utf8"));
  }
  const manifest = validatePolicyManifest(value);
  const selected = options.ids ? manifest.rebuilds.filter((contract) => options.ids.includes(contract.id)) : manifest.rebuilds;
  if (options.ids?.some((id) => !manifest.rebuilds.some((contract) => contract.id === id)))
    throw new Error("Unknown rebuild id");
  for (const entry of manifest.entries.filter((entry) => entry.action === "reference"))
    verifyReference(workspace, entry);
  const executions = [];
  const destination = join81(dirname38(recoveryFile), "rebuild-verification.json");
  const record = (status, error) => {
    const result = {
      version: 1,
      operation: "sandbox-rebuild",
      status,
      workspace,
      image: descriptor.image,
      completedAt: new Date().toISOString(),
      executions,
      ...error ? { error } : {}
    };
    const temporary = `${destination}.${randomUUID23()}.tmp`;
    writeFileSync28(temporary, JSON.stringify(result, null, 2) + `
`, { flag: "wx", mode: 384 });
    renameSync20(temporary, destination);
    return result;
  };
  try {
    for (const contract of selected) {
      for (const fingerprint of contract.locks)
        verifyFingerprint(workspace, fingerprint);
      const writable = prepareOutputDirectories(workspace, manifest, contract);
      const cwd = policyFile(workspace, contract.cwd);
      if (!existsSync29(cwd))
        throw new Error(`Missing rebuild working directory ${contract.cwd}`);
      const result = await runSandboxed({
        argv: contract.argv,
        cwd,
        read: [workspace, ...options.read ?? []],
        write: writable,
        timeoutMs: options.timeoutMs ?? 120000
      });
      if (result.timedOut || result.exitCode !== 0)
        throw new Error(`Sandbox rebuild ${contract.id} failed with exit ${result.exitCode}${result.timedOut ? " (timeout)" : ""}`);
      for (const fingerprint of contract.locks)
        verifyFingerprint(workspace, fingerprint);
      for (const fingerprint of contract.outputs)
        verifyFingerprint(workspace, fingerprint);
      executions.push({ id: contract.id, verifiedOutputs: contract.outputs, exitCode: result.exitCode, sandbox: result.backend });
    }
    return record("verified");
  } catch (error) {
    record("failed", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

// src/cli.ts
var jsonErrors = process.argv.slice(2).includes("--json");
try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split(".").map(Number);
    if (major < 1 || major === 1 && minor < 4)
      throw new Error("Capsule requires Bun >=1.4");
  }
  const options = { help: { type: "boolean" }, watch: { type: "boolean" }, sandbox: { type: "boolean" }, "force-unknown": { type: "boolean" }, "estimate-cas": { type: "boolean" }, "no-tool-rewrite": { type: "boolean" } };
  for (const key of ["skills", "dsh-desktop", "pi", "antigravity", "include-ephemeral", "strict-symlinks", "prune-incoming", "dry-run", "public", "here", "in-place", "isolated-state", "pick", "strict-single", "verify-all", "no-stat-cache", "allow-active-caller-turn"])
    options[key] = { type: "boolean" };
  options.include = { type: "string", multiple: true };
  options.output = { type: "string", short: "o" };
  for (const key of ["out", "workspace-mode", "turns", "max-tool-output-bytes", "attach", "on-conflict", "deny-terms", "bindings", "host", "port", "from", "expected", "base", "harness", "runtime", "session", "workspace", "store", "resources", "ref", "parent", "view", "leaf", "into", "target", "to", "interval", "large-file-bytes", "recovery", "target-tools", "caller-id", "dsh-profile"]) {
    options[key] = { type: "string" };
  }
  options.json = { type: "boolean" };
  options.all = { type: "boolean" };
  const args = process.argv.slice(2);
  let selector;
  for (let i = 0;i < args.length && args[i] !== "--"; i++) {
    if (args[i].startsWith("--pick=")) {
      selector = args[i].slice(7);
      args[i] = "--pick";
    } else if (args[i] === "--pick" && args[i + 1] && !args[i + 1].startsWith("-"))
      selector = args.splice(i + 1, 1)[0];
  }
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  jsonErrors = Boolean(values.json);
  const [verb, argument] = positionals;
  const command = verb === "switch" ? "eject" : verb;
  if (values.help || command === "help") {
    console.log(helpText(command === "help" ? argument : command, !!values.all));
    process.exit(0);
  }
  const interactiveTerminal = !values.json && process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY;
  const importInput = interactiveTerminal && ["load", "open"].includes(command) && argument && positionals.length === 2 && Object.keys(values).length === 0 && (/^https?:\/\//.test(argument) || /\.(?:capsule|agb)$/i.test(argument) && statSync23(argument, { throwIfNoEntry: false })?.isFile()) ? argument : undefined;
  if (interactiveTerminal && (importInput !== undefined || !command && process.argv.length === 2 || ["save", "pack"].includes(command) && !argument && process.argv.length === 3 || ["load", "open"].includes(command) && !argument && process.argv.length === 3 || ["eject", "migrate"].includes(command) && !argument && process.argv.length === 3)) {
    await runInteractive({ action: ["save", "pack"].includes(command) ? "export" : ["load", "open"].includes(command) ? "import" : undefined, input: importInput });
    process.exit(0);
  }
  if (!command) {
    const card = welcome();
    console.log(values.json ? JSON.stringify(card) : welcomeText(card));
    process.exit(0);
  }
  if (command === "transport-stdio") {
    await serveSSHStdio();
    process.exit(0);
  }
  const required = (name) => {
    const value = values[name];
    if (typeof value !== "string" || !value)
      throw new Error(`Missing --${name}`);
    return value;
  };
  const optional = (name) => typeof values[name] === "string" ? values[name] : undefined;
  const dshProfile = optional("dsh-profile") === undefined ? undefined : dshProfile2(optional("dsh-profile"));
  if (dshProfile && command !== "setup" && (!["open", "load", "grab", "eject"].includes(command) || (optional("to") ?? optional("target")) !== "dsh" || values["isolated-state"]))
    throw new Error("--dsh-profile applies to setup or native migration with --to dsh.");
  if (command === "setup" && values["dsh-desktop"] && dshProfile === "web")
    throw new Error("Choose --dsh-desktop or --dsh-profile web.");
  const harness = (name) => {
    const value = optional(name);
    if (value !== undefined && !isHarness(value))
      throw new Error(`Invalid --${name}`);
    return value;
  };
  const workspaceHandoff = ["open", "load"].includes(command) && !!optional("attach") && (optional("to") ?? optional("target")) === "antigravity";
  if (workspaceHandoff && (values["isolated-state"] || values["no-tool-rewrite"] || values["target-tools"] || optional("on-conflict") === "skip-workspace"))
    throw new Error("Antigravity workspace handoff installs skills and rules. Use --on-conflict fail or backup.");
  if (!workspaceHandoff && ["open", "load", "grab", "clone", "eject", "migrate"].includes(command)) {
    const target = optional("target");
    if (target)
      requireReceiver(target);
    const to = optional("to");
    const isStoreTransfer = command === "eject" || command === "migrate";
    if (to && (!isStoreTransfer || !target && !values.from && isHarness(to)))
      requireReceiver(to);
  }
  if (values.pick && values["strict-single"])
    throw new Error("Select either --pick or --strict-single");
  if ((values.pick || values["strict-single"]) && (optional("session") || !["save", "pack", "migrate", "eject", "sync", "grab"].includes(command))) {
    throw new Error("--pick and --strict-single apply to session discovery");
  }
  const selfCapture = !!values["allow-active-caller-turn"];
  if (optional("caller-id") && !selfCapture)
    throw new Error("--caller-id requires --allow-active-caller-turn");
  if (selfCapture && (!["save", "pack", "eject"].includes(command) || command === "eject" && argument || values.pick || values["strict-single"] || values.session || values.view || values.leaf || values.from))
    throw new Error("--allow-active-caller-turn requires capture of the current caller with pack, save or eject");
  const project = () => {
    const found = resolveWorkspace2(optional("workspace"));
    if (found.ascended && !values.json)
      console.error("Using project root " + found.workspace);
    return found.workspace;
  };
  if (command === "setup") {
    if (argument)
      throw new Error("Usage: cap setup");
    const setup = setupCapsule({ antigravity: !!values.antigravity, skills: !!values.skills, dshDesktop: !!values["dsh-desktop"], pi: !!values.pi, dshProfile });
    console.log(values.json ? JSON.stringify(setup) : setupText(setup));
    process.exit(0);
  }
  if (command === "recent") {
    if (argument)
      throw new Error("Usage: cap recent [--json]");
    const rows = await recentSessions2();
    rememberCliRecent(rows);
    console.log(values.json ? JSON.stringify({ sessions: rows }) : recentText(rows).split(`
`).slice(0, rows.length ? -1 : undefined).join(`
`));
    process.exit(0);
  }
  if (command === "sessions") {
    const workspace = project();
    let unattributed = 0;
    const candidates = await discoverSessions2(workspace, { harness: harness("harness"), includeSkipped: true, onUnattributed: () => unattributed++ });
    if (values.json)
      console.log(JSON.stringify({ workspace, unattributed, sessions: candidates.map((row, index) => ({ ...row, index: index + 1, status: row.skipped ? "skipped" : "ready" })) }, null, 2));
    else {
      console.log(sessionList(candidates));
      if (unattributed)
        console.log("Skipped " + unattributed + " unreadable session file(s) with no identifiable workspace.");
    }
    process.exit(0);
  }
  const image = () => {
    if (!argument)
      throw new Error("Image or ref is required");
    return argument;
  };
  if ((values["no-tool-rewrite"] || optional("target-tools")) && !["load", "open", "migrate", "eject", "clone"].includes(command)) {
    throw new Error("--no-tool-rewrite and --target-tools apply to open, load, eject and migrate");
  }
  if (values.public && !["push", "pack", "save", "distill"].includes(command) && !(command === "bundle" && argument === "create"))
    throw new Error("--public applies to push, pack, distill or bundle create");
  if (optional("deny-terms") && !values.public && command !== "audit-share" && command !== "hub")
    throw new Error("--deny-terms requires audit-share or --public");
  const forceScan = values["verify-all"] || values["no-stat-cache"];
  if (forceScan && !(["save", "pack"].includes(command) || command === "plan" && values["estimate-cas"] || ["sync", "migrate", "eject"].includes(command) && !argument && !values.from)) {
    throw new Error("--verify-all and --no-stat-cache apply to capture or plan --estimate-cas");
  }
  const statCache = !forceScan;
  const capturePolicy = { includeEphemeral: Boolean(values["include-ephemeral"]), strictSymlinks: Boolean(values["strict-symlinks"]) };
  const shareOptions = { public: !!values.public, denyTerms: optional("deny-terms") ? readDenyTerms2(required("deny-terms")) : undefined };
  const mode = optional("workspace-mode");
  if (mode && !["full", "skeleton", "none"].includes(mode))
    throw new Error("Invalid workspace mode");
  const include = values.include;
  const conflict = optional("on-conflict");
  if (conflict && !["fail", "backup", "skip-workspace"].includes(conflict))
    throw new Error("Invalid attach conflict action");
  if ((conflict || values.attach) && (!["load", "open", "clone"].includes(command) || !values.attach))
    throw new Error("Overlay options require open, load or clone --attach");
  const loadOptions = {
    attach: optional("attach"),
    onConflict: conflict,
    rewriteBuiltins: !values["no-tool-rewrite"],
    dshProfile,
    ...optional("target-tools") ? { availableTargetTools: optional("target-tools").split(",").map((name) => name.trim()) } : {}
  };
  if (command === "rebuild") {
    if (!values.sandbox)
      throw new Error("Explicit --sandbox is required to execute rebuild declarations");
    console.log(JSON.stringify(await rebuildFromRecovery(required("recovery"), { sandbox: true }), null, 2));
    process.exit(0);
  }
  if (command === "plan") {
    console.log(JSON.stringify(planWorkspace({
      ...capturePolicy,
      workspace: project(),
      resources: optional("resources"),
      estimateCAS: !!values["estimate-cas"],
      store: storePath2(optional("store")),
      statCache,
      ...optional("large-file-bytes") ? { largeFileBytes: Number(optional("large-file-bytes")) } : {}
    }), null, 2));
    process.exit(0);
  }
  if ((command === "audit-share" || command === "inspect") && argument && /\.(?:capsule|agb)$/i.test(argument) && existsSync30(argument)) {
    const result = await withBundle(argument, optional("store") ? new Store10(required("store")) : undefined, (store, id) => command === "inspect" ? inspectImage2(store, id) : auditShare2(store, id, shareOptions));
    console.log(JSON.stringify(result, null, 2));
    process.exit("passed" in result && !result.passed ? 1 : 0);
  }
  let promptedSession;
  if (values.pick && selector === undefined && command !== "grab") {
    if (!process.stdin.isTTY || !process.stderr.isTTY)
      throw new Error("--pick needs an interactive terminal");
    promptedSession = await selectSession(await discoverSessions2(project(), { harness: harness("harness"), includeSkipped: true }));
    if (!promptedSession)
      process.exit(0);
  }
  const storePath = storeDirectory2(optional("store"));
  const store = new Store10(storePath);
  if (command === "grab") {
    const target = harness("to");
    if (!argument || !target || positionals.length !== 2 || values.pick && !selector || values["strict-single"])
      throw new Error("Usage: cap grab PROJECT|FILE.capsule --to HARNESS [--pick ID]");
    const numeric = /^[1-9]\d*$/.test(argument);
    if (numeric && selector)
      throw new Error("Choose a recent number or a project with --pick.");
    const selected = numeric ? await cliRecentSelection(Number(argument)) : undefined;
    const received = await grab(store, argument, target, project(), { pick: selector, selected, dshProfile });
    console.log(values.json ? JSON.stringify(received) : grabText(received));
    process.exit(0);
  }
  const token = process.env.CAPSULE_REGISTRY_TOKEN ?? process.env.AGENT_GO_REGISTRY_TOKEN;
  const expectedArg = optional("expected");
  const expected = expectedArg === "absent" ? null : expectedArg;
  if (typeof expected === "string")
    assertHash2(expected);
  const distributionRef = () => {
    const ref = optional("ref") ?? (/^[a-f0-9]{64}$/.test(image()) ? "latest" : image());
    assertDistributionRef2(ref);
    return ref;
  };
  const capture = async (positionalRef) => {
    const requestedWorkspace = project();
    let workspace = requestedWorkspace;
    let selectedHarness = harness("harness");
    let session = optional("session");
    let workspaceAlias;
    let verifySelection;
    let activeCaller;
    if (selfCapture) {
      const candidate = selectCaller(selectedHarness, optional("caller-id"), workspace, process.argv.slice(2));
      workspace = candidate.workspace;
      session = candidate.session;
      selectedHarness = candidate.harness;
      workspaceAlias = candidate.workspaceAlias;
      activeCaller = candidate.caller;
    } else if (!session) {
      const sessions = promptedSession ? [promptedSession] : await discoverSessions2(workspace, { harness: selectedHarness, includeSkipped: true });
      if (!values.pick && sessions.length && sessions.every((row) => row.skipped))
        throw new Error(sessionList(sessions));
      let candidate;
      if (promptedSession)
        candidate = promptedSession;
      else if (selector !== undefined)
        candidate = pickDiscovered2(sessions, selector);
      else
        candidate = selectDiscovered(sessions, !!values["strict-single"]);
      workspace = candidate.workspace;
      assertSessionUnchanged2(candidate);
      workspaceAlias = candidate.association !== "runtime_workspace_roots" && candidate.nativeCwd !== workspace ? candidate.nativeCwd : undefined;
      const selected = candidate;
      verifySelection = () => assertSessionUnchanged2(selected);
      selectedHarness = candidate.harness;
      session = candidate.session;
      if (!values.json && !process.stdout.isTTY)
        console.error(`Selected ${selectedHarness} session ${candidate.id} in ${workspace}`);
    }
    if (!selectedHarness)
      throw new Error("Pass --harness when supplying an explicit --session");
    if (positionalRef && optional("ref") && positionalRef !== optional("ref"))
      throw new Error("Conflicting save reference names");
    const ref = positionalRef ?? optional("ref") ?? workspaceReference(requestedWorkspace);
    assertDistributionRef2(ref);
    return {
      ...capturePolicy,
      harness: selectedHarness,
      verifySelection,
      workspaceAlias,
      activeCaller,
      statCache,
      workspaceMode: mode,
      include,
      runtime: optional("runtime"),
      session: resolve40(session),
      workspace,
      resources: optional("resources"),
      ref,
      parent: optional("parent"),
      view: optional("view"),
      leaf: optional("leaf")
    };
  };
  const hasStoredRef = (value) => Boolean(value) && value !== "." && value !== ".." && !/[/\\\x00-\x1f]/.test(value) && store.readRef(value) !== null;
  const here = !!(values.here || values["in-place"]);
  if (here && (values.into || values.attach || values["isolated-state"]))
    throw new Error("--here needs a live in-place restore");
  if ((here || values["isolated-state"]) && !["open", "load", "eject"].includes(command))
    throw new Error("Desktop restore options apply to open, load, eject and switch");
  const restore = (id, target, legacyDirectory, boundWorkspace) => {
    if (values["isolated-state"] || command === "migrate")
      return load2(store, id, legacyDirectory, target, loadOptions);
    return desktopRestore2(store, id, target, boundWorkspace ?? project(), optional("into"), here || command === "eject", loadOptions);
  };
  let result;
  switch (command) {
    case "doctor": {
      const report = doctor(store);
      result = report;
      if (!report.store.valid)
        process.exitCode = 1;
      break;
    }
    case "serve": {
      const port = Number(optional("port") ?? 8787);
      if (!Number.isInteger(port) || port < 0 || port > 65535)
        throw new Error("Invalid TCP port");
      const server = serveRegistry(store, {
        hostname: optional("host"),
        port,
        readToken: process.env.CAPSULE_REGISTRY_READ_TOKEN ?? process.env.AGENT_GO_REGISTRY_READ_TOKEN,
        writeToken: process.env.CAPSULE_REGISTRY_WRITE_TOKEN ?? process.env.AGENT_GO_REGISTRY_WRITE_TOKEN
      });
      await server.ready;
      console.log(JSON.stringify({ protocol: "capsule/registry/1", url: server.url }));
      await new Promise((done) => {
        const stop = () => {
          server.stop();
          done();
        };
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
      });
      result = server.counters;
      break;
    }
    case "push":
      result = await pushRegistry(store, image(), required("to"), distributionRef(), { token, expected, ...shareOptions });
      break;
    case "hub": {
      if (argument !== "build")
        throw new Error("Use hub build [REF ...] --out DIRECTORY");
      result = await buildHub(store, required("out"), positionals.slice(2), shareOptions.denyTerms);
      break;
    }
    case "pull":
    case "clone": {
      if (values.to && values.target && values.to !== values.target)
        throw new Error("Conflicting --to and --target harness names");
      const into = command === "clone" ? optional("into") ?? (values.attach ? defaultAttachDestination(required("attach")) : required("into")) : undefined;
      const target = harness("to") ?? harness("target");
      if (into && existsSync30(into))
        throw new Error("Destination already exists");
      const isStatic = /^https?:\/\//.test(image());
      if (isStatic && values.from)
        throw new Error("The archive URL already specifies the origin");
      const received = isStatic ? await pullHub2(store, image(), optional("ref"), expected) : await pullRegistry(store, image(), required("from"), distributionRef(), { token, expected });
      if (into) {
        const restored = load2(store, received.image, into, target, loadOptions);
        result = { ...received, restored, resume: resumeCommand2(restored, restored.image, store.root) };
      } else
        result = received;
      break;
    }
    case "bundle": {
      const operand = positionals[2];
      if (!operand)
        throw new Error("Bundle create requires an image; unbundle requires an input file");
      if (argument === "create")
        result = await createBundle2(store, operand, required("output"), optional("base"), shareOptions);
      else if (argument === "unbundle")
        result = await unbundle2(store, operand, { ref: optional("ref"), expected });
      else
        throw new Error("Use bundle create or bundle unbundle");
      break;
    }
    case "store": {
      if (argument === "gc")
        result = collectStore2(store, { pruneIncoming: !!values["prune-incoming"], dryRun: !!values["dry-run"] });
      else if (argument === "fsck") {
        const report = store.fsck();
        result = report;
        if (!report.valid)
          process.exitCode = 1;
      } else if (argument === "unlock") {
        if (!positionals[2])
          throw new Error("Ref name is required");
        result = store.unlock(positionals[2], !!values["force-unknown"]);
      } else
        throw new Error("Use store fsck, store gc or store unlock");
      break;
    }
    case "pack":
    case "save": {
      const output = optional("output");
      if (command === "pack" && !selfCapture && output && argument && !values.pick && !values["strict-single"] && !optional("session") && !optional("harness")) {
        const stored = Boolean(hasStoredRef(argument) || /^[a-f0-9]{64}$/.test(argument) && existsSync30(store.objectPath(argument)));
        let hasLiveSession = false;
        if (stored) {
          try {
            hasLiveSession = (await discoverSessions2(project())).length > 0;
          } catch {
            hasLiveSession = false;
          }
        }
        if (stored && !hasLiveSession) {
          const archive = resolve40(output);
          const bundle = await createBundle2(store, argument, archive, optional("base"), shareOptions);
          result = {
            ...bundle,
            ...hasStoredRef(argument) ? { ref: argument } : {},
            archive,
            openCommand: "cap open " + shellWord2(output)
          };
          break;
        }
      }
      const options = await capture(argument);
      const saved = save2(store, options);
      const ref = options.ref;
      const bundle = output ? await createBundle2(store, saved.image, resolve40(output), optional("base"), shareOptions) : undefined;
      result = {
        ...saved,
        ref,
        source: { harness: options.harness, version: store.image(saved.image).harnessVersion, session: options.session, workspace: options.workspace },
        ...output && bundle ? { archive: resolve40(output), bundle } : {},
        openCommand: "cap open " + shellWord2(output ?? ref) + (!output && optional("store") ? " --store " + shellWord2(store.root) : ""),
        loadCommand: "capsule open " + shellWord2(ref) + (optional("store") ? " --store " + shellWord2(store.root) : "")
      };
      break;
    }
    case "distill": {
      const distilled = distill2(store, image(), { ref: optional("ref"), workspaceMode: mode, include, turns: optional("turns"), leaf: optional("leaf"), maxToolOutputBytes: optional("max-tool-output-bytes") === undefined ? undefined : Number(required("max-tool-output-bytes")) });
      const output = optional("output");
      if (output) {
        const archive = resolve40(output);
        const bundle = await createBundle2(store, distilled.image, archive, optional("base"), shareOptions);
        result = { ...distilled, archive, bundle };
      } else
        result = distilled;
      break;
    }
    case "open":
    case "load": {
      if (values.to && values.target && values.to !== values.target)
        throw new Error("Conflicting --to and --target harness names");
      const selectedTarget = harness("to") ?? harness("target");
      const openImage = async (id, destination) => {
        if (workspaceHandoff)
          return attachAntigravityWorkspace(store, id, required("attach"), destination, conflict);
        const restored = await restore(id, selectedTarget, destination);
        return { ...restored, resume: resumeCommand2(restored, restored.image, store.root) };
      };
      const selector = argument ?? workspaceReference(project());
      if (/^https?:\/\//.test(selector)) {
        if (values.from)
          throw new Error("The archive URL already specifies the origin");
        const explicitInto = optional("into") ?? (values.attach ? defaultAttachDestination(required("attach")) : undefined);
        if (explicitInto && existsSync30(explicitInto))
          throw new Error("Destination already exists");
        const received = await pullHub2(store, selector, optional("ref"), expected);
        const destination = explicitInto ?? restoreDestination2(received.ref ?? received.image);
        const opened = await openImage(received.image, destination);
        result = { ...received, ...opened, restored: opened };
        break;
      }
      const isArchiveFile = /\.(?:capsule|agb)$/i.test(selector) && !hasStoredRef(selector) || command === "open" && !hasStoredRef(selector) && existsSync30(selector) && statSync23(selector).isFile();
      if (isArchiveFile) {
        const explicitInto = optional("into") ?? (values.attach ? defaultAttachDestination(required("attach")) : undefined);
        if (explicitInto && existsSync30(explicitInto))
          throw new Error("Destination already exists");
        const imported = await unbundle2(store, resolve40(selector), { ref: optional("ref"), expected });
        const destination = explicitInto ?? restoreDestination2(optional("ref") ?? imported.image);
        const opened = await openImage(imported.image, destination);
        result = { ...imported, ...opened, restored: opened };
        break;
      }
      const into = optional("into") ?? (values.attach ? defaultAttachDestination(required("attach")) : restoreDestination2(selector));
      result = await openImage(selector, into);
      break;
    }
    case "fork":
      result = fork2(store, image(), optional("ref"));
      break;
    case "sync": {
      const from = optional("from");
      if (from) {
        if (optional("to") || optional("session") || values.watch)
          throw new Error("--from selects a single SSH pull");
        result = await pullSSH(store, from, image(), { ref: optional("ref"), expected });
        break;
      }
      const to = required("to");
      if (to.includes("://") && !to.startsWith("ssh://"))
        throw new Error("Use push for an HTTP registry");
      const target = to.startsWith("ssh://") ? undefined : new Store10(to);
      if (target && expected !== undefined)
        throw new Error("--expected requires a distribution transport");
      let captureOptions = !argument || optional("session") ? await capture() : undefined;
      if (captureOptions && optional("session") && !optional("ref"))
        captureOptions.ref = "latest";
      const imageOrRef = captureOptions ? captureOptions.ref : image();
      const ref = captureOptions?.ref ?? optional("ref");
      let lastCheckpoint;
      let remoteExpected = expected;
      const synchronize = async () => {
        if (captureOptions) {
          if (values.watch && !optional("session"))
            captureOptions = await capture();
          const state = statSync23(captureOptions.session, { bigint: true });
          const checkpoint = `${captureOptions.session}:${state.ino}:${state.size}:${state.mtimeNs}:${state.ctimeNs}`;
          if (!values.watch || checkpoint !== lastCheckpoint) {
            save2(store, captureOptions);
            lastCheckpoint = checkpoint;
          }
        }
        if (target)
          return sync2(store, target, imageOrRef, ref);
        const update = await syncSSH(store, to, imageOrRef, { ref, expected: remoteExpected });
        if (ref)
          remoteExpected = update.image;
        return update;
      };
      if (!values.watch) {
        result = await synchronize();
        break;
      }
      const interval = Number(optional("interval") ?? 1000);
      if (!Number.isFinite(interval) || interval < 100)
        throw new Error("--interval must be at least 100 milliseconds");
      const controller = new AbortController;
      const stop = () => controller.abort();
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      let previous;
      try {
        while (!controller.signal.aborted) {
          try {
            const update = await synchronize();
            if (update.image !== previous)
              console.log(JSON.stringify(update));
            previous = update.image;
          } catch (error) {
            if (error instanceof Error && /Ref changed concurrently/i.test(error.message))
              throw error;
            console.error(JSON.stringify({ retrying: true, error: error instanceof Error ? error.message : String(error) }));
          }
          try {
            await setTimeout2(interval, undefined, { signal: controller.signal });
          } catch (error) {
            if (!controller.signal.aborted)
              throw error;
          }
        }
      } finally {
        process.removeListener("SIGINT", stop);
        process.removeListener("SIGTERM", stop);
      }
      process.exit(0);
    }
    case "eject":
    case "migrate": {
      const quickTarget = !values.target && !values.from && isHarness(optional("to")) ? harness("to") : !values.to && !values.into && !values.from && isHarness(optional("target")) ? harness("target") : undefined;
      if (quickTarget) {
        if (argument && optional("session"))
          throw new Error("Select a saved image or a session to capture");
        let id = argument, boundWorkspace;
        if (!id) {
          const options = await capture();
          if (command === "eject" && !values.into && !values["isolated-state"]) {
            boundWorkspace = options.workspace;
            options.localHandoff = true;
            options.statCache = false;
            options.workspaceMode = "none";
            options.ref = optional("ref");
          }
          id = save2(store, options).image;
        }
        const restored = await restore(id, quickTarget, optional("into") ?? restoreDestination2(id), boundWorkspace);
        result = { image: restored.image, restored, resume: resumeCommand2(restored, restored.image, store.root) };
        break;
      }
      const into = required("into");
      if (argument && optional("session"))
        throw new Error("Select a saved image or a session to capture");
      const targetHarness = harness("target");
      const from = optional("from");
      const opts = { ref: optional("ref"), expected, into, target: targetHarness, loadOptions };
      if (from) {
        if (optional("to") || optional("session"))
          throw new Error("--from restores a remote SSH image locally");
        result = await pullSSH(store, from, image(), { ...opts, into: resolve40(into) });
      } else {
        const to = required("to");
        if (to.includes("://") && !to.startsWith("ssh://"))
          throw new Error("Use clone or open to restore from an HTTP endpoint");
        const id = argument ? image() : save2(store, await capture()).image;
        if (to.startsWith("ssh://"))
          result = await syncSSH(store, to, id, opts);
        else {
          if (expected !== undefined)
            throw new Error("--expected requires a distribution transport");
          const target = new Store10(to);
          const transfer = sync2(store, target, id, opts.ref);
          result = { ...transfer, restored: load2(target, transfer.image, into, targetHarness, loadOptions) };
        }
      }
      break;
    }
    case "inspect":
      result = inspectImage2(store, image());
      break;
    case "diff":
      if (!positionals[2])
        throw new Error("Two image selectors are required");
      result = diffImages2(store, image(), positionals[2]);
      break;
    case "audit-share": {
      const report = auditShare2(store, image(), shareOptions);
      result = report;
      if (!report.passed)
        process.exitCode = 1;
      break;
    }
    case "preflight-external":
      result = await preflightExternal2(store, image(), required("bindings"));
      break;
    default:
      throw new Error(`Unknown command ${command}`);
  }
  if (process.stdout.isTTY && !values.json && ["pack", "open", "load", "eject"].includes(command)) {
    const output = result;
    if (workspaceHandoff) {
      const workspace = result;
      console.log("\u2713 Attached Antigravity workspace resources in " + workspace.workspace);
      console.log("  Receipt  " + workspace.directory + "/recovery.json");
      console.log("\u2192 " + workspace.resume);
    } else if (command === "pack") {
      console.log("\u2713 Packed capsule  " + (output.ref ?? output.image));
      if (output.source)
        console.log("  " + output.source.harness + " " + (output.source.version ?? "") + " \xB7 " + output.source.workspace);
      if (output.archive)
        console.log("  " + output.archive);
      const skipped = output.report?.skippedExternalSymlinks;
      if (skipped?.length)
        console.log("  Skipped " + skipped.length + " external symlink(s), e.g. " + JSON.stringify(skipped[0]));
      console.log("\u2192 Continue with cap open " + shellWord2(output.ref ?? output.image) + " --to <harness>");
    } else {
      const recovery = output.restored ?? result;
      const status = "registration" in recovery ? recovery.registration.status : undefined;
      console.log((status === "queued" ? "\u2026 Queued for " : "\u2713 Restored ") + recovery.harness + " session  " + recovery.sessionId);
      console.log("  Workspace  " + recovery.workspace);
      console.log("  Recovery   " + recovery.directory + "/recovery.json");
      console.log("\u2192 " + output.resume);
    }
  } else
    console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const detail = scrubText3(error instanceof Error ? error.message : String(error)).text;
  if (process.stderr.isTTY && !jsonErrors) {
    let message = detail;
    if (/^Attach (?:file\/directory )?conflict: /.test(detail))
      message = "A file already exists at " + detail.slice(detail.indexOf(": ") + 2) + ". Choose another folder or resolve the conflict and retry.";
    console.error("\u2717 " + message);
  } else
    console.error(JSON.stringify({ error: detail }));
  process.exitCode = 1;
}
