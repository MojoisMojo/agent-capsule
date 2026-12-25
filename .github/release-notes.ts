import semver from 'semver';
import {harnessCatalog, isHarness, registeredHarnesses} from '../src/harnesses/catalog.ts';
import sdk from '../benchmark/capabilities/antigravity-active-caller.json';
import manifest from '../package.json';
import compatibility from '../compatibility.json';

const {GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_SHA} = process.env;
if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_SHA) throw new Error('Missing release source');
const docs = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/${GITHUB_SHA}/docs`;

for (const id of Object.keys(compatibility)) {
  if (!isHarness(id)) throw new Error(`Unknown client in compatibility.json: ${id}`);
}

const details: string[] = [];
console.log('## Compatibility matrix\n');
console.log('Baseline shows the latest client release at the time of review. Export and import describe Capsule’s capabilities. Expand the checks below for the scope tested on each version.\n');
console.log('| Client | Baseline | Session export | Native session import | Other tested versions |');
console.log('| --- | --- | --- | --- | --- |');
for (const id of registeredHarnesses) {
  const {displayName, canReceive} = harnessCatalog[id];
  const client = id === 'dsh' ? displayName + ' (Desktop and Web)' : displayName;
  const {baseline, checks} = compatibility[id];
  if (!checks || typeof checks !== 'object' || Array.isArray(checks) ||
      typeof baseline !== 'string' || !Object.hasOwn(checks, baseline)) {
    throw new Error(`Missing baseline checks for ${id} in compatibility.json`);
  }
  const entries = Object.entries(checks);
  for (const [release, scope] of entries) {
    if (semver.valid(release) !== release ||
        typeof scope !== 'string' || !scope.trim() || /[|\r\n]/.test(scope)) {
      throw new Error(`Invalid version or check description for ${id} ${release} in compatibility.json`);
    }
  }
  entries.sort(([a], [b]) => semver.rcompare(a, b));
  const additional = entries.filter(([v]) => v !== baseline).map(([v]) => `\`${v}\``).join(', ');
  const version = id === 'antigravity' ? `agy ${baseline} · SDK ${sdk.sdk}` :
    id === 'codex' ? 'CLI ' + baseline : baseline;
  const source = id === 't3code' ? 'Idle thread text or verified native log' :
    id === 'pi-roam' ? 'Idle main conversation text' :
    id === 'antigravity' ? 'Full transcripts only' : id === 'dsh' ? 'In chat or offline from JSONL' : 'Yes';
  const receiver = id === 't3code' ? 'Via Claude Code or Codex' :
    id === 'pi-roam' ? 'Text via plugin' : canReceive ? 'Yes' : 'No';
  console.log(`| ${client} | ${version} | ${source} | ${receiver} | ${additional || '—'} |`);
  details.push(`**${client}**`, '', ...entries.map(([v, scope]) => `- \`${v}\` — ${scope.trim()}`));
  if (id === 'antigravity') details.push(`- SDK \`${sdk.sdk}\` — Foreground session capture and transfer to Pi on macOS.`);
  details.push('');
}
console.log('\n<details>\n<summary>Compatibility checks by version</summary>\n');
console.log(details.join('\n'));
console.log('</details>');
console.log(`\nThe Capsule CLI requires Node.js ${manifest.engines.node}.\n`);
console.log(`[Session formats](${docs}/session-formats/README.md) · [Migration results by route](${docs}/MIGRATION-MATRIX.md)\n`);
