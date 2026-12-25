// Maintainer build. Capture packages contain the exact projection functions from these
// inputs, without the harness UI, provider clients, global state or source checkouts.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { projectionSources } from '../src/projection-sources.ts';

const project = resolve(import.meta.dir, '..');
const out = join(project, 'lib');
mkdirSync(out, { recursive: true });

function read(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

// Isolate declarations in upstream service entrypoints whose top-level code would
// otherwise boot a host. Copy their syntax verbatim; a missing declaration fails
// the build. The pinned commit and clean input tree are checked before extraction.
function declarations(input: string, names: string[]): string {
  const ast = ts.createSourceFile('upstream.ts', input, ts.ScriptTarget.Latest, true);
  const found = new Set<string>();
  const code = [];
  for (const statement of ast.statements) {
    const name = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
      ? statement.name?.text
      : ts.isVariableStatement(statement) ? statement.declarationList.declarations[0].name.getText(ast) : undefined;
    if (name && names.includes(name)) {
      found.add(name);
      code.push(statement.getText(ast));
    }
  }
  for (const name of names) if (!found.has(name)) throw new Error(`Pinned declaration is missing: ${name}`);
  return code.join('\n');
}

function narrowModule(path: string, source: string): string | undefined {
  switch (path) {
    case 'packages/coding-agent/src/core/session-manager.ts':
      return `import { createBranchSummaryMessage, createCompactionSummaryMessage, createCustomMessage } from './messages.ts';\n` +
        declarations(source, ['projectContextEntry', 'sessionEntryToContextMessages']);
    case 'packages/core/session/src/index.ts':
      return `import { deepFreeze } from '@deepseek-ai/dsh-util-values';
        import { validateSessionEventData, validateSurfaceMetadata } from './surface.ts';
        export { foldRequestHeader } from './request-header.ts';
        export { KNOWN_SESSION_EVENT_TYPES } from './known-event-types.ts';\n` +
        declarations(source, ['adoptSessionEvent', 'isMessageEventType', 'MESSAGE_ROLE_BY_TYPE', 'assertMessageEventShape', 'hasProviderModel']);
    case 'packages/llm/llm/src/index.ts':
      return `import { HarnessError } from './error.ts';
        export * from './content.ts';
        export { IMAGE_OFFLOAD_REQUIRED_CODE } from './error.ts';
        export { callConfigEquals } from './call-config.ts';\n` + declarations(source, ['LlmError']);
    case 'packages/attachment/attachment/src/index.ts':
      return "export { requestImageDimensions } from './request-projection.ts';";
    case 'packages/llm/llm-pi-ai/src/config.ts':
      return declarations(source, ['DEFAULT_REQUEST_IMAGE_MAX_BYTES', 'DEFAULT_REQUEST_IMAGE_PIXEL_BUDGET']);
    case 'packages/session/session-format-v3-to-v4/src/index.ts':
      return "export { releasedV4SessionFormatCodec } from './codec.ts'; export { restoreReleasedV4Artifact } from './validation.ts';";
    case 'packages/session/session-format-v0-to-v1/src/index.ts':
      return "export { assertReleasedArtifactRelationships } from './relationships.ts'; export * from './dispositions.ts';";
    case 'packages/session/session-format-v1-to-v2/src/index.ts':
      return "export { releasedV2SessionFormatCodec } from './codec.ts';";
    case 'packages/session/session-format-v2-to-v3/src/index.ts':
      return "export { releasedV2SessionFormatCodec } from '@deepseek-ai/dsh-session-format-v1-to-v2';";
  }
}

// The pinned module table and source labels use repository-relative POSIX paths.
function sourcePath(input:string, file:string){
  const path = relative(input, file);
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) return;
  return path.split(sep).join('/');
}

function labels(text: string, input: string, prefix: string): string {
  return text.replace(/^\/\/ (.+\.[cm]?[jt]s)$/gm, (line, source: string) => {
    const path = sourcePath(input, resolve(source));
    return path ? `// ${prefix}${path}` : line;
  });
}

for (const harness of ['pi', 'dsh'] as const) {
  const spec = projectionSources[harness];
  const envName = `CAPSULE_${harness.toUpperCase()}_RUNTIME`;
  const runtime = process.env[envName] ?? process.env[`AGENT_GO_${harness.toUpperCase()}_RUNTIME`];
  if (!runtime) throw new Error(`Maintainer projection builds require ${envName} at ${spec.revision}`);
  const upstream = resolve(runtime);
  const git = (args: string[]) => execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', upstream, ...args], { encoding: 'utf8' });
  if (git(['rev-parse', 'HEAD']).trim() !== spec.revision) throw new Error(`Wrong ${harness} source revision`);
  git(['diff', '--exit-code', 'HEAD', '--', 'packages', 'LICENSE', 'tsconfig.base.json']);
  const version = JSON.parse(read(upstream, spec.manifest)).version;
  const entry = Object.entries(spec.modules).map(([path, names]) =>
    `export { ${names.join(', ')} } from ${JSON.stringify(join(upstream, path).split(sep).join('/'))};`).join('\n') +
    `\nexport const harnessVersion = ${JSON.stringify(version)};`;
  const alias = harness === 'dsh'
    ? ts.parseConfigFileTextToJson('tsconfig.base.json', read(upstream, 'tsconfig.base.json')).config.compilerOptions.paths
    : {};
  const result = await Bun.build({
    root: upstream, entrypoints: ['projection-entry'], target: 'node', format: 'esm',
    plugins: [{ name: 'pinned-projection', setup(builder) {
      builder.onResolve({ filter: /^projection-entry$/ }, () => ({ path: 'projection-entry', namespace: 'capture' }));
      builder.onLoad({ filter: /.*/, namespace: 'capture' }, () => ({ contents: entry, loader: 'ts' }));
      builder.onResolve({ filter: /^@deepseek-ai\// }, args => {
        const value = alias[args.path]?.[0];
        if (!value) throw new Error(`Unexpected upstream package in standalone projector: ${args.path}`);
        const path = resolve(upstream, value);
        return { path: existsSync(join(path, 'index.ts')) ? join(path, 'index.ts') : path };
      });
      builder.onLoad({ filter: /\.ts$/ }, args => {
        const path = sourcePath(upstream, args.path);
        if (!path || path.includes('node_modules/')) throw new Error(`External source in projection: ${args.path}`);
        const contents = narrowModule(path, read(upstream, path));
        if (contents !== undefined) return { contents, loader: 'ts' };
      });
    } }],
  });
  if (!result.success) throw new AggregateError(result.logs, `Failed to build ${harness} projection`);
  const code = labels(await result.outputs[0].text(), upstream, `${harness}@${spec.revision.slice(0,7)}/`);
  if (code.includes(upstream) || code.includes(upstream.split(sep).join('/')) || /^import .* from ["'](?!node:)/m.test(code))
    throw new Error(`External runtime dependency in ${harness} projector`);
  if (harness === 'pi') {
    const exports = ['harnessVersion', ...Object.values(spec.modules).flat()];
    const types = [
      '// The installed JavaScript module is generated from the pinned Pi sources.',
      "import type {PiProjection} from '../src/pi-view.ts';",
      ...exports.map(name => `export const ${name}: PiProjection['${name}'];`),
    ];
    writeFileSync(join(out, 'projection-pi.d.ts'), types.join('\n') + '\n');
  }
  const license = read(upstream, 'LICENSE').trim();
  writeFileSync(join(out, `projection-${harness}.js`), `/* ${harness} ${spec.revision}\n${license}\n*/\n${code}`);
}
const result = await Bun.build({
  root: project, entrypoints: [join(project, 'src/worker.ts')], target: 'node', format: 'esm', packages: 'external',
});
if (!result.success) throw new AggregateError(result.logs, 'Failed to build capture worker');
writeFileSync(join(out, 'capture-worker.js'), labels(await result.outputs[0].text(), project, ''));
console.log('Built lib/capture-worker.js and pinned Pi/DSH projectors');
