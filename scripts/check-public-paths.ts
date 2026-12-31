// Inspect names and bytes, including binary assets and their metadata.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {hostname, homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';

const {values} = parseArgs({options: {
  'deny-file': {type: 'string'},
  'include-untracked': {type: 'boolean'},
  // Supply `npm pack --dry-run --json` output to inspect the exact payload
  // instead of the Git index. Generated lib/ files never enter the index.
  'package-json': {type: 'string'},
  root: {type: 'string'},
}});
const root = values.root ? resolve(values.root) : resolve(import.meta.dir, '..');
let files: Set<string>;
if (values['package-json']) {
  const plan = JSON.parse(readFileSync(values['package-json'], 'utf8'))[0];
  if (!plan || !Array.isArray(plan.files)) throw new Error('Unexpected npm pack JSON');
  files = new Set(plan.files.map((entry: {path: string}) => entry.path));
} else {
  const gitArgs = ['-C', root, 'ls-files', '-z', '--cached'];
  if (values['include-untracked']) gitArgs.push('--others', '--exclude-standard');
  files = new Set(execFileSync('git', gitArgs).toString().split('\0').filter(Boolean));
}

// Match credential formats and long literal assignments. Report only a
// category and a safe file name, never the matching text.
const credentials = [
  {kind: 'provider token', re: /\b(?:(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-|sk-|[rs]k_live_|AIza)[\w-]{24,}|npm_[A-Za-z0-9]{36}\b|(?:AKIA|ASIA)[A-Z0-9]{16}\b)/},
  {kind: 'literal credential', re: /(?:\b|\\[rnt])(?:(?:[\w-]{0,64}[_-])?(?:api[_-]?key|access[_-]?token|client[_-]?secret|token|password)["']?\s*[:=]\s*["']?|bearer\s+)[a-z0-9_+/=-]{24,}/i},
  {kind: 'private key', re: /-----BEGIN (?:[A-Z0-9-]+ )*PRIVATE KEY-----(?:\s|\\n)+[A-Za-z0-9+/]{32}/},
];
const patterns = [
  ...credentials,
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
  const label = credentials.some(({re}) => re.test(file)) ? '[redacted filename]' : file;
  for (const {kind, re} of patterns) {
    if (re.test(text)) findings.push({file: label, kind});
  }
  const name = Buffer.from(file);
  if (needles.some(value => name.includes(value) || bytes.includes(value))) {
    findings.push({file: label, kind: 'machine-specific literal'});
  }
}
console.log(JSON.stringify({files: files.size, findings}, null, 2));
process.exitCode = findings.length ? 1 : 0;
