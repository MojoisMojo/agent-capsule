import { chmodSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import refreshSkills from './refresh-skills.cjs';

const root = join(import.meta.dir, '..');
const lib = join(root, 'lib');
const entries = ['cli', 'index', 'native-io', 'host-setup', 'update-check', 'browser-host', 'browser-receiver', 'recall-worker'];
const result = await Bun.build({
  root, entrypoints: entries.map(name => join(root, 'src', name + '.ts')), target: 'node', format: 'esm',
  // Resolve shipped dependencies next to the installed package and its licenses.
  packages: 'external', minify: false,
});
if (!result.success) throw new AggregateError(result.logs, 'Could not build the standalone CLI');
const clean = (source: string) => source.replace(/^#![^\n]*\n/, '')
  .replace(/^\/\/ (.+\.[cm]?[jt]s)$/gm, (line, label: string) => {
    const local = relative(root, resolve(process.cwd(), label));
    if (local.startsWith('..') || isAbsolute(local)) throw new Error('Unexpected module outside package: ' + label);
    return '// ' + local.split('\\').join('/');
  });
// Direct POSIX execution still supports machines running only Bun.
// Version probes execute only the interpreter's version command. Some Linux
// distributions have an old system Node alongside a supported Bun install.
const launcher = [
  'if command -v node >/dev/null 2>&1; then',
  '  version=$(node --version 2>/dev/null); major=${version#v}; major=${major%%.*};',
  '  if [ "$major" -ge 22 ] 2>/dev/null; then exec node "$0" "$@"; fi;',
  'fi;',
  'if command -v bun >/dev/null 2>&1; then exec bun "$0" "$@"; fi;',
  "echo 'Capsule requires Node >=22 or Bun >=1.4' >&2; exit 127",
].join(' ');
const entry = "#!/bin/sh\n':' //; " + launcher + '\n';
mkdirSync(lib, {recursive: true});
writeFileSync(join(lib,'bin.cjs'),readFileSync(join(root,'scripts/bin.cjs')));
if(process.platform!=='win32')chmodSync(join(lib,'bin.cjs'),0o755);
// This entry runs over SSH without a package installation. Bundle its JS
// dependencies, retaining only runtime builtins and optional SQLite support.
const reader=await Bun.build({root,entrypoints:[join(root,'src/history/send.ts')],target:'node',format:'esm',
  external:['libsql'],minify:true});
if(!reader.success || reader.outputs.length!==1)throw new AggregateError(reader.logs,'Could not build the history reader');
writeFileSync(join(lib,'history-reader.js'),await reader.outputs[0].text());
// Bundle the version comparison for hosts where no dependencies exist yet.
const bootstrap=await Bun.build({root,entrypoints:[join(root,'src/ssh-bootstrap.ts')],target:'node',format:'cjs',minify:true});
if(!bootstrap.success || bootstrap.outputs.length!==1)throw new AggregateError(bootstrap.logs,'Could not build the SSH installer');
const license=readFileSync(join(root,'node_modules','semver','LICENSE'),'utf8');
writeFileSync(join(lib,'ssh-bootstrap.cjs'),'/* semver\n'+license+'*/\n'+await bootstrap.outputs[0].text());
const expected = new Set(entries.map(name => name + '.js'));
for (const artifact of result.outputs) {
  const name = basename(artifact.path);
  if (!expected.delete(name)) throw new Error('Unexpected build artifact: ' + name);
  writeFileSync(join(lib, name), (name === 'cli.js' ? entry : '') + clean(await artifact.text()));
}
if (expected.size) throw new Error('Missing build artifacts: ' + [...expected].join(', '));
if(process.platform!=='win32')chmodSync(join(lib, 'cli.js'), 0o755);
console.log('Built ' + entries.map(name => 'lib/' + name + '.js').join(', '));
await refreshSkills();
