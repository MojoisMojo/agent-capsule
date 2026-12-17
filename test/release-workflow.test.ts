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
      GITHUB_STEP_SUMMARY:'summary',CHECKOUT:sha,CHANNEL:inputs.channel.default,BUMP:inputs.bump.default,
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

test('either branch can prepare stable and preview versions from its own manifest',()=>{
  expect(inputs.channel.options).toEqual(['latest','next']);
  expect(inputs.bump.options).toEqual(['current','patch','minor','major']);
  for(const [branch,base,minor] of [['main','2.4.5','2.5.0'],['dev','1.2.2','1.3.0']]){
    const env={GITHUB_REF:'refs/heads/'+branch,BASE:base,BUMP:'minor'};
    expect(run(versionStep.run,env).outputs).toBe(`tag=v${minor}\nsha=${sha}\n`);
    expect(run(versionStep.run,{...env,CHANNEL:'next',ITERATION:'1'}).outputs)
      .toBe(`tag=v${minor}-dev.1\nsha=${sha}\n`);
  }
  expect(run(versionStep.run,{BUMP:'patch',INCREMENTS:'2'}).outputs).toContain('tag=v1.2.4\n');
  expect(run(versionStep.run,{BUMP:'major',INCREMENTS:'2',CHANNEL:'next',ITERATION:'7'}).outputs)
    .toContain('tag=v3.0.0-dev.7\n');
});

test('preview numbering considers npm, tags and drafts for the requested series',()=>{
  const list=release.jobs.reserved.steps.find((s:{id:string})=>s.id==='list');
  const history=run(list.run,{TAGS:'v1.3.0-dev.9\nv1.4.0-dev.40',RELEASES:'v1.3.0-dev.10'});
  expect(history.status).toBe(0);
  const RESERVED_TAGS=history.outputs.trim().slice('tags='.length);
  const env={CHANNEL:'next',BUMP:'minor',RESERVED_TAGS};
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
    {BUMP:'other'}, {CHANNEL:'other'}, {ITERATION:'1'}, {INCREMENTS:'1'}, {REGISTRY:'{}'},
    {BASE:'1.2.2-dev.1'}, {CHANNEL:'next',ITERATION:'0'}, {CHANNEL:'next',ITERATION:'02'},
    {CHANNEL:'next',ITERATION:'1\ntag=v9.9.9'}, {BUMP:'patch',INCREMENTS:'-1'},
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
  const preview=run(createStep.run,{...env,RELEASE_TAG:'v1.3.0-dev.1'});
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
const next={CHANNEL:'next', VERSION:'1.2.10-dev.1', RELEASE_TAG:'v1.2.10-dev.1'};
const latest={CHANNEL:'latest', VERSION:'1.2.9', RELEASE_TAG:'v1.2.9'};

test('draft preparation and npm publishing require dispatch and keep the npm gates',()=>{
  expect(Object.keys(release.on)).toEqual(['workflow_dispatch']);
  expect(Object.keys(publish.on)).toEqual(['workflow_dispatch']);
  expect(Object.keys(publish.jobs)).toEqual(['review','publish']);
  expect(publish.jobs.review.if).toContain("github.repository == 'agentcapsule/agent-capsule'");
  expect(publish.jobs.review.if).toContain('github.event.repository.private == false');
  expect(publish.env.CHANNEL).toBe('${{ inputs.channel }}');
  const archive=publish.jobs.review.steps.find((step:{id:string})=>step.id==='archive').run;
  expect(archive).toContain('.isDraft == false');
  expect(archive).toContain('Prereleases must use next.');
  expect(archive).toContain('assert.equal(pkg.gitHead, env.RELEASE_SHA)');
  expect(publish.jobs.publish.needs).toBe('review');
  expect(publish.jobs.publish.environment).toBe('npm');
  expect(publish.jobs.publish.permissions['id-token']).toBe('write');
});

test('manual dispatch from main or the matching tag verifies the release commit',()=>{
  const script=publish.jobs.review.steps.find((step:{id:string})=>step.id==='release').run;
  const resolve=(env:Record<string,string>)=>run(script,env,
    'function git() { printf "%s\\trefs/tags/%s\\n" "$TAG_SHA" "$RELEASE_TAG"; }');
  expect(resolve(next).outputs).toBe(`version=${next.VERSION}\ncommit=${sha}\ntag=${next.RELEASE_TAG}\n`);
  expect(resolve({...next,RELEASE_TAG:next.RELEASE_TAG+'+g'+sha}).outputs).toContain('version='+next.VERSION+'\n');
  expect(resolve({...next,RELEASE_TAG:next.RELEASE_TAG+'+g'+'b'.repeat(40)}).status).not.toBe(0);
  expect(resolve({...next,GITHUB_REF:'refs/tags/'+next.RELEASE_TAG,TAG_SHA:'b'.repeat(40)}).status).not.toBe(0);
  expect(resolve({...next,GITHUB_REF:'refs/tags/'+latest.RELEASE_TAG}).status).not.toBe(0);
  expect(resolve({...latest,TAG_SHA:'b'.repeat(40)}).status).toBe(0);
  expect(resolve({...latest,GITHUB_REF:'refs/tags/v1.2.9'}).status).toBe(0);
  expect(resolve({...latest,GITHUB_REF:'refs/heads/dev'}).status).not.toBe(0);
});

test('manual publishing uses the selected channel and the reviewed tarball',()=>{
  const script=publish.jobs.publish.steps.find((step:{id:string})=>step.id==='npm').run;
  for(const env of [next,latest]){
    const result=run(script,env);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(`npm publish ./agent-capsule-${env.VERSION}.tgz --ignore-scripts --provenance --access public --tag ${env.CHANNEL}`);
  }
});
