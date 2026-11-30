import {readFileSync, writeFileSync} from 'node:fs';
const manifest = new URL('../package.json', import.meta.url);
const badge = new URL('../docs/assets/readme/package.svg', import.meta.url);
const {version} = JSON.parse(readFileSync(manifest, 'utf8'));
const old = readFileSync(badge, 'utf8');
const next = old.replace(/agent-capsule [^<"]+/g, 'agent-capsule ' + version);
if (!next.includes('agent-capsule ' + version + '</text>')) throw new Error('Package badge template changed');
writeFileSync(badge, next);
