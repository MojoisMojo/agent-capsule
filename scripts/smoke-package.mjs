// Exercise the package through Node in an isolated installation and profile.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {scanPackage} from './check-package-public.mjs';

const {values}=parseArgs({options:{tarball:{type:'string'},'keep-output':{type:'boolean'}}});
const root=fileURLToPath(new URL('..',import.meta.url));
const temporary=mkdtempSync(join(tmpdir(),'capsule-package-smoke-'));
function run(command,args,options={}){
  const result=spawnSync(command,args,{cwd:temporary,encoding:'utf8',timeout:120000,...options});
  if(result.error)throw result.error;
  assert.equal(result.status,0,result.stderr||result.stdout||command+' failed');
  return result.stdout;
}
try{
  const tarball=values.tarball?resolve(values.tarball):join(temporary,
    JSON.parse(run('npm',['pack','--ignore-scripts','--json','--pack-destination',temporary],{cwd:root}))[0].filename);
  const publicScan=scanPackage(tarball);
  assert.equal(publicScan.findings.length,0,'Package privacy check failed: '+JSON.stringify(publicScan));
  const home=join(temporary,'home'),project=join(temporary,'project'),target=join(temporary,'target');
  for(const directory of [home,project,target])mkdirSync(directory,{recursive:true});
  const env={...process.env,HOME:home,CAPSULE_HOME:join(home,'capsule'),CODEX_HOME:join(home,'codex'),
    PI_CODING_AGENT_DIR:join(home,'pi'),DSH_HOME:join(home,'dsh'),CLAUDE_CONFIG_DIR:join(home,'claude'),
    npm_config_cache:join(temporary,'npm-cache'),npm_config_userconfig:join(home,'.npmrc')};
  for(const key of ['CODEX_THREAD_ID','NODE_PATH','NODE_OPTIONS'])delete env[key];
  const prefix=join(temporary,'installed');
  run('npm',['install','--prefix',prefix,'--omit=dev','--no-audit','--no-fund',tarball],{env});
  const installed=join(prefix,'node_modules','agent-capsule');
  const manifest=JSON.parse(readFileSync(join(installed,'package.json'),'utf8'));
  for(const file of [manifest.bin.cap,'lib/index.js','lib/native-io.js','lib/pi.js','lib/dsh.js',
    'lib/capture-worker.js','lib/projection-pi.js','lib/projection-dsh.js','integrations/dsh/cordis.patch.yml'])
    assert(existsSync(join(installed,file)),'Missing package entry: '+file);
  await import(pathToFileURL(join(installed,'lib/index.js')).href);
  const cli=(...args)=>run(process.execPath,[join(installed,manifest.bin.cap),...args],{cwd:project,env});
  assert.match(cli('--help'),/capsule/i);
  assert.match(run(join(prefix,'node_modules','.bin','cap'),['--help'],{cwd:project,env}),/capsule/i);
  JSON.parse(cli('--json'));assert(!existsSync(env.CAPSULE_HOME),'Welcome must remain read-only');
  const session=join(temporary,'source.jsonl');
  const rows=[{type:'session',version:3,id:'package-smoke',cwd:project,timestamp:'2026-01-01T00:00:00Z'},
    {type:'message',id:'user',parentId:null,timestamp:'2026-01-01T00:00:01Z',message:{role:'user',content:[{type:'text',text:'Remember PACKAGE_SMOKE.'}]}},
    {type:'message',id:'assistant',parentId:'user',timestamp:'2026-01-01T00:00:02Z',message:{role:'assistant',stopReason:'stop',content:[{type:'text',text:'PACKAGE_SMOKE recorded.'}]}}];
  writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  writeFileSync(join(project,'marker.txt'),'package smoke\n');
  const archive=join(temporary,'session.capsule');
  const packed=JSON.parse(cli('pack','smoke','--harness','pi','--session',session,'-o',archive,'--json'));
  assert.equal(packed.archive,archive);assert(existsSync(archive));
  const restored=JSON.parse(cli('open',archive,'--attach',target,'--to','pi','--json'));
  assert.equal(restored.workspace,target);assert(existsSync(restored.session));
  assert.equal(readFileSync(join(target,'marker.txt'),'utf8'),'package smoke\n');
  assert(readFileSync(restored.session,'utf8').includes('PACKAGE_SMOKE'));
  assert.notEqual(restored.sessionId,'package-smoke');
  console.log('Package '+manifest.version+': Node import, help, read-only welcome and isolated file migration passed.');
  console.log('Public package scan: '+publicScan.files+' files, zero path/recognizable-credential findings.');
  console.log('Archive SHA-256: '+createHash('sha256').update(readFileSync(tarball)).digest('hex'));
  console.log('Pi/DSH plugin entries are present; this smoke does not assert native host loading or model continuation.');
}finally{
  if(values['keep-output'])console.log('Smoke artifacts: '+temporary);
  else rmSync(temporary,{recursive:true,force:true});
}
