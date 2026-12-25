import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {previewLimit} from './browser.ts';
import {importBrowserChats} from './transfer.ts';

type Receipt=Awaited<ReturnType<typeof importBrowserChats>>;

// Only started by an explicit terminal command. A stale or mistyped code
// must fail before the extension transmits any private text.
export function receiveBrowser(ready:(code:string)=>void,keepBoth=false,home?:string,timeout=300000){
  return new Promise<Receipt>((resolve,reject)=>{
    const secret=randomBytes(24).toString('base64url');
    const proof=createHash('sha256').update(secret).digest('hex');
    let host='',claimed=false;
    const server=createServer({requestTimeout:30000,headersTimeout:10000},async(req,res)=>{
      const origin=req.headers.origin;
      const reply=(status:number,data?:unknown)=>{
        res.writeHead(status,{'content-type':'application/json','cache-control':'no-store',connection:'close'});
        res.end(data===undefined?'':JSON.stringify(data));
      };
      if(claimed || req.headers.host!==host || !origin || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)){
        reply(403);return;
      }
      res.setHeader('access-control-allow-origin',origin);
      if(req.method==='GET' && req.url==='/pair'){reply(200,{proof});return;}
      if(req.url!=='/import'){reply(404);return;}
      if(req.method==='OPTIONS'){
        res.setHeader('access-control-allow-methods','POST');
        res.setHeader('access-control-allow-headers','content-type, x-capsule-web');
        reply(204);return;
      }
      if(req.method!=='POST' || req.headers['x-capsule-web']!==secret){reply(403);return;}
      const size=Number(req.headers['content-length']);
      if(!Number.isSafeInteger(size) || size<1 || size>previewLimit){reply(413);return;}
      claimed=true;
      const chunks:Buffer[]=[];
      let bytes=0;
      try{
        for await(const chunk of req){
          bytes+=chunk.length;
          if(bytes>size)throw new Error();
          chunks.push(chunk);
        }
        if(bytes!==size)throw new Error();
        clearTimeout(timer);
        const result=await importBrowserChats(Buffer.concat(chunks,bytes),keepBoth,home);
        const {imported,messages,duplicates,conflicts,keptBoth}=result;
        // The caller exits immediately on return. Flush the counts first.
        res.once('close',()=>finish(result));
        reply(200,{imported,messages,duplicates,conflicts,keptBoth});
        if(res.destroyed)finish(result);
      }catch{
        res.once('close',()=>finish());
        reply(400);
        if(res.destroyed)finish();
      }
    });
    const timer=setTimeout(()=>finish(undefined,'Browser import expired. Run cap recall --web again.'),timeout);
    function finish(result?:Receipt,error='Browser import failed. Check your preview and local history directory.'){
      clearTimeout(timer);
      claimed=true;
      server.close();
      server.closeAllConnections();
      if(result)resolve(result);
      else reject(new Error(error));
    }
    server.once('error',()=>finish(undefined,'Could not open a local browser receiver.'));
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      if(!address || typeof address==='string'){finish();return;}
      host='127.0.0.1:'+address.port;
      ready(address.port+'.'+secret);
    });
  });
}
