// One Chrome Native Messaging request per process. Chrome checks the
// extension origin against the user-installed manifest before launching us.
import {endianness} from 'node:os';
import {previewLimit} from './history/browser.ts';
import {browserFailure} from './history/browser-failure.ts';
import {importBrowserChats} from './history/transfer.ts';

async function request(){
  const header=Buffer.alloc(4);
  let size=0,body:Buffer|undefined;
  for await(const chunk of process.stdin){
    let start=0;
    if(!body){
      start=chunk.copy(header,size,0,4-size);
      size+=start;
      if(size<4)continue;
      const bytes=endianness()==='LE'?header.readUInt32LE():header.readUInt32BE();
      if(!bytes || bytes>previewLimit)throw new Error();
      body=Buffer.allocUnsafe(bytes);
      size=0;
    }
    if(chunk.length-start>body.length-size)throw new Error();
    size+=chunk.copy(body,size,start);
    if(size===body.length)return body;
  }
  throw new Error();
}

async function receive(){
  const [allowed,home,origin]=process.argv.slice(2);
  if(!/^[a-p]{32}$/.test(allowed) || !home || origin!=='chrome-extension://'+allowed+'/')throw new Error();
  const input=await request();
  if(input.length<128 && JSON.parse(input.toString('utf8'))?.format==='capsule.browser.ping.v1')
    return {ready:true};
  // Keep a longer or changed preview alongside an earlier snapshot.
  const {imported,messages,duplicates,conflicts,keptBoth}=await importBrowserChats(input,true,home);
  return {imported,messages,duplicates,conflicts,keptBoth};
}

const response=Buffer.from(JSON.stringify(await receive().catch(browserFailure)));
const header=Buffer.alloc(4);
if(endianness()==='LE')header.writeUInt32LE(response.length);
else header.writeUInt32BE(response.length);
process.stdout.write(Buffer.concat([header,response]),()=>process.exit(0));
