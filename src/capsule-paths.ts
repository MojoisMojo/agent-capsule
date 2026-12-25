import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

export function capsuleHome(): string {
  const configured = process.env.CAPSULE_HOME || process.env.AGENT_GO_HOME;
  if (configured) return resolve(configured);
  const home = process.env.HOME ? resolve(process.env.HOME) : homedir();
  const primary = join(home, '.capsule');
  const legacy = join(home, '.agent-go');
  if (!existsSync(primary) && existsSync(legacy)) return legacy;
  return primary;
}

export function storePath(explicit?: string, cwd = process.cwd()): string {
  const configured = explicit || process.env.CAPSULE_STORE || process.env.AGENT_GO_STORE;
  if (configured) {
    if (configured.includes('://')) throw new Error('--store is a local directory. Set the endpoint with --from or --to');
    return resolve(cwd, configured);
  }
  return join(capsuleHome(), 'store');
}

export function storeDirectory(explicit?: string, cwd = process.cwd()): string {
  const directory = storePath(explicit,cwd);
  if (!explicit && !process.env.CAPSULE_STORE && !process.env.AGENT_GO_STORE) mkdirSync(directory, { recursive:true, mode:0o700 });
  return directory;
}

export function portableName(value: string): string {
  const stem = basename(value).normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+|[-.]+$/g, '').slice(0, 88);
  return stem || 'project-' + createHash('sha256').update(value).digest('hex').slice(0, 10);
}

export function unusedRef(store:{readRef:(name:string)=>string|null},stem:string){
  let name=stem;
  for(let n=2;store.readRef(name)!==null;n++){
    const suffix='-'+n;
    name=stem.slice(0,128-suffix.length)+suffix;
  }
  return name;
}

export function defaultSaveRef(store:Parameters<typeof unusedRef>[0],workspace:string){
  const stamp=new Date().toISOString().slice(5,16).replaceAll('-','').replace('T','-').replace(':','');
  return unusedRef(store,portableName(workspace)+'-'+stamp);
}

export function workspaceReference(workspace: string): string {
  return portableName(workspace) + '-latest';
}

export function restoreDestination(ref: string): string {
  const parent = join(capsuleHome(), 'restores');
  // Only load creates the private parent, after destination preflight.
  return join(parent, portableName(ref) + '-' + randomUUID());
}
