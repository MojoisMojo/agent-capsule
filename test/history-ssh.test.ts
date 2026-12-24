import {afterEach,beforeEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {configuredHosts} from '../src/history/hosts.ts';
import {receiveHistory} from '../src/history/ssh.ts';
import {writeFrame} from '../src/binary-frames.ts';

let root:string,home:string;
const node=process.env.CAPSULE_NODE24??Bun.which('node')!;
const shell=Bun.which('sh')!;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'recall-ssh-'));
  home=join(root,'local');
  mkdirSync(join(home,'.ssh','parts'),{recursive:true});
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
test('SSH enumeration handles nested includes, comments, duplicates and ignores patterns and Match conditions',()=>{
  const system=join(root,'ssh_config');
  const config=join(home,'.ssh','config');
  writeFileSync(system,'Host shared\n');
  writeFileSync(config,'Include "parts/*.conf"\nHost peer laptop # comment\nHost * !internal build-*\nMatch exec "never-run"\n');
  writeFileSync(join(home,'.ssh','parts','1.conf'),'Include more\nHost=peer shared\n');
  writeFileSync(join(home,'.ssh','more'),'Host extra\n');
  expect(configuredHosts(home,system)).toEqual({hosts:['extra','peer','shared','laptop'],incomplete:false});
  writeFileSync(config,'Include config\nHost -oBad good\n');
  expect(configuredHosts(home,system)).toEqual({hosts:['good','shared'],incomplete:true});
});

function log(profile:string,text:string){
  const directory=join(profile,'.pi','agent','sessions','--demo--');
  mkdirSync(directory,{recursive:true});
  writeFileSync(join(directory,'pi.jsonl'),[{type:'session',version:3,id:'repeat'},
    {type:'message',id:'a',message:{role:'user',content:text}},
    {type:'message',id:'b',message:{role:'toolResult',content:'HIDDEN'}}].map(x=>JSON.stringify(x)+'\n').join(''));
}
test('packaged CLI sends its reader to Node and Bun, keeps partial results and never logs remote diagnostics',()=>{
  const bin=join(root,'bin'),remote=join(root,'remote');
  mkdirSync(bin);
  const body='字'.repeat(60000);
  log(home,'local only');log(remote,body);
  for(const [name,runtime] of [['peer',node],['laptop',process.execPath]]){
    const dir=join(root,name);
    mkdirSync(dir);
    symlinkSync(runtime,join(dir,name==='peer'?'node':'bun'));
  }
  const nvm=join(root,'nvm-user','.nvm','versions','node','v20.0.0','bin');
  mkdirSync(nvm,{recursive:true});
  log(join(root,'nvm-user'),'nvm');
  symlinkSync(node,join(nvm,'node'));
  writeFileSync(join(home,'.ssh','config'),'Include parts/*.conf\nHost peer laptop denied offline missing\nHost *\n');
  writeFileSync(join(home,'.ssh','parts','hosts.conf'),'Host peer\n');
  writeFileSync(join(bin,'ssh'),'#!'+shell+'\n'+[
    'set -eu',
    'case "$*" in *-oBatchMode=yes*-oStrictHostKeyChecking=yes*) ;; *) exit 91 ;; esac',
    'while [ "$1" != -- ]; do shift; done',
    'case "$2" in denied) echo "Permission denied HIDDEN" >&2; exit 255 ;; offline) exit 255 ;; peer|laptop|missing|nvm) ;; *) exit 92 ;; esac',
    'export HOME="$ROOT/remote" PATH="$ROOT/$2"',
    'if [ "$2" = nvm ]; then export HOME="$ROOT/nvm-user"; fi',
    'cd "$HOME"',
    'exec "$SHELL" -c "$3"',
  ].join('\n'),{mode:0o700});
  const run=(...args:string[])=>spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),'recall','--json',...args],{
    cwd:home,env:{HOME:home,PATH:bin,ROOT:root,SHELL:shell,CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:12000});
  const local=run('--local');
  expect(local.status,local.stderr).toBe(0);
  expect(JSON.parse(local.stdout).sources).toHaveLength(1);
  const all=run();
  expect(all.status,all.stderr).toBe(0);
  const receipt=JSON.parse(all.stdout);
  expect(receipt,all.stdout).toMatchObject({status:'partial',complete:3,partial:0});
  const issues=(name:string)=>receipt.sources.find((s:any)=>s.source==='ssh:'+name).issues;
  expect(issues('denied')).toEqual({authentication:1});
  expect(issues('offline')).toEqual({unreachable:1});
  expect(issues('missing')).toEqual({'runtime-missing':1});
  expect(all.stdout+all.stderr).not.toContain('local only');
  const manifest=readFileSync(join(receipt.directory,'manifest.json'),'utf8');
  expect(manifest+all.stdout+all.stderr).not.toContain('HIDDEN');
  for(const session of JSON.parse(manifest).sessions){
    const content=JSON.parse(readFileSync(join(receipt.directory,session.path),'utf8'));
    expect(content.text=== (session.source==='local'?'local only':body)).toBeTrue();
  }
  expect(existsSync(join(remote,'.capsule'))).toBeFalse();
  expect(run('--host','-oBad').status).not.toBe(0);
  expect(run('--local','--host','peer').status).not.toBe(0);
  expect(JSON.parse(run('--host','laptop').stdout)).toMatchObject({complete:2,status:'complete'});
  expect(JSON.parse(run('--host','nvm').stdout)).toMatchObject({complete:2,status:'complete'});
},30000);

test('standalone Node without built-in SQLite still streams file sessions and reports unsupported databases',async()=>{
  log(home,'still visible');
  const segments=join(home,'.dsh','sessions','.segments');
  mkdirSync(segments,{recursive:true});
  writeFileSync(join(segments,'sessions.sqlite'),'');
  const run=spawnSync(node,['--no-experimental-sqlite','--input-type=module','-'],{
    input:readFileSync(join(import.meta.dir,'../lib/history-reader.js')),
    cwd:home,env:{HOME:home,PATH:process.env.PATH},timeout:10000});
  expect(run.status,run.stderr.toString()).toBe(0);
  const rows=[];
  for await(const row of receiveHistory((async function*(){yield run.stdout;})()))rows.push(row);
  expect(rows).toContainEqual({harness:'dsh',reason:'unsupported-database'});
  expect(rows).toContainEqual(expect.objectContaining({harness:'pi',messages:[expect.objectContaining({text:'still visible'})]}));
});

test('interrupted or forged SSH sessions are never yielded before a verified end frame',async()=>{
  async function attempt(update:object){
    const frames:Buffer[]=[];
    const id='a'.repeat(64);
    for(const frame of [{op:'history',version:1},{op:'begin',harness:'pi',profile:id,id,gaps:[]},
      {op:'message',id,index:0,role:'user',time:null,size:10,...update}]){
      await writeFrame(bytes=>{frames.push(bytes);},frame);
    }
    const rows=receiveHistory((async function*(){yield* frames;yield Buffer.from('short');})());
    await expect(rows.next()).rejects.toThrow();
  }
  for(const update of [{},{role:'tool'},{size:2**31},{index:9},{id:'../other'}])await attempt(update);
});
