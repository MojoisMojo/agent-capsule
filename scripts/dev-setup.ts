// `bun run dev:setup` prepares the pinned Pi and DSH checkouts used by
// maintainer builds. `bun run build` calls the same implementation, so a clean
// clone needs no manual environment variables.
import {ensureRuntimes, runtimePins} from './runtime-setup.ts';

const skipDependencies = process.argv.includes('--no-deps');
const runtimes = ensureRuntimes({installDependencies: !skipDependencies});
for (const runtime of runtimes) {
  const where = runtime.source === 'environment' ? 'from CAPSULE_' + runtime.name.toUpperCase() + '_RUNTIME' : '.cache/runtimes/' + runtime.name;
  const fetched = runtime.fetched ? ' (fetched)' : '';
  console.log(`${runtime.name.padEnd(3)} ${runtime.revision.slice(0, 12)}  ${where}${fetched}  dependencies: ${runtime.dependencies}`);
}
console.log('Pinned runtimes ready. `bun run build` uses them automatically.');
for (const runtime of runtimes) {
  if (runtime.source === 'environment' || process.platform === 'win32') continue;
  console.log(`  export CAPSULE_${runtime.name.toUpperCase()}_RUNTIME="${runtime.path}"`);
}
console.log(`Pins: ${JSON.stringify({pi: runtimePins.pi.revision, dsh: runtimePins.dsh.revision})}`);
