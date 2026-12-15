import {verifiedVersions} from '../src/harness-compatibility.ts';
import {harnessCatalog, registeredHarnesses} from '../src/harnesses/catalog.ts';
import sdk from '../benchmark/capabilities/antigravity-active-caller.json';
import cli from '../benchmark/capabilities/antigravity-cli-caller.json';
import manifest from '../package.json';

const {GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_SHA} = process.env;
if (!GITHUB_SERVER_URL || !GITHUB_REPOSITORY || !GITHUB_SHA) throw new Error('Missing release source');
const docs = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/blob/${GITHUB_SHA}/docs`;

console.log('## Compatibility matrix\n');
console.log('| Client | Reference version | Session export | Native session import |');
console.log('| --- | --- | --- | --- |');
for (const id of registeredHarnesses) {
  const {displayName, canReceive} = harnessCatalog[id];
  const client = id === 'dsh' ? displayName + ' (Desktop and Web)' : displayName;
  const version = id === 'antigravity' ? `SDK ${sdk.sdk} · agy ${cli.agyVersion}` :
    id === 'codex' ? 'CLI ' + verifiedVersions.codex : verifiedVersions[id];
  const source = id === 'antigravity' ? 'Full transcripts only' : 'Yes';
  console.log(`| ${client} | ${version} | ${source} | ${canReceive ? 'Yes' : 'No'} |`);
}
console.log(`\nThe Capsule CLI requires Node.js ${manifest.engines.node}.\n`);
console.log(`[Session formats](${docs}/session-formats/README.md) · [Migration results by route](${docs}/MIGRATION-MATRIX.md)\n`);
