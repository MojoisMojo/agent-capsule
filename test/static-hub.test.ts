import {expect,test} from 'bun:test';
import {createServer} from 'node:http';
import {createReadStream,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {buildStarterImages} from '../scripts/build-starter-hub.ts';
import {buildHub,pullHub} from '../src/transport/static-hub.ts';
import {Store} from '../src/store.ts';
import {auditShare} from '../src/share-audit.ts';
import {workflows} from '../examples/starter-agents/workflows.ts';

const cli = resolve(import.meta.dir,'../lib/cli.js');
const run = promisify(execFile);
const scratch = () => realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'hub-test-')));
async function serve(directory:string) {
  const requests:string[]=[];
  const server=createServer((req,res)=>{
    requests.push(String(req.method)+' '+req.url);
    const path=join(directory,String(req.url));
    if(req.method!=='GET'||!existsSync(path)){res.writeHead(404).end();return;}
    createReadStream(path).pipe(res);
  });
  await new Promise<void>((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});
  const addr=server.address();
  if(!addr||typeof addr==='string')throw new Error('Missing static origin');
  return {url:'http://127.0.0.1:'+addr.port+'/hub/',requests,close:async()=>{
    const closed=new Promise<void>(done=>server.close(()=>done()));server.closeAllConnections();await closed;
  }};
}

test('shipped starters reproduce and attach through a read-only static origin on all four harnesses',async()=>{
  const root=scratch(), hub=join(root,'hub'),source=new Store(join(root,'source'));
  let origin:Awaited<ReturnType<typeof serve>>|undefined;
  try{
    buildStarterImages(source);
    const command=(...args:string[])=>run(process.execPath,[cli,...args],{cwd:root,env:{PATH:process.env.PATH,HOME:root,TMPDIR:root,AGENT_GO_HOME:join(root,'home')}});
    const {stdout}=await command('hub','build','--store',source.root,'--out',hub);
    const catalog=JSON.parse(stdout);
    expect(catalog.refs).toHaveLength(3);
    expect(readFileSync(join(hub,'index.json'))).toEqual(readFileSync(resolve(import.meta.dir,'./fixtures/hub/index.json')));
    origin=await serve(root);
    for(const {name,skill,turns} of workflows) {
      const descriptor=catalog.refs.find((r:{name:string})=>r.name===name);
      const proof=auditShare(source,name);
      expect(proof.findings).toEqual([]);
      const archive='bundles/'+descriptor.sha256+'.capsule';
      expect(readFileSync(join(hub,archive))).toEqual(readFileSync(resolve(import.meta.dir,'./fixtures/hub',archive)));
      expect(readFileSync(join(hub,name+'.capsule'))).toEqual(readFileSync(resolve(import.meta.dir,'./fixtures/hub',name+'.capsule')));
      expect(readFileSync(join(hub,name+'.capsule')).subarray(0,8).equals(Buffer.from('CAPSULE1','ascii'))).toBe(true);
      // The files linked from the landing page are also GitHub Release assets.
      // Check the exact public bytes and run the documented local-file path.
      const download=resolve(import.meta.dir,'../docs/samples',name+'.capsule');
      expect(readFileSync(download)).toEqual(readFileSync(join(hub,archive)));
      const sums=readFileSync(resolve(import.meta.dir,'../docs/samples/SHA256SUMS'),'utf8').split('\n');
      expect(sums).toContain(descriptor.sha256+'  '+name+'.capsule');
      const review=JSON.parse((await command('audit',download,'--json')).stdout);
      expect(review.passed).toBe(true);
      expect(review.findings).toEqual([]);
      const project=join(root,'download-'+name);
      mkdirSync(project);
      writeFileSync(join(project,'draft.txt'),'First draft\n');
      await command('load',download,'--attach',project,'--to','codex','--json');
      expect(readFileSync(join(project,'draft.txt'),'utf8')).toBe('First draft\n');
      expect(existsSync(join(project,'.agents','skills',skill,'worksheet.md'))).toBe(true);
      for(const target of ['pi','dsh','codex','claude']){
        const work=join(root,name+'-'+target);
        mkdirSync(work);
        writeFileSync(join(work,'draft.txt'),'Original material\n');
        const before=origin.requests.length;
        const response=await command('clone',origin.url+name,'--store',join(root,'recv-'+target),'--attach',work,'--target',target);
        const {restored,archiveSha256,resume}=JSON.parse(response.stdout);
        expect(origin.requests.slice(before)).toEqual(['GET /hub/refs/'+name+'.json','GET /hub/'+archive]);
        expect(archiveSha256).toBe(descriptor.sha256);
        expect(restored.workspace).toBe(work);
        expect(restored.harness).toBe(target);
        expect(readFileSync(join(work,'draft.txt'),'utf8')).toBe('Original material\n');
        const installed=restored.activatedResources.find((path:string)=>path.endsWith('/'+skill));
        expect(readFileSync(join(work,installed,'worksheet.md'),'utf8')).toContain('|');
        expect(resume).toContain(work);
        const state=readFileSync(restored.session,'utf8');
        expect(state).toContain(turns[1][0]);
        expect(state).toContain(turns.at(-1)![1]);
      }
    }
  }finally{if(origin)await origin.close();rmSync(root,{recursive:true,force:true});}
},120000);

test('a rejected publication, wrong advertised image and damaged transport leave old refs intact',async()=>{
  const root=scratch(),store=new Store(join(root,'source')),receiver=new Store(join(root,'receiver'));
  const hub=join(root,'hub'),name='tdd-bug-hunter';
  let origin:Awaited<ReturnType<typeof serve>>|undefined;
  try{
    buildStarterImages(store);
    const catalog=await buildHub(store,hub,[name]);
    const record=catalog.refs[0],index=readFileSync(join(hub,'index.json'));
    await expect(buildHub(store,hub,undefined,['Reproduce a defect'])).rejects.toThrow('Public sharing blocked');
    expect(readFileSync(join(hub,'index.json'))).toEqual(index);
    expect(readdirSync(join(hub,'refs'))).toEqual([name+'.json']);
    origin=await serve(root);
    await pullHub(receiver,origin.url+name);
    const ref=join(hub,'refs',name+'.json');
    writeFileSync(ref,JSON.stringify({...record,image:'f'.repeat(64)}));
    await expect(pullHub(receiver,origin.url+name)).rejects.toThrow('advertised image');
    expect(receiver.readRef(name)).toBe(record.image);
    writeFileSync(ref,JSON.stringify(record));
    const file=join(hub,'bundles',record.sha256+'.capsule'),bytes=readFileSync(file);bytes[100]^=1;writeFileSync(file,bytes);
    await expect(pullHub(receiver,origin.url+name)).rejects.toThrow('digest or length');
    expect(receiver.readRef(name)).toBe(record.image);
    expect(receiver.fsck().valid).toBe(true);
    expect(readdirSync(dirname(ref))).toEqual([name+'.json']);
  }finally{if(origin)await origin.close();rmSync(root,{recursive:true,force:true});}
},30000);
