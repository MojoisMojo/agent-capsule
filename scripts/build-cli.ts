import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const root = join(import.meta.dir, '..');
const lib = join(root, 'lib');
const result = await Bun.build({
  root, entrypoints: [join(root, 'src/cli.ts')], target: 'node', format: 'esm',
  // Resolve shipped dependencies next to the installed package and its licenses.
  packages: 'external', minify: false,
});
if (!result.success) throw new AggregateError(result.logs, 'Could not build the standalone CLI');
const javascript = (await result.outputs[0].text()).replace(/^#![^\n]*\n/, '')
  .replace(/^\/\/ (.+\.[cm]?[jt]s)$/gm, (line, label: string) => {
    const local = relative(root, resolve(process.cwd(), label));
    if (local.startsWith('..') || isAbsolute(local)) throw new Error('Unexpected module outside package: ' + label);
    return '// ' + local.split('\\').join('/');
  });
// Both package managers install this file as the command. Its first JS string
// doubles as a POSIX shell trampoline, so a Bun-only machine needs no node shim.
// Version probes execute only the interpreter's version command. Some Linux
// distributions have an old system Node alongside a supported Bun install.
const launcher = [
  'if command -v node >/dev/null 2>&1; then',
  '  version=$(node --version 2>/dev/null); major=${version#v}; major=${major%%.*};',
  '  if [ "$major" -ge 22 ] 2>/dev/null; then exec node "$0" "$@"; fi;',
  'fi;',
  'if command -v bun >/dev/null 2>&1; then',
  '  version=$(bun --version 2>/dev/null); major=${version%%.*}; minor=${version#*.}; minor=${minor%%.*};',
  '  if [ "$major" -gt 1 ] || { [ "$major" -eq 1 ] && [ "$minor" -ge 4 ]; }; then exec bun "$0" "$@"; fi;',
  'fi;',
  "echo 'Agent Go requires Node >=22 or Bun >=1.4' >&2; exit 127",
].join(' ');
const entry = "#!/bin/sh\n':' //; " + launcher + '\n';
mkdirSync(lib, {recursive: true});
writeFileSync(join(lib, 'cli.js'), entry + javascript, {mode: 0o755});
chmodSync(join(lib, 'cli.js'), 0o755);
console.log('Built lib/cli.js');
