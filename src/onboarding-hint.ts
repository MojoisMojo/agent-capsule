import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {harnessCatalog} from './harnesses/catalog.ts';
import {hostLocation} from './host-locations.ts';
import type {Harness} from './types.ts';

const SKILL_HOSTS: readonly Harness[] = ['codex', 'claude', 'antigravity'];

function hasInstalledSkill(id: Harness, state: string, userHome: string): boolean {
  if (id === 'antigravity') {
    return existsSync(join(userHome, '.gemini', 'config', 'skills', 'cap', 'SKILL.md'))
      || existsSync(join(userHome, '.gemini', 'config', 'plugins', 'agent-capsule', 'skills', 'cap', 'SKILL.md'));
  }
  return existsSync(join(state, 'skills', 'capsule', 'SKILL.md'));
}

/** Return detected skill-based hosts that do not yet have Capsule skills installed. */
export function unconfiguredSkillHosts(): Harness[] {
  const userHome = process.env.HOME || homedir();
  const missing: Harness[] = [];
  for (const id of SKILL_HOSTS) {
    const {detected, state} = hostLocation(id);
    if (detected && !hasInstalledSkill(id, state, userHome)) missing.push(id);
  }
  return missing;
}

/** Build a one-time setup tip when detected companion clients lack Capsule skills. */
export function companionSetupHint(locale?: string): string | undefined {
  const missing = unconfiguredSkillHosts();
  if (!missing.length) return undefined;
  const names = missing.map(id => harnessCatalog[id].displayName);
  const zh = (locale ?? Intl.DateTimeFormat().resolvedOptions().locale).startsWith('zh');
  return zh
    ? `提示：检测到本机已安装 ${names.join('、')}，尚未配置 Capsule Skill；输入 /cap setup 可一键打通。`
    : `Tip: ${names.join(', ')} detected on this machine without Capsule skills. Run /cap setup to connect them.`;
}
