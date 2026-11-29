import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { scrubText,isExternalConfigLink } from "./paths.ts";
import type { Store } from "./store.ts";

/** A portable dependency description. Addresses and credentials belong to the receiver. */
export interface ExternalService {
  id: string;
  accountScope: string;
  scopes: string[];
  timeZone: string;
}

const word = (value: unknown) =>
  typeof value === "string" &&
  /^[a-zA-Z0-9][a-zA-Z0-9.:-]{0,79}$/.test(value) &&
  scrubText(value).count === 0;
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const zone = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};
const limit = 64 * 1024;

function readConfig(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const state = fstatSync(fd);
    if (!state.isFile() || state.size > limit)
      throw new Error("Expected a regular service configuration under 64 KiB");
    const data = Buffer.alloc(limit + 1);
    let offset = 0;
    while (offset < data.length) {
      const bytes = readSync(fd, data, offset, data.length - offset, null);
      if (!bytes) break;
      offset += bytes;
    }
    if (offset > limit) throw new Error("Service configuration exceeds 64 KiB");
    return JSON.parse(data.toString("utf8", 0, offset));
  } finally {
    closeSync(fd);
  }
}

export function validateExternalServices(value: unknown): ExternalService[] {
  if (!Array.isArray(value) || value.length > 32) throw new Error("Invalid external service list");
  const names = new Set<string>();
  return value.map((item) => {
    if (
      !object(item) ||
      Object.keys(item).sort().join(",") !== "accountScope,id,scopes,timeZone" ||
      !word(item.id) ||
      names.has(String(item.id)) ||
      !word(item.accountScope) ||
      !zone(item.timeZone) ||
      !Array.isArray(item.scopes) ||
      !item.scopes.length ||
      item.scopes.length > 32 ||
      !item.scopes.every(word) ||
      new Set(item.scopes).size !== item.scopes.length
    )
      throw new Error("Invalid external service declaration");
    names.add(String(item.id));
    return {
      id: String(item.id),
      accountScope: String(item.accountScope),
      scopes: [...item.scopes].sort(),
      timeZone: item.timeZone,
    };
  });
}

export function captureExternalServices(workspace: string): ExternalService[] | undefined {
  let config;
  for (const name of [".capsule-services.json", ".agentgo-services.json"]) {
    try {
      const path=join(workspace,name);
      if(isExternalConfigLink(workspace,path))continue;
      config = readConfig(path);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      throw error;
    }
  }
  if (config === undefined) return undefined;
  if (!object(config) || config.version !== 1 || Object.keys(config).sort().join(",") !== "services,version")
    throw new Error("Unsupported external service manifest");
  return validateExternalServices(config.services);
}

async function readCapability(response: Response) {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Service denied capability preflight (HTTP " + response.status + ")");
  }
  const reader = response.body.getReader(),
    parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error("Capability document exceeds 64 KiB");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = JSON.parse(Buffer.concat(parts, size).toString("utf8"));
  if (!object(body)) throw new Error("Invalid capability document");
  return body;
}

/** Explicit authenticated GET. The portable image cannot select the URL or credential. */
export async function preflightExternal(store: Store, selector: string, bindingsFile: string) {
  const image = store.resolve(selector);
  const declared = validateExternalServices(store.image(image).externalServices ?? []);
  const cfg = readConfig(bindingsFile);
  if (!object(cfg) || cfg.version !== 1 || !object(cfg.bindings))
    throw new Error("Expected receiver service bindings v1");
  const checked = [];
  for (const service of declared) {
    const binding = Object.hasOwn(cfg.bindings, service.id) ? cfg.bindings[service.id] : undefined;
    if (
      !object(binding) ||
      typeof binding.url !== "string" ||
      typeof binding.tokenEnv !== "string" ||
      !/^[A-Z_][A-Z_0-9]*$/.test(binding.tokenEnv)
    )
      throw new Error("Missing receiver binding for " + service.id);
    const url = new URL(binding.url);
    if (
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.protocol !== "https:" &&
        !(url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname)))
    )
      throw new Error("Receiver binding requires HTTPS or loopback HTTP");
    const token = process.env[binding.tokenEnv];
    if (!token || /[\r\n]/.test(token)) throw new Error("Missing receiver credential for " + service.id);
    const base = url.href.replace(/\/?$/, "/");
    let response = await fetch(new URL(".well-known/capsule-capabilities", base), {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) {
      await response.body?.cancel();
      response = await fetch(new URL(".well-known/agent-go-capabilities", base), {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
    }
    const claim = await readCapability(response);
    if (
      claim.version !== 1 ||
      claim.id !== service.id ||
      claim.accountScope !== service.accountScope ||
      !zone(claim.timeZone) ||
      !Array.isArray(claim.scopes) ||
      !service.scopes.every((scope) => (claim.scopes as unknown[]).includes(scope))
    )
      throw new Error("Receiver capability or account scope mismatch for " + service.id);
    checked.push({
      id: service.id,
      accountScope: service.accountScope,
      scopes: service.scopes,
      sourceTimeZone: service.timeZone,
      receiverTimeZone: claim.timeZone,
      timeZoneChanged: service.timeZone !== claim.timeZone,
    });
  }
  return { image, services: checked };
}
