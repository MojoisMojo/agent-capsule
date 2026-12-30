// npm version has already updated package.json. Validate each target before writing any of them.
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {values: {stage}} = parseArgs({options: {stage: {type: 'boolean'}}});
const root = new URL('../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const {version} = JSON.parse(read('package.json'));
if (!/^\d+\.\d+\.\d+(?:-dev\.[1-9]\d*)?$/.test(version)) throw new Error('Invalid Capsule version');
const updates = new Map();

const badge = 'docs/assets/readme/package.svg';
const label = 'agent-capsule ' + version;
const svg = read(badge).replace(/agent-capsule \d+\.\d+\.\d+(?:-dev\.\d+)?(?=["<])/g, label);
if (!svg.includes(`aria-label="package: ${label}"`) || !svg.includes(`<title>package: ${label}</title>`) ||
    !svg.includes(`>${label}</text>`)) throw new Error('Package badge template changed');
updates.set(badge, svg);

const guide = 'docs/README.md';
const example = /(?<=<!-- package-archive -->`)agent-capsule-\d+\.\d+\.\d+(?:-dev\.\d+)?\.tgz(?=`)/g;
const text = read(guide);
if (text.match(example)?.length !== 1) throw new Error('Expected one package archive example in ' + guide);
updates.set(guide, text.replace(example, `agent-capsule-${version}.tgz`));

const marketplace = '.claude-plugin/marketplace.json';
for (const file of [marketplace, 'integrations/claude/.claude-plugin/plugin.json', 'integrations/antigravity/plugin.json']) {
  const manifest = JSON.parse(read(file));
  const plugins = file === marketplace ? manifest.plugins : [manifest];
  const matches = plugins.filter(plugin => plugin.name === 'agent-capsule');
  if (matches.length !== 1) throw new Error('Expected one agent-capsule plugin in ' + file);
  matches[0].version = version;
  updates.set(file, JSON.stringify(manifest, null, 2) + '\n');
}

for (const [file, content] of updates) writeFileSync(new URL(file, root), content);
if (stage) execFileSync('git', ['add', '--', ...updates.keys()], {cwd: fileURLToPath(root)});
