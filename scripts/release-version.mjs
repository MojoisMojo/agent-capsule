// The selected branch supplies the base. GitHub and npm share a version namespace.
import {readFileSync} from 'node:fs';

const {GITHUB_REF, BUMP, INCREMENTS, ITERATION, RESERVED_TAGS} = process.env;
const {version} = JSON.parse(readFileSync('package.json', 'utf8'));
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
  throw new Error('Expected a stable X.Y.Z version in package.json');
if (GITHUB_REF !== 'refs/heads/main' && GITHUB_REF !== 'refs/heads/dev')
  throw new Error('Select main for a stable release or dev for a preview');

function positive(value, field) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error(field + ' must be a positive integer');
  return Number(value);
}

const parts = version.split('.').map(Number);
if (BUMP === 'current') {
  if (INCREMENTS) throw new Error('Leave increments blank for current');
} else {
  const index = ['major', 'minor', 'patch'].indexOf(BUMP);
  if (index < 0) throw new Error('Choose current, patch, minor or major');
  parts[index] += positive(INCREMENTS || '1', 'increments');
  parts.fill(0, index + 1);
}
if (!parts.every(Number.isSafeInteger)) throw new Error('Version component too large');

const published = JSON.parse(readFileSync(0, 'utf8'));
if (!Array.isArray(published) || !published.every(v => typeof v === 'string'))
  throw new Error('Cannot determine existing npm versions');
const taken = new Set(published);
for (const tag of RESERVED_TAGS.split(/\s+/)) {
  // Legacy retries appended the source commit to the Git tag only.
  if (tag.startsWith('v')) taken.add(tag.slice(1).replace(/\+g[0-9a-f]{40}$/, ''));
}

let target = parts.join('.');
if (GITHUB_REF === 'refs/heads/dev') {
  const prefix = target + '-dev.';
  let highest = 0;
  for (const existing of taken) {
    if (!existing.startsWith(prefix)) continue;
    const suffix = existing.slice(prefix.length);
    if (/^[1-9]\d*$/.test(suffix)) highest = Math.max(highest, Number(suffix));
  }
  target = prefix + positive(ITERATION || String(highest + 1), 'iteration');
} else if (ITERATION) {
  throw new Error('Only dev accepts a preview iteration');
}
if (taken.has(target)) throw new Error('Version ' + target + ' already exists on GitHub or npm');
console.log('v' + target);
