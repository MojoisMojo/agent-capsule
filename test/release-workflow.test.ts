import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {parse} from 'yaml';
import semver from 'semver';
import compatibility from '../compatibility.json';
import {harnessCatalog,registeredHarnesses} from '../src/harnesses/catalog.ts';

function workflow(name:string) {
  return parse(readFileSync(join(import.meta.dir, '../.github/workflows', name+'.yml'), 'utf8'));
}
const release=workflow('release');
const sha='a'.repeat(40);
const dev={GITHUB_REF:'refs/heads/dev'};
const inputs=release.on.workflow_dispatch.inputs;
const versionStep=release.jobs.package.steps.find((step:{id:string})=>step.id==='version');
const createStep=release.jobs.release.steps.find((step:{id:string})=>step.id==='create');

test('migration annotations identify doctor failures without displaying paths, refs or raw output',async()=>{
  const {doctorFailure}=await import(join(import.meta.dir,'../scripts/migration-diagnostics.mjs'));
  const privateText='private-fixture'.repeat(80);
  const failure=(status:string,errors:string[])=>doctorFailure({
    status:1,stderr:privateText,stdout:JSON.stringify({harnesses:[privateText],
      store:{valid:false,path:privateText,seal:{status},errors}}),
  });
  expect(failure('changed',['Verified graph seal changed; revalidate the store'])).toBe(
    'doctor exit=1 store=invalid seal=changed errors=1 causes=seal-unavailable');
  expect(failure('invalid',['Error: EBUSY: '+privateText])).toBe(
    'doctor exit=1 store=invalid seal=invalid errors=1 causes=EBUSY');
  expect(failure('invalid',['Error: statement has been finalized '+privateText])).toBe(
    'doctor exit=1 store=invalid seal=invalid errors=1 causes=statement-finalized');
  expect(failure('verified',[privateText+': Error: Corrupt object '+privateText,privateText])).toBe(
    'doctor exit=1 store=invalid seal=verified errors=2 causes=corrupt-object,other');
  expect(failure(privateText,[privateText])).toBe('doctor exit=1 store=invalid seal=unknown errors=1 causes=other');
  expect(doctorFailure({status:1,stdout:'{'+privateText,stderr:privateText})).toBe('doctor exit=1 no store report');
});

test('release notes separate the current baseline from historical checks and keep all evidence',()=>{
  const result=spawnSync(process.execPath,[join(import.meta.dir,'../.github/release-notes.ts')],{
    encoding:'utf8',env:{...process.env,GITHUB_SERVER_URL:'https://github.com',GITHUB_REPOSITORY:'example/capsule',GITHUB_SHA:sha},
  });
  expect(result.status,result.stderr).toBe(0);
  const [table,details]=result.stdout.split('<details>');
  const rows=table.split('\n').filter(line=>line.startsWith('| ')).slice(2);
  expect(rows).toHaveLength(registeredHarnesses.length);
  for(const id of registeredHarnesses){
    const {baseline,checks}=compatibility[id];
    const row=rows.find(line=>line.startsWith('| '+harnessCatalog[id].displayName+' '))!;
    const [version,other]=[2,5].map(index=>row.split('|')[index].trim());
    expect(version.split(' ')).toContain(baseline);
    expect(Object.keys(checks)).toContain(baseline);
    const expected=Object.keys(checks).filter(v=>v!==baseline);
    const listed=other==='—'?[]:other.split(', ').map(label=>label.slice(1,-1));
    expect(listed).toEqual(expected.sort(semver.rcompare));
    for(const [v,scope] of Object.entries(checks))expect(details).toContain('`'+v+'` — '+scope);
  }
});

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

test('Start updates the shared badge, archive example and Git plugins without editing either homepage',()=>{
  const step=workflow('version').jobs.version.steps.find((s:{id?:string})=>s.id==='version');
  const cwd=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'version-pr-'));
  const env={PATH:process.env.PATH,HOME:cwd,GIT_CONFIG_NOSYSTEM:'1',BUMP:'patch',GITHUB_OUTPUT:'output',npm_config_offline:'true'};
  const write=(file:string,text:string)=>{
    mkdirSync(dirname(join(cwd,file)),{recursive:true});
    writeFileSync(join(cwd,file),text);
  };
  const git=(...args:string[])=>{
    const result=spawnSync('git',args,{cwd,env,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const marketplace='.claude-plugin/marketplace.json';
  const files=['integrations/claude/.claude-plugin/plugin.json','integrations/antigravity/plugin.json'];
  const plugin={name:'agent-capsule',version:'1.0.0',description:'fixture'};
  const other={name:'other',version:'9.0.0'};
  const bump=()=>spawnSync('bash',['-eo','pipefail','-c',step.run],{cwd,env,encoding:'utf8'});
  const source=(file:string)=>readFileSync(join(import.meta.dir,'..',file),'utf8');
  const archive=(version:string)=>'<!-- package-archive -->`agent-capsule-'+version+'.tgz`';
  const historical='Previous example: agent-capsule-2.4.0.tgz';
  const badge='docs/assets/readme/package.svg';
  try {
    const pkg=JSON.parse(source('package.json'));
    write('package.json',JSON.stringify({name:'agent-capsule',version:'2.4.5',scripts:{version:pkg.scripts.version}}));
    write('scripts/sync-version.mjs',source('scripts/sync-version.mjs'));
    write(badge,source(badge));
    const guide=source('docs/README.md').trim();
    expect(guide).toContain(archive(pkg.version));
    write('docs/README.md',guide.replace(archive(pkg.version),archive('2.4.5'))+'\n'+historical);
    for(const doc of ['README.md','README.zh-CN.md'])write(doc,source(doc));
    for(const file of files)write(file,JSON.stringify(plugin));
    write(marketplace,JSON.stringify({plugins:[other,plugin]}));
    git('init','-q');
    git('add','--all');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture');
    const result=bump();
    expect(result.status,result.stderr).toBe(0);
    expect(readFileSync(join(cwd,'output'),'utf8')).toBe('tag=v2.4.6\n');
    const {version}=JSON.parse(git('show','HEAD:package.json'));
    expect(version).toBe('2.4.6');
    const svg=git('show','HEAD:'+badge);
    expect(svg).toContain(`aria-label="package: agent-capsule ${version}"`);
    expect(svg).toContain(`<title>package: agent-capsule ${version}</title>`);
    expect(svg).toContain(`>agent-capsule ${version}</text>`);
    expect(git('show','HEAD:docs/README.md')).toBe(guide.replace(archive(pkg.version),archive(version))+'\n'+historical);
    for(const doc of ['README.md','README.zh-CN.md'])expect(git('show','HEAD:'+doc)).toBe(source(doc).trim());
    const updated={...plugin,version};
    expect(JSON.parse(git('show','HEAD:'+marketplace))).toEqual({plugins:[other,updated]});
    for(const file of files)expect(JSON.parse(git('show','HEAD:'+file))).toEqual(updated);
    const head=git('rev-parse','HEAD');
    for(const plugins of [[other],[plugin,plugin]]){
      write(marketplace,JSON.stringify({plugins}));
      const invalid=bump();
      expect(invalid.status).not.toBe(0);
      expect(invalid.stderr).toContain('Expected one agent-capsule plugin');
      expect(git('rev-parse','HEAD')).toBe(head);
    }
    write(marketplace,git('show','HEAD:'+marketplace));
    for(const doc of [historical,archive(version)+'\n'+archive(version)]){
      write('docs/README.md',doc);
      const invalid=bump();
      expect(invalid.status).not.toBe(0);
      expect(invalid.stderr).toContain('Expected one package archive example');
      expect(git('rev-parse','HEAD')).toBe(head);
      expect(readFileSync(join(cwd,badge),'utf8').trim()).toBe(svg);
    }
    // Local npm version runs the same synchronizer via the lifecycle hook.
    write('docs/README.md',archive(version));
    const local=spawnSync('npm',['version','minor','--no-git-tag-version','--no-package-lock'],{cwd,env,encoding:'utf8'});
    expect(local.status,local.stderr).toBe(0);
    expect(git('show',':'+badge)).toContain('>agent-capsule 2.5.0</text>');
    expect(git('show',':docs/README.md')).toBe(archive('2.5.0'));
    expect(JSON.parse(git('show',':'+marketplace))).toEqual({plugins:[other,{...plugin,version:'2.5.0'}]});
  } finally { rmSync(cwd,{recursive:true,force:true}); }
},15_000);

test('npm READMEs show the packaged version even when the source badge is older',()=>{
  const temp=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'readme-pack-'));
  const cwd=join(temp,'source');
  const env={PATH:process.env.PATH,HOME:temp,GIT_CONFIG_NOSYSTEM:'1',npm_config_offline:'true',TMPDIR:temp};
  const run=(command:string,...args:string[])=>{
    const result=spawnSync(command,args,{cwd,env,encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
    return result.stdout.trim();
  };
  const pages=['README.md','README.zh-CN.md'];
  const badge='docs/assets/readme/package.svg';
  try {
    for(const file of ['scripts/pack-public.mjs',badge,'README.en.md']){
      mkdirSync(dirname(join(cwd,file)),{recursive:true});
      copyFileSync(join(import.meta.dir,'..',file),join(cwd,file));
    }
    const {version}=JSON.parse(readFileSync(join(import.meta.dir,'../package.json'),'utf8'));
    writeFileSync(join(cwd,'package.json'),JSON.stringify({name:'agent-capsule',version,files:[...pages,'README.en.md']}));
    for(const page of pages){
      const source=readFileSync(join(import.meta.dir,'..',page),'utf8');
      const line=source.split('\n').find(line=>line.includes(badge))!;
      writeFileSync(join(cwd,page),line+'\n\nUse @latest or @next.\n');
    }
    run('git','init','-q');
    run('git','add','--all');
    run('git','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','source');
    const revision=run('git','rev-parse','HEAD');
    for(const target of [version,'98.7.6-dev.2','98.7.6']){
      const [plan]=JSON.parse(run('node','scripts/pack-public.mjs','--release-version',target,'--out',temp));
      expect(plan.version).toBe(target);
      for(const page of pages){
        const text=run('tar','-xOzf',join(temp,plan.filename),'package/'+page);
        expect(text).toContain('Use @latest or @next.');
        if(target===version)expect(text).toContain('/'+revision+'/'+badge);
        else {
          expect(text).not.toContain(badge);
          expect(text).toContain(`https://www.npmjs.com/package/agent-capsule/v/${target}">agent-capsule ${target}</a>`);
        }
      }
      expect(run('git','status','--porcelain')).toBe('');
    }
  } finally { rmSync(temp,{recursive:true,force:true}); }
},15_000);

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

test('the read-only golden job checks the existing candidate from the exact release commit',()=>{
  const job=release.jobs.golden;
  expect(job.needs).toBe('package');
  expect(job.permissions).toEqual({contents:'read'});
  const step=(action:string)=>job.steps.find((s:{uses?:string})=>s.uses?.startsWith(action+'@'));
  expect(step('actions/checkout').with).toMatchObject({ref:'${{ needs.package.outputs.sha }}','persist-credentials':false});
  expect(step('actions/download-artifact').with.name).toBe('candidate');
  const verify=job.steps.at(-1);
  expect(verify.env.RELEASE_TAG).toBe('${{ needs.package.outputs.tag }}');
  expect(verify.env.RELEASE_SHA).toBe('${{ needs.package.outputs.sha }}');
  expect(verify.run).toContain('sha256sum -c SHA256SUMS');
  expect(verify.run).toContain('scripts/release-golden/verify.py "$RUNNER_TEMP/candidate/agent-capsule-${RELEASE_TAG#v}.tgz"');
  expect(verify.run).not.toMatch(/run build|npm publish|gh release/);
});

test('stable and preview drafts use the tested commit and reject late collisions',()=>{
  expect(release.jobs.release.needs).toEqual(['package','install','golden']);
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

test('macOS native helper keeps the linker default content UUID for both slices',()=>{
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'workspace-stat-link-'));
  try {
    mkdirSync(join(root,'scripts'));
    mkdirSync(join(root,'src/native'),{recursive:true});
    mkdirSync(join(root,'lib'));
    copyFileSync(join(import.meta.dir,'../scripts/build-workspace-stat.sh'),join(root,'scripts/build-workspace-stat.sh'));
    writeFileSync(join(root,'src/native/workspace-stat-darwin.c'),'int main(void) { return 0; }\n');
    const compiler=join(root,'clang');
    const lipo=join(root,'lipo');
    const log=join(root,'link-log');
    writeFileSync(compiler,`#!/bin/sh
set -eu
arch= output=
while [ "$#" -gt 0 ]; do
  case "$1" in
    *-no_uuid*|*-random_uuid*) echo 'invalid UUID mode' >&2; exit 1 ;;
    -arch) shift; arch=$1 ;;
    -o) shift; output=$1 ;;
  esac
  shift
done
test -n "$arch" && test -n "$output"
printf '%s\n' "$arch" >> "$LINK_LOG"
: > "$output"
`,{mode:0o755});
    writeFileSync(lipo,`#!/bin/sh
set -eu
test "$1" = -create && test -f "$2" && test -f "$3" && test "$4" = -output
: > "$5"
`,{mode:0o755});
    const result=spawnSync('sh',[join(root,'scripts/build-workspace-stat.sh')],{
      cwd:root,encoding:'utf8',env:{PATH:process.env.PATH,HOME:root,TMPDIR:root,
        CC:compiler,SDKROOT:root,LIPO:lipo,LINK_LOG:log},
    });
    expect(result.status).toBe(0);
    expect(readFileSync(log,'utf8')).toBe('x86_64\narm64\n');
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('release uses Intel macOS runners and checks both binary architectures',()=>{
  expect(release.jobs.package['runs-on']).toBe('macos-26-intel');
  expect(release.jobs.install.strategy.matrix.include).toEqual([
    {os:'ubuntu-latest', node:'22'},
    {os:'macos-26-intel', node:'24'},
  ]);
  const scan=release.jobs.package.steps.find((step:{name?:string})=>step.name==='Scan the unpacked npm archive and checksum the release');
  expect(scan.run).toContain('lipo "$payload/lib/workspace-stat-darwin" -verify_arch arm64 x86_64');
  expect(scan.run).toContain('xcrun dwarfdump --uuid "$payload/lib/workspace-stat-darwin"');
  for(const arch of ['arm64','x86_64'])expect(scan.run).toContain(`\\(${arch}\\) `);
  expect(scan.run).toContain('/usr/bin/arch -x86_64 "$payload/lib/workspace-stat-darwin" "$fixture"');
});

const arm64=workflow('release-arm64');
const armCandidate=arm64.jobs.plan.steps.find((step:{id?:string})=>step.id==='candidate');
const armHistory=arm64.jobs.plan.steps.find((step:{id?:string})=>step.id==='history');

test('Apple Silicon verification is independent of the release and reads the original candidate',()=>{
  expect(arm64.on.workflow_run).toEqual({workflows:['Prepare Capsule release'],types:['completed'],branches:['main','dev']});
  expect(arm64.permissions).toEqual({contents:'read',actions:'read'});
  expect(arm64.jobs.plan.if).toContain("github.event.workflow_run.head_repository.full_name == github.repository");
  expect(arm64.jobs.plan.if).toContain("github.event.workflow_run.conclusion == 'success'");
  expect(arm64.jobs.plan.if).toContain("github.event.workflow.path == '.github/workflows/release.yml'");
  expect(armCandidate.env.VERIFIER_SHA).toBe('${{ github.workflow_sha }}');
  expect(arm64.jobs.plan.if).toContain("github.event.workflow_run.event == 'workflow_dispatch'");
  expect(arm64.jobs.verify.if).toBe("needs.plan.outputs.required == 'true'");
  expect(arm64.jobs.verify['runs-on']).toBe('macos-26');
  for(const job of [arm64.jobs.plan,arm64.jobs.verify]){
    const download=job.steps.find((step:{uses?:string})=>step.uses?.startsWith('actions/download-artifact@'));
    expect(download.with.name).toBe('candidate');
    expect(download.with['run-id']).toBe('${{ github.event.workflow_run.id }}');
  }
  const native=arm64.jobs.verify.steps.find((step:{name?:string})=>step.name==='Install the candidate and run the ARM64 workspace observer');
  expect(native.run).toContain('npm install --global --prefix "$prefix"');
  expect(native.run).toContain('ARCHIVE_SHA256');
  expect(native.run).toContain('NATIVE_SHA256');
  expect(native.run).toContain('/usr/bin/arch -arm64 "$observer"');
  expect(native.run).toContain('"$changed_digest" != "$digest"');
  expect(arm64.jobs.verify.steps.at(-1).with.name).toBe('arm64-verified-${{ needs.plan.outputs.fingerprint }}');
  expect(release.jobs.release.needs).toEqual(['package','install','golden']);
  expect(JSON.stringify(arm64)).not.toMatch(/npm publish|gh release create|git push/);
});

test('native fingerprint changes only with relevant inputs or a different packaged binary',()=>{
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'arm64-candidate-'));
  const repo=join(root,'repo');
  const payload=join(root,'payload');
  const candidate=join(root,'candidate');
  try {
    mkdirSync(join(repo,'src/native'),{recursive:true});
    mkdirSync(join(repo,'scripts'));
    mkdirSync(join(payload,'package/lib'),{recursive:true});
    mkdirSync(candidate);
    const fixtureEnv={PATH:process.env.PATH,HOME:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
    const command=(cmd:string,args:string[],cwd=repo)=>{
      const result=spawnSync(cmd,args,{cwd,encoding:'utf8',env:fixtureEnv});
      if(result.status!==0)throw new Error(`${cmd} failed: ${result.stderr}`);
      return result.stdout.trim();
    };
    command('git',['init','-q']);
    const commit=()=>{
      command('git',['add','--all']);
      command('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','fixture']);
      return command('git',['rev-parse','HEAD']);
    };
    writeFileSync(join(repo,'src/native/observer.c'),'int main(void) { return 0; }\n');
    writeFileSync(join(repo,'scripts/build-workspace-stat.sh'),'build fixture\n');
    writeFileSync(join(repo,'README.md'),'initial notes\n');
    const inspect=(source:string,version:string,binary:string,branch='main',manifestSha=source,verifierBlob='b'.repeat(40),dependencies:Record<string,string>={})=>{
      rmSync(candidate,{recursive:true,force:true});
      mkdirSync(candidate);
      writeFileSync(join(payload,'package/package.json'),JSON.stringify({name:'agent-capsule',version,gitHead:manifestSha,dependencies}));
      writeFileSync(join(payload,'package/lib/workspace-stat-darwin'),binary);
      const file=`agent-capsule-${version}.tgz`;
      const archive=join(candidate,file);
      command('tar',['-czf',archive,'-C',payload,'package']);
      const digest=createHash('sha256').update(readFileSync(archive)).digest('hex');
      writeFileSync(join(candidate,'SHA256SUMS'),`${digest}  ${file}\n`);
      const output=join(root,'outputs');
      writeFileSync(output,'');
      const stubs=`
        if ! command -v sha256sum >/dev/null; then
          function sha256sum() { shasum -a 256 "$@"; }
        fi
        function gh() {
          [[ "$*" == 'api repos/fixture/project/contents/.github/workflows/release-arm64.yml?ref='$VERIFIER_SHA' --jq .sha' ]] && printf '%s\n' "$VERIFIER_BLOB"
        }
      `;
      const result=spawnSync('bash',['-eo','pipefail','-c',`${stubs}\n${armCandidate.run}`],{
        cwd:repo,encoding:'utf8',env:{...fixtureEnv,RUNNER_TEMP:root,GITHUB_REPOSITORY:'fixture/project',
          SOURCE_SHA:source,SOURCE_BRANCH:branch,VERIFIER_SHA:sha,VERIFIER_BLOB:verifierBlob,
          GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:join(root,'summary')},
      });
      const values=Object.fromEntries(readFileSync(output,'utf8').trim().split('\n').filter(Boolean).map(line=>line.split('=')));
      return {status:result.status,values,stderr:result.stderr};
    };
    const first=inspect(commit(),'1.2.3','fixture-binary');
    expect(first.status).toBe(0);
    expect(first.values.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    writeFileSync(join(repo,'README.md'),'changed notes\n');
    writeFileSync(join(repo,'src/cli.ts'),'export const fixture = true;\n');
    const documentation=inspect(commit(),'1.2.4','fixture-binary');
    expect(documentation.status).toBe(0);
    expect(documentation.values.fingerprint).toBe(first.values.fingerprint);
    expect(documentation.values.archive_sha256).not.toBe(first.values.archive_sha256);
    writeFileSync(join(repo,'src/workspace-observation.ts'),'export const observer = 1;\n');
    const legacyObserver=inspect(commit(),'1.2.4','fixture-binary');
    expect(legacyObserver.status).toBe(0);
    expect(legacyObserver.values.fingerprint).not.toBe(documentation.values.fingerprint);
    mkdirSync(join(repo,'src/workspace'));
    writeFileSync(join(repo,'src/workspace/observation.ts'),'export const observer = 2;\n');
    const observer=inspect(commit(),'1.2.4','fixture-binary');
    expect(observer.status).toBe(0);
    expect(observer.values.fingerprint).not.toBe(legacyObserver.values.fingerprint);
    writeFileSync(join(repo,'src/native/observer.c'),'int main(void) { return 1; }\n');
    const native=inspect(commit(),'1.2.5','fixture-binary');
    expect(native.status).toBe(0);
    expect(native.values.fingerprint).not.toBe(observer.values.fingerprint);
    writeFileSync(join(repo,'scripts/build-workspace-stat.sh'),'updated toolchain fixture\n');
    const source=commit();
    const toolchain=inspect(source,'1.2.6-dev.1','fixture-binary','dev');
    expect(toolchain.status).toBe(0);
    expect(toolchain.values.fingerprint).not.toBe(native.values.fingerprint);
    const newBinary=inspect(source,'1.2.6-dev.2','changed-binary','dev');
    expect(newBinary.status).toBe(0);
    expect(newBinary.values.fingerprint).not.toBe(toolchain.values.fingerprint);
    const updatedVerifier=inspect(source,'1.2.6-dev.2','changed-binary','dev',source,'c'.repeat(40));
    expect(updatedVerifier.status).toBe(0);
    expect(updatedVerifier.values.fingerprint).not.toBe(newBinary.values.fingerprint);
    const nativeDependency=inspect(source,'1.2.6-dev.2','changed-binary','dev',source,'c'.repeat(40),{libsql:'0.5.29'});
    expect(nativeDependency.status).toBe(0);
    expect(nativeDependency.values.fingerprint).not.toBe(updatedVerifier.values.fingerprint);
    expect(inspect(source,'1.2.6-dev.2','changed-binary','dev',source,'invalid').status).not.toBe(0);
    expect(inspect(source,'1.2.7','fixture-binary','dev').status).not.toBe(0);
    expect(inspect(source,'1.2.7','fixture-binary','main',sha).status).not.toBe(0);
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('missing or failed verification retries; only a successful run of this workflow can skip ARM64',()=>{
  const stub=`
    function gh() {
      case "$*" in
        "api "*/actions/workflows/release-arm64.yml" --jq "*)
          [[ "$LOOKUP" != failed ]] && echo 7 ;;
        "api --paginate "*/actions/artifacts?name=*) printf '%s\n' "$RECEIPTS" ;;
        "api "*/actions/runs/11" --jq "*) printf '7\nworkflow_run\nfailure\n' ;;
        "api "*/actions/runs/12" --jq "*) printf '8\nworkflow_run\nsuccess\n' ;;
        "api "*/actions/runs/13" --jq "*) printf '7\nworkflow_run\nsuccess\n' ;;
        "api "*/actions/runs/14" --jq "*) printf '7\npull_request\nsuccess\n' ;;
        *) exit 2 ;;
      esac
    }
  `;
  const required=(receipts:string,lookup='ok')=>run(armHistory.run,{
    FINGERPRINT:sha,RECEIPTS:receipts,LOOKUP:lookup,GITHUB_SERVER_URL:'https://example.invalid',
  },stub);
  for(const receipts of ['', '11', '12', '14', '11\n12\n14']){
    const result=required(receipts);
    expect(result.status).toBe(0);
    expect(result.outputs).toBe('required=true\n');
  }
  expect(required('13','failed').outputs).toBe('required=true\n');
  expect(required('11\n13').outputs).toBe('required=false\n');
});

test('macOS release reaches its build and checks with ripgrep missing and Homebrew unavailable',()=>{
  const build=release.jobs.package.steps.find((step:{name?:string})=>step.name==='Build and check the release');
  const result=run(build.run,{RELEASE_TAG:'v1.2.3'},`
    function command() {
      [[ "$*" == '-v rg' ]] && return 1
      builtin command "$@"
    }
    function brew() { echo 'Homebrew attempted'; return 124; }
    function bun() { echo "bun $*"; }
    function git() { [[ "$*" == 'restore -- package.json' ]]; }
  `);
  expect(result.status).toBe(0);
  expect(result.stdout).not.toContain('Homebrew attempted');
  expect(result.stdout).toContain('bun install --frozen-lockfile');
  expect(result.stdout).toContain('bun run build');
  expect(result.stdout).toContain('bun run check');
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
