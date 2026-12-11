import {basename} from 'node:path';
import type {DiscoveredSession} from './session-discovery.ts';

export interface SessionFilter {project?: string; grep?: string}

/** A completed, non-empty conversation that belongs to the user, not a helper. */
export function isMainSession(row: DiscoveredSession): boolean {
  return !row.skipped && !row.kind && Boolean(row.firstMessage);
}

export function filterSessions(rows: DiscoveredSession[], filter: SessionFilter, includeInternal = false): DiscoveredSession[] {
  const project = filter.project?.toLowerCase();
  const grep = filter.grep?.toLowerCase();
  const matched = rows.filter(row => {
    if (project !== undefined) {
      const name = basename(row.workspace).toLowerCase();
      if (name !== project && !name.includes(project) && !row.workspace.toLowerCase().includes(project)) return false;
    }
    if (grep !== undefined) {
      const haystack = [row.firstMessage, row.lastMessage, row.id, basename(row.workspace), row.workspace, row.harness]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(grep)) return false;
    }
    return true;
  });
  return includeInternal ? matched : matched.filter(isMainSession);
}

export function ageText(ms: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return minutes + 'm ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago';
  return Math.floor(minutes / 1440) + 'd ago';
}

function title(row: DiscoveredSession): string {
  const text = (row.firstMessage ?? '').replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu, ' ').trim();
  const points = Array.from(text);
  return points.length > 64 ? points.slice(0, 63).join('') + '…' : text || '—';
}

export interface SessionListOptions {
  all: boolean;
  /** Number of matching main sessions found in the scan window. */
  total: number;
  /** True when only the first page is printed. */
  truncated: boolean;
  /** True when the scan stopped at its candidate cap, so total is a lower bound. */
  scanLimited: boolean;
}

export function sessionsText(rows: DiscoveredSession[], options: SessionListOptions): string {
  if (!rows.length) return options.all ? 'No recent main sessions found across projects.' : 'No recent main sessions found in this project.';
  const lines = [
    '#   ID      CLIENT   UPDATED   PROJECT        SUMMARY',
    ...rows.map((row, index) => [
      String(index + 1).padEnd(4),
      row.id.slice(0, 6).padEnd(8),
      row.harness.padEnd(9),
      ageText(row.updatedAtMs ?? row.completedAtMs).padEnd(10),
      basename(row.workspace).slice(0, 14).padEnd(15),
      title(row),
    ].join('')),
  ];
  if (options.truncated) {
    const total = options.scanLimited ? 'at least ' + options.total : String(options.total);
    lines.push('', `Showing ${rows.length} of ${total} recent sessions${options.all ? ' across projects' : ' in this project'}. Use --project, --grep, or -n to narrow.`);
  }
  return lines.join('\n');
}
