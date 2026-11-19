// Inspect names and bytes, including binary assets and their metadata.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {hostname, homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values} = parseArgs({options: {
  'deny-file': {type: 'string'},
  'include-untracked': {type: 'boolean'},
}});
const root = resolve(import.meta.dir, '..');
const gitArgs = ['-C', root, 'ls-files', '-z', '--cached'];
if (values['include-untracked']) gitArgs.push('--others', '--exclude-standard');
const files = new Set(execFileSync('git', gitArgs).toString().split('\0').filter(Boolean));

const patterns = [
  {kind: 'absolute home directory', re: /(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)[\w. -]+[\\/]/},
  {kind: 'machine-generated temporary directory', re: /\/(?:private\/)?var\/folders\/[A-Za-z0-9_-]+\//},
  {kind: 'internal experiment directory', re: /\.local-output[\\/]/},
];
const extra = values['deny-file'] ? readFileSync(values['deny-file'], 'utf8').split(/\r?\n/) : [];
const host = hostname().split('.')[0];
const machine = new Set([homedir(), ...extra]);
if (host.length > 3 && !['localhost', 'localhost6'].includes(host)) machine.add(host);
// UTF-16LE also covers Windows paths embedded in binary metadata.
const needles = [...machine].filter(s => s.length > 1)
  .flatMap(s => [Buffer.from(s), Buffer.from(s, 'utf16le')]);

const findings: {file: string; kind: string}[] = [];
for (const file of files) {
  const bytes = readFileSync(join(root, file));
  const text = file + '\0' + bytes.toString('latin1');
  for (const {kind, re} of patterns) {
    if (re.test(text)) findings.push({file, kind});
  }
  const name = Buffer.from(file);
  if (needles.some(value => name.includes(value) || bytes.includes(value))) {
    findings.push({file, kind: 'machine-specific literal'});
  }
}
console.log(JSON.stringify({files: files.size, findings}, null, 2));
process.exitCode = findings.length ? 1 : 0;
