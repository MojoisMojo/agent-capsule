import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parse} from 'yaml';

function workflow(name:string) {
  return parse(readFileSync(join(import.meta.dir, '../.github/workflows', name+'.yml'), 'utf8'));
}
const release=workflow('release');
const sha='a'.repeat(40);
const dev={GITHUB_REF:'refs/heads/dev'};
const inputs=release.on.workflow_dispatch.inputs;
const versionStep=release.jobs.package.steps.find((step:{id:string})=>step.id==='version');
const createStep=release.jobs.release.steps.find((step:{id:string})=>step.id==='create');

// Exercise the checked-in shell without contacting GitHub or a registry.
function run(script:string, env:Record<string,string>={}, stubs='') {
  const cwd=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'release-'));
  try {
    mkdirSync(join(cwd,'scripts'));
    copyFileSync(join(import.meta.dir,'../scripts/release-version.mjs'),join(cwd,'scripts/release-version.mjs'));
    writeFileSync(join(cwd,'package.json'), JSON.stringify({version:env.BASE??'1.2.2'}));
    writeFileSync(join(cwd,'output'),'');
    const result=spawnSync('bash',['-eo','pipefail','-c',`
      function git() { [[ "$*" == "rev-parse HEAD" ]] && echo "$CHECKOUT"; }
      function gh() {
        case "$*" in
          "api --paginate "*/releases"?"*) echo "$RELEASES" ;;
          "api --paginate "*/tags"?"*) echo "$TAGS" ;;
          "api "*/matching-refs/tags/*) echo "$REFS" ;;
          "release create "*) echo "$*" ;;
          *) exit 2 ;;
        esac
      }
      function shasum() { return 0; }
      function npm() {
        if [[ "$1" == view ]]; then echo "$REGISTRY"; else echo "npm $*"; fi
      }
      ${stubs}
      ${script}
    `],{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:cwd,GITHUB_REPOSITORY:'fixture/project',
      GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,TAG_SHA:sha,GITHUB_OUTPUT:'output',
      GITHUB_STEP_SUMMARY:'summary',CHECKOUT:sha,BUMP:inputs.bump.default,
      RESERVED_TAGS:'',REGISTRY:'[]',...env}});
    return {status:result.status,stdout:result.stdout,outputs:readFileSync(join(cwd,'output'),'utf8')};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

test('Prepare accepts only main or dev and preserves the Start merge guard',()=>{
  const script=release.jobs.reserved.steps[0].run;
  expect(run(script,{EXPECTED_SHA:sha}).status).toBe(0);
  expect(run(script,{GITHUB_REF:'refs/heads/dev'}).status).toBe(0);
  for(const ref of ['refs/heads/other','refs/tags/main','refs/tags/dev'])
    expect(run(script,{GITHUB_REF:ref}).status).not.toBe(0);
  expect(run(script,{EXPECTED_SHA:'b'.repeat(40)}).status).not.toBe(0);
  expect(run(script,{GITHUB_EVENT_NAME:'push'}).status).not.toBe(0);
  expect(run(versionStep.run,{CHECKOUT:'b'.repeat(40)}).status).not.toBe(0);
  expect(workflow('version').jobs.version.steps.at(-1).run).toContain('inputs[expected_sha]=$merged');
  expect(run(versionStep.run).outputs).toBe(`tag=v1.2.2\nsha=${sha}\n`);
  expect(release.permissions).toEqual({contents:'read'});
  expect(release.jobs.reserved.steps.every((s:{uses?:string})=>!s.uses)).toBe(true);
  expect(JSON.stringify(release)).not.toMatch(/git push|git tag|gh pr |npm publish|pull-requests/);
});

test('main only builds stable versions and dev only builds previews',()=>{
  expect(inputs.channel).toBeUndefined();
  expect(inputs.bump.options).toEqual(['current','patch','minor','major']);
  const stable=run(versionStep.run,{BASE:'2.4.5',BUMP:'minor',CHANNEL:'next'});
  expect(stable.outputs).toBe(`tag=v2.5.0\nsha=${sha}\n`);
  const preview=run(versionStep.run,{...dev,BUMP:'minor',CHANNEL:'latest'});
  expect(preview.outputs).toBe(`tag=v1.3.0-dev.1\nsha=${sha}\n`);
  expect(run(versionStep.run,{BUMP:'patch',INCREMENTS:'2'}).outputs).toContain('tag=v1.2.4\n');
  expect(run(versionStep.run,{...dev,BUMP:'major',INCREMENTS:'2',ITERATION:'7'}).outputs)
    .toContain('tag=v3.0.0-dev.7\n');
});

test('preview numbering considers npm, tags and drafts for the requested series',()=>{
  const list=release.jobs.reserved.steps.find((s:{id:string})=>s.id==='list');
  const history=run(list.run,{TAGS:'v1.3.0-dev.9\nv1.4.0-dev.40',RELEASES:'v1.3.0-dev.10'});
  expect(history.status).toBe(0);
  const RESERVED_TAGS=history.outputs.trim().slice('tags='.length);
  const env={...dev,BUMP:'minor',RESERVED_TAGS};
  expect(run(versionStep.run,env).outputs).toContain('tag=v1.3.0-dev.11\n');
  const REGISTRY=JSON.stringify(['1.3.0-dev.13','1.3.0-dev.15.extra','1.3.0-rc.20','2.0.0-dev.50']);
  expect(run(versionStep.run,{...env,REGISTRY}).outputs).toContain('tag=v1.3.0-dev.14\n');
  expect(run(versionStep.run,{...env,RESERVED_TAGS:'v1.3.0-dev.8+g'+sha}).outputs).toContain('tag=v1.3.0-dev.9\n');
  for(const ITERATION of ['9','10','13'])
    expect(run(versionStep.run,{...env,REGISTRY,ITERATION}).status).not.toBe(0);
  expect(run(versionStep.run,{RESERVED_TAGS:'v1.2.2'}).status).not.toBe(0);
  expect(run(versionStep.run,{REGISTRY:'["1.2.2"]'}).status).not.toBe(0);
  expect(run(list.run,{},'function gh() { return 1; }').status).not.toBe(0);
});

test('invalid version choices and incomplete registry responses fail closed',()=>{
  const invalid:Record<string,string>[]=[
    {BUMP:'other'}, {GITHUB_REF:'refs/tags/dev'}, {ITERATION:'1'}, {INCREMENTS:'1'}, {REGISTRY:'{}'},
    {BASE:'1.2.2-dev.1'}, {...dev,ITERATION:'0'}, {...dev,ITERATION:'02'},
    {...dev,ITERATION:'1\ntag=v9.9.9'}, {BUMP:'patch',INCREMENTS:'-1'},
    {BUMP:'minor',INCREMENTS:'1.5'}, {BUMP:'major',INCREMENTS:'9007199254740991'},
  ];
  for(const env of invalid){
    const result=run(versionStep.run,env);
    expect(result.status).not.toBe(0);
    expect(result.outputs).toBe('');
  }
});

test('stable and preview drafts use the tested commit and reject late collisions',()=>{
  expect(release.jobs.release.needs).toEqual(['package','install']);
  expect(release.jobs.package.needs).toBe('reserved');
  const env={RELEASE_SHA:sha,RELEASE_TAG:'v1.3.0'};
  const stable=run(createStep.run,env);
  expect(stable.status).toBe(0);
  expect(stable.stdout).toContain(`release create v1.3.0 --repo fixture/project --target ${sha} --draft`);
  expect(stable.stdout).not.toContain('--prerelease');
  const preview=run(createStep.run,{...env,...dev,RELEASE_TAG:'v1.3.0-dev.1'});
  expect(preview.status).toBe(0);
  expect(preview.stdout).toContain(`--target ${sha} --draft --prerelease --latest=false`);
  const collisions:Record<string,string>[]=[{REFS:'refs/tags/v1.3.0'},{RELEASES:'v1.3.0'}];
  for(const existing of collisions){
    const result=run(createStep.run,{...env,...existing});
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain('release create');
  }
  expect(run(createStep.run,{...env,REFS:'refs/tags/v1.3.0-dev.1'}).status).toBe(0);
});

test('draft creation rejects cross-branch tags even if the package job supplies one',()=>{
  const invalid=[
    {GITHUB_REF:'refs/heads/main',RELEASE_TAG:'v1.3.0-dev.1'},
    {...dev,RELEASE_TAG:'v1.3.0'},
    {GITHUB_REF:'refs/tags/main',RELEASE_TAG:'v1.3.0'},
  ];
  for(const env of invalid){
    const result=run(createStep.run,{...env,RELEASE_SHA:sha});
    expect(result.status).not.toBe(0);
    expect(result.stdout).not.toContain('release create');
  }
});

test('release uses Intel macOS runners and checks both binary architectures',()=>{
  expect(release.jobs.package['runs-on']).toBe('macos-26-intel');
  expect(release.jobs.install.strategy.matrix.include).toEqual([
    {os:'ubuntu-latest', node:'22'},
    {os:'macos-26-intel', node:'24'},
  ]);
  const scan=release.jobs.package.steps.find((step:{name?:string})=>step.name==='Scan the unpacked npm archive and checksum the release');
  expect(scan.run).toContain('lipo "$payload/lib/workspace-stat-darwin" -verify_arch arm64 x86_64');
});

test('the build, archive and installed CLI use the resolved version',()=>{
  const steps=release.jobs.package.steps;
  const build=steps.find((s:{run?:string})=>s.run?.includes('bun run build'));
  const pack=steps.find((s:{run?:string})=>s.run?.includes('scripts/pack-public.mjs'));
  expect(build.env.RELEASE_TAG).toBe('${{ steps.version.outputs.tag }}');
  expect(pack.env.RELEASE_TAG).toBe(build.env.RELEASE_TAG);
  expect(build.run).toContain('npm pkg set "version=${RELEASE_TAG#v}"');
  expect(build.run).toContain("trap 'git restore -- package.json' EXIT");
  expect(pack.run).toContain('--release-version "${RELEASE_TAG#v}"');
  expect(release.jobs.install.steps.at(-1).run).toContain('"$prefix/bin/cap" --version)" = "${RELEASE_TAG#v}"');
});

const publish=workflow('publish');
const next={...dev,CHANNEL:'next', VERSION:'1.2.10-dev.1', RELEASE_TAG:'v1.2.10-dev.1'};
const latest={CHANNEL:'latest', VERSION:'1.2.9', RELEASE_TAG:'v1.2.9'};

test('draft preparation and npm publishing require dispatch and keep the npm gates',()=>{
  expect(Object.keys(release.on)).toEqual(['workflow_dispatch']);
  expect(Object.keys(publish.on)).toEqual(['workflow_dispatch']);
  expect(Object.keys(publish.jobs)).toEqual(['review','publish']);
  expect(publish.jobs.review.if).toContain("github.repository == 'agentcapsule/agent-capsule'");
  expect(publish.jobs.review.if).toContain('github.event.repository.private == false');
  expect(publish.on.workflow_dispatch.inputs.channel).toBeUndefined();
  expect(publish.on.workflow_dispatch.inputs.release_tag.required).toBe(true);
  expect(publish.jobs.review.env.RELEASE_TAG).toBe('${{ inputs.release_tag }}');
  expect(publish.jobs.review.outputs.channel).toBe('${{ steps.release.outputs.channel }}');
  expect(publish.jobs.publish.env.CHANNEL).toBe('${{ needs.review.outputs.channel }}');
  expect(publish.jobs.publish.needs).toBe('review');
  expect(publish.jobs.publish.environment).toBe('npm');
  expect(publish.jobs.publish.permissions['id-token']).toBe('write');
});

const resolveTag=(env:Record<string,string>)=>run(
  publish.jobs.review.steps.find((step:{id:string})=>step.id==='release').run,env,
  'function git() { printf "%s\\trefs/tags/%s\\n" "$TAG_SHA" "$RELEASE_TAG"; }');

test('npm derives the channel from the workflow branch and resolves the archive by its tag',()=>{
  const commit='b'.repeat(40);
  for(const env of [latest,next]){
    const result=resolveTag({...env,CHANNEL:'ignored',TAG_SHA:commit});
    expect(result.status).toBe(0);
    expect(result.outputs).toBe(`channel=${env.CHANNEL}\nversion=${env.VERSION}\ncommit=${commit}\ntag=${env.RELEASE_TAG}\n`);
  }
  expect(resolveTag({...next,RELEASE_TAG:next.RELEASE_TAG+'+g'+sha}).outputs).toContain('version='+next.VERSION+'\n');
  expect(resolveTag({...next,RELEASE_TAG:next.RELEASE_TAG+'+g'+commit}).status).not.toBe(0);
  expect(resolveTag({...latest,TAG_SHA:''}).status).not.toBe(0);
});

test('npm rejects missing tags, cross-branch tags and dispatches from tags or other branches',()=>{
  const invalid:Record<string,string>[]=[
    {...latest,...dev},{...next,GITHUB_REF:'refs/heads/main'},
    {...latest,GITHUB_REF:'refs/tags/'+latest.RELEASE_TAG},{...next,GITHUB_REF:'refs/tags/'+next.RELEASE_TAG},
    {...latest,GITHUB_REF:'refs/heads/other'},{...latest,RELEASE_TAG:''},{...next,RELEASE_TAG:'v1.2.10-dev.0'},
  ];
  for(const env of invalid){
    const result=resolveTag(env);
    expect(result.status).not.toBe(0);
    expect(result.outputs).toBe('');
  }
});

test('npm requires the published release to match the requested tag and preview status before download',()=>{
  const archive=publish.jobs.review.steps.find((s:{id:string})=>s.id==='archive');
  expect(archive.env.CHANNEL).toBe('${{ steps.release.outputs.channel }}');
  const stub=`
    function gh() {
      case "$2" in
        view) echo "$RELEASE" ;;
        download) echo "download"; echo "checksum  agent-capsule-$VERSION.tgz" > SHA256SUMS ;;
        *) exit 2 ;;
      esac
    }
    function sha256sum() { echo "checksum  $1"; }
    function tar() { echo "$MANIFEST"; }
  `;
  for(const env of [latest,next]){
    const valid={tagName:env.RELEASE_TAG,isDraft:false,isPrerelease:env.CHANNEL==='next'};
    const manifest={name:'agent-capsule',version:env.VERSION,gitHead:sha,repository:{url:'git+https://example.invalid/fixture/project.git'}};
    const review=(release:typeof valid,archiveManifest=manifest)=>run(archive.run,{
      ...env,GITHUB_SERVER_URL:'https://example.invalid',RELEASE_SHA:sha,
      RELEASE:JSON.stringify(release),MANIFEST:JSON.stringify(archiveManifest),
    },stub);
    const verified=review(valid);
    expect(verified.status).toBe(0);
    expect(verified.outputs).toBe('sha256=checksum\n');
    expect(review(valid,{...manifest,gitHead:'b'.repeat(40)}).status).not.toBe(0);
    for(const invalid of [{...valid,isDraft:true},{...valid,isPrerelease:!valid.isPrerelease},{...valid,tagName:'other'}]){
      const result=review(invalid);
      expect(result.status).toBe(1);
      expect(result.stdout).not.toContain('download');
    }
  }
});

test('manual publishing uses the verified channel and reviewed tarball',()=>{
  const script=publish.jobs.publish.steps.find((step:{id:string})=>step.id==='npm').run;
  for(const env of [next,latest]){
    const result=run(script,env);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(`npm publish ./agent-capsule-${env.VERSION}.tgz --ignore-scripts --provenance --access public --tag ${env.CHANNEL}`);
  }
});
