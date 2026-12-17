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
      function git() {
        if [[ "$1" == ls-remote ]]; then echo "$EXISTING_TAG"; else echo "$GITHUB_SHA"; fi
      }
      function gh() {
        case "$1" in
          api) [[ "$2" == */heads/dev ]] && echo "$DEV_HEAD" ;;
          release)
            if [[ "$2" == view ]]; then [[ "$EXISTING_TAG" == "$GITHUB_SHA" ]]; else echo "$*"; fi ;;
          *) exit 2 ;;
        esac
      }
      function shasum() { return 0; }
      function npm() { [[ "$1" == view ]] && echo "$REGISTRY"; }
      ${stubs}
      ${script}
    `],{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:cwd,GITHUB_REPOSITORY:'fixture/project',
      GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/dev',GITHUB_SHA:sha,DEV_HEAD:sha,GITHUB_OUTPUT:'output',
      GITHUB_STEP_SUMMARY:'summary',...env}});
    return {status:result.status,stdout:result.stdout,outputs:readFileSync(join(cwd,'output'),'utf8')};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

const manual={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main'};
test('stable drafts keep the manifest version and enforce branch and commit checks',()=>{
  const script=release.jobs.package.steps.find((step:{id:string})=>step.id==='version').run;
  expect(run(script,manual).outputs).toBe(`tag=v1.2.9\nsha=${sha}\n`);
  expect(run(script,{...manual,EXPECTED_SHA:'b'.repeat(40)}).status).not.toBe(0);
  expect(run(script,{GITHUB_REF:'refs/heads/main'}).status).not.toBe(0);
  expect(run(script,{GITHUB_EVENT_NAME:'workflow_dispatch'}).status).not.toBe(0);
});

test('only published dev numbers for the next patch advance the counter',()=>{
  const script=release.jobs.package.steps.find((step:{id:string})=>step.id==='version').run;
  function tag(latest:string,versions:string[],attempt='1') {
    const REGISTRY=JSON.stringify({'dist-tags':{latest},versions:[latest,...versions]});
    return run(script,{REGISTRY,GITHUB_RUN_NUMBER:'96',GITHUB_RUN_ATTEMPT:attempt}).outputs.split('\n')[0];
  }
  const published=['1.2.2-dev.6','1.2.3-rc.7','1.2.3-dev.1.extra'];
  expect(tag('1.2.2',published)).toBe('tag=v1.2.3-dev.1');
  expect(tag('1.2.2',published,'2')).toBe('tag=v1.2.3-dev.1');
  published.push('1.2.3-dev.1');
  expect(tag('1.2.2',published)).toBe('tag=v1.2.3-dev.2');
  published.push('1.2.3-dev.2');
  expect(tag('1.2.2',published)).toBe('tag=v1.2.3-dev.3');
  published.push('1.2.3-dev.10','1.2.3-dev.9');
  expect(tag('1.2.2',published)).toBe('tag=v1.2.3-dev.11');
  expect(tag('1.2.3',published)).toBe('tag=v1.2.4-dev.1');
  expect(tag('1.2.9',published)).toBe('tag=v1.2.10-dev.1');
  expect(run(script,{REGISTRY:'{}'}).status).not.toBe(0);
});

test('only the tested dev head becomes a public prerelease and main stays a draft',()=>{
  const job=release.jobs.release;
  expect(job.needs).toEqual(['package','install']);
  const script=job.steps.find((step:{id:string})=>step.id==='create').run;
  const preview={RELEASE_SHA:sha,RELEASE_TAG:'v1.2.10-dev.1'};
  const result=run(script,preview);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(`--target ${sha} --prerelease --latest=false`);
  expect(result.outputs).toBe('tag='+preview.RELEASE_TAG+'\n');
  const retry=run(script,{...preview,EXISTING_TAG:sha});
  expect(retry.outputs).toBe(result.outputs);
  expect(retry.stdout).not.toContain('release create');
  const replacement=run(script,{...preview,EXISTING_TAG:'b'.repeat(40)});
  expect(replacement.outputs).toBe(`tag=${preview.RELEASE_TAG}+g${sha}\n`);
  const stale=run(script,{...preview,DEV_HEAD:'b'.repeat(40)});
  expect(stale).toEqual({status:0,stdout:'',outputs:''});
  const stable=run(script,{...manual,RELEASE_SHA:sha,RELEASE_TAG:'v1.2.9'});
  expect(stable.stdout).toContain(`--target ${sha} --draft`);
  expect(stable.stdout).not.toContain('--prerelease');
});
