// Read the project preview in a short-lived process. A slow network home or a
// very large history must not hold the initial help screen open.
import {spawnSync} from 'node:child_process';
import {hostLocation} from './host-locations.ts';
import {harnessCatalog, registeredHarnesses} from './harnesses/catalog.ts';
import {resolveWorkspace, type DiscoveredSession} from './session-discovery.ts';

export function welcome() {
  const clients = registeredHarnesses.filter(name => hostLocation(name).detected)
    .map(name => harnessCatalog[name].displayName);
  const {workspace} = resolveWorkspace();
  const result = clients.length ? spawnSync(process.execPath, [process.argv[1], 'sessions', '--workspace', workspace, '--json'], {
    encoding:'utf8', timeout:800, maxBuffer:512 * 1024, killSignal:'SIGKILL',
  }) : undefined;
  let latest: DiscoveredSession | undefined;
  if (result?.status === 0) {
    latest = JSON.parse(result.stdout).sessions.find((row:DiscoveredSession) => !row.skipped);
  }
  return {clients, latest:latest && {harness:latest.harness, title:latest.firstMessage || latest.id},
    scanComplete:!result || result.status === 0};
}

export function welcomeText(card:ReturnType<typeof welcome>) {
  const preview = card.latest ? harnessCatalog[card.latest.harness].displayName + ' · ' + card.latest.title.replace(/[\p{Cc}\p{Cf}]/gu, ' ').slice(0,90)
    : card.scanComplete ? 'No completed conversation found here.' : 'Run cap sessions to finish searching this project.';
  return ['Agent Capsule', 'Detected: ' + (card.clients.join(' · ') || 'no local clients yet'), 'This project: ' + preview, '',
    '  cap setup            Connect your installed clients',
    '  cap sessions         List recent conversations',
    '  cap save 1 work      Snapshot session 1 as image "work"',
    '  cap load work --to dsh  Open image "work" in DeepSeek Harness',
    '  cap --help           All commands and options'].join('\n');
}
