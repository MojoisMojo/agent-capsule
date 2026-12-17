import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parse} from 'yaml';

function workflow(name:string) {
  return parse(readFileSync(join(import.meta.dir, '../.github/workflows', name+'.yml'), 'utf8'));
}
const release=workflow('release');
const sha='a'.repeat(40);

// Exercise the checked-in shell without contacting GitHub or a registry.
function run(script:string, env:Record<string,string>={}, stubs='') {
  const cwd=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'release-'));
  try {
    writeFileSync(join(cwd,'package.json'), JSON.stringify({version:'1.2.9'}));
    writeFileSync(join(cwd,'output'),'');
    const result=spawnSync('bash',['-eo','pipefail','-c',`
      function git() { echo "$GITHUB_SHA"; }
      function gh() {
        if [[ "$1" == api ]]; then [[ -n "$EXISTING_TAG" ]]; else echo "$*"; fi
      }
      function shasum() { return 0; }
      function npm() { echo "npm $*"; }
      ${stubs}
      ${script}
    `],{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:cwd,GITHUB_REPOSITORY:'fixture/project',
      GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,TAG_SHA:sha,GITHUB_OUTPUT:'output',
      GITHUB_STEP_SUMMARY:'summary',...env}});
    return {status:result.status,stdout:result.stdout,outputs:readFileSync(join(cwd,'output'),'utf8')};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

test('stable drafts keep the manifest version and enforce branch and commit checks',()=>{
  const script=release.jobs.package.steps.find((step:{id:string})=>step.id==='version').run;
  expect(run(script).outputs).toBe(`tag=v1.2.9\nsha=${sha}\n`);
  expect(run(script,{EXPECTED_SHA:'b'.repeat(40)}).status).not.toBe(0);
  expect(run(script,{GITHUB_EVENT_NAME:'push'}).status).not.toBe(0);
  expect(run(script,{GITHUB_REF:'refs/heads/dev'}).status).not.toBe(0);
  expect(run(script,{EXISTING_TAG:sha}).status).not.toBe(0);
});

test('only a tested archive becomes a draft',()=>{
  const job=release.jobs.release;
  expect(job.needs).toEqual(['package','install']);
  const script=job.steps.find((step:{id:string})=>step.id==='create').run;
  const stable=run(script,{RELEASE_SHA:sha,RELEASE_TAG:'v1.2.9'});
  expect(stable.stdout).toContain(`--target ${sha} --draft`);
  expect(stable.stdout).not.toContain('--prerelease');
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
