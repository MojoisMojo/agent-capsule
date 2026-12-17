import {verifiedVersions} from '../src/harness-compatibility.ts';
import {harnessCatalog, isHarness, registeredHarnesses} from '../src/harnesses/catalog.ts';
import sdk from '../benchmark/capabilities/antigravity-active-caller.json';
import cli from '../benchmark/capabilities/antigravity-cli-caller.json';
import manifest from '../package.json';
import compatibility from '../compatibility.json';

const {GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_SHA} = process.env;
if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_SHA) throw new Error('Missing release source');
const docs = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/${GITHUB_SHA}/docs`;

for (const id of Object.keys(compatibility)) {
  if (!isHarness(id)) throw new Error(`Unknown client in compatibility.json: ${id}`);
}

console.log('## Compatibility matrix\n');
console.log('Export and import results apply to the baseline. The last column lists individual checks on other versions (— means none recorded).\n');
console.log('| Client | Baseline | Session export | Native session import | Checks on other versions |');
console.log('| --- | --- | --- | --- | --- |');
for (const id of registeredHarnesses) {
  const {displayName, canReceive} = harnessCatalog[id];
  const client = id === 'dsh' ? displayName + ' (Desktop and Web)' : displayName;
  const version = id === 'antigravity' ? `SDK ${sdk.sdk} · agy ${cli.agyVersion}` :
    id === 'codex' ? 'CLI ' + verifiedVersions.codex : verifiedVersions[id];
  const source = id === 'antigravity' ? 'Full transcripts only' : 'Yes';
  const checks = compatibility[id];
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) {
    throw new Error(`Expected a version map for ${id} in compatibility.json`);
  }
  const additional = Object.entries(checks).map(([release, scope]) => {
    if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(release) ||
        typeof scope !== 'string' || !scope.trim() || /[|\r\n]/.test(scope)) {
      throw new Error(`Invalid version or check description for ${id} ${release} in compatibility.json`);
    }
    return `\`${release}\` ${scope.trim()}`;
  }).join('<br>');
  console.log(`| ${client} | ${version} | ${source} | ${canReceive ? 'Yes' : 'No'} | ${additional || '—'} |`);
}
console.log(`\nThe Capsule CLI requires Node.js ${manifest.engines.node}.\n`);
console.log(`[Session formats](${docs}/session-formats/README.md) · [Migration results by route](${docs}/MIGRATION-MATRIX.md)\n`);
