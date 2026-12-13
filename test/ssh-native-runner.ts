import {mkdirSync,renameSync,readFileSync,writeFileSync} from 'node:fs';
import {Transform} from 'node:stream';
import {handoffSSH,serveSSHStdio,syncSSH,pullSSH,nativeSSHTransfer} from '../src/ssh.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';

if(process.argv[2]==='transport-stdio'){
  const profile=JSON.parse(readFileSync(process.env.CAPSULE_TEST_PEER_ENV!,'utf8'));
  for(const key of Object.keys(process.env))delete process.env[key];Object.assign(process.env,profile);
  let input:NodeJS.ReadableStream=process.stdin;
  if(process.env.CAPSULE_TEST_LEGACY_PEER==='1'){
    let pending=Buffer.alloc(0),done=false;
    input=process.stdin.pipe(new Transform({transform(chunk,_encoding,next){
      if(done){this.push(chunk);next();return;}
      pending=Buffer.concat([pending,chunk]);if(pending.length<4||pending.length<4+pending.readUInt32BE())return next();
      const length=pending.readUInt32BE(),hello=JSON.parse(pending.subarray(4,4+length).toString());
      if(hello.direction==='handoff')hello.direction='unsupported';
      if(hello.options)delete hello.options.native;
      const bytes=Buffer.from(JSON.stringify(hello)),head=Buffer.alloc(4);head.writeUInt32BE(bytes.length);
      this.push(head);this.push(bytes);this.push(pending.subarray(4+length));done=true;pending=Buffer.alloc(0);next();
    }}));
  }
  await serveSSHStdio(input as typeof process.stdin,process.stdout);
}else{
  const spec=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const store=new Store(spec.store);
  const result=spec.action==='save'?save(store,{harness:spec.harness,session:spec.session,workspace:spec.workspace,
    workspaceMode:'full',statCache:false,ref:spec.ref}):
    spec.action==='native-transfer'?await nativeSSHTransfer(store,spec.selector,spec.endpoint,spec.into,spec.target,spec.loadOptions):
    spec.action==='race'?await handoffSSH(store,spec.endpoint,existing=>{
      if(existing)renameSync(spec.options.into,spec.options.into+'-original');
      mkdirSync(spec.options.into);
      return spec.selector;
    },spec.options):
    spec.action==='push'?await syncSSH(store,spec.endpoint,spec.selector,spec.options):await pullSSH(store,spec.endpoint,spec.selector,spec.options);
  writeFileSync(spec.output,JSON.stringify(result,null,2)+'\n');
}
