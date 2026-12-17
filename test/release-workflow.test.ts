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
        case "$1" in
          api) [[ "$2" == */heads/dev ]] && echo "$DEV_HEAD" ;;
          release) echo "$*" ;;
          *) exit 2 ;;
        esac
      }
      function shasum() { return 0; }
      function npm() { echo "npm $*"; }
      ${stubs}
      ${script}
    `],{cwd,encoding:'utf8',env:{PATH:process.env.PATH,HOME:cwd,GITHUB_REPOSITORY:'fixture/project',
      GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/dev',GITHUB_SHA:sha,DEV_HEAD:sha,GITHUB_OUTPUT:'output',
      GITHUB_STEP_SUMMARY:'summary',GITHUB_RUN_NUMBER:'42',GITHUB_RUN_ATTEMPT:'1',...env}});
    return {status:result.status,stdout:result.stdout,outputs:readFileSync(join(cwd,'output'),'utf8')};
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}

const manual={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main'};
test('stable drafts keep the manifest version and dev builds get unique next versions',()=>{
  const script=release.jobs.package.steps.find((step:{id:string})=>step.id==='version').run;
  expect(run(script,manual).outputs).toBe(`tag=v1.2.9\nsha=${sha}\n`);
  expect(run(script).outputs).toBe(`tag=v1.2.10-next.42.1\nsha=${sha}\n`);
  expect(run(script,{GITHUB_RUN_ATTEMPT:'2'}).outputs).toContain('tag=v1.2.10-next.42.2');
  expect(run(script,{...manual,EXPECTED_SHA:'b'.repeat(40)}).status).not.toBe(0);
  expect(run(script,{GITHUB_REF:'refs/heads/main'}).status).not.toBe(0);
  expect(run(script,{GITHUB_EVENT_NAME:'workflow_dispatch'}).status).not.toBe(0);
});

test('only the tested dev head becomes a public prerelease and main stays a draft',()=>{
  const job=release.jobs.release;
  expect(job.needs).toEqual(['package','install']);
  const script=job.steps.find((step:{id:string})=>step.id==='create').run;
  const preview={RELEASE_SHA:sha,RELEASE_TAG:'v1.2.10-next.42.1'};
  const result=run(script,preview);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain(`--target ${sha} --prerelease --latest=false`);
  expect(result.outputs).toBe('tag='+preview.RELEASE_TAG+'\n');
  const stale=run(script,{...preview,DEV_HEAD:'b'.repeat(40)});
  expect(stale).toEqual({status:0,stdout:'',outputs:''});
  const stable=run(script,{...manual,RELEASE_SHA:sha,RELEASE_TAG:'v1.2.9'});
  expect(stable.stdout).toContain(`--target ${sha} --draft`);
  expect(stable.stdout).not.toContain('--prerelease');
});
