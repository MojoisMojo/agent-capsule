import {lstatSync,readFileSync} from 'node:fs';
import {request} from 'node:http';
import {join} from 'node:path';
import {harnessHome} from '../catalog.ts';

// The runtime file describes a listener, never a source of credentials.
// Use only literal loopback addresses. No proxy, redirect or tunnel discovery.
function localOrigin(){
  let origin=process.env.CAPSULE_T3_URL,port:number|undefined;
  if(!origin){
    const path=join(harnessHome('t3code'),'userdata','server-runtime.json');
    const stat=lstatSync(path,{throwIfNoEntry:false});
    if(!stat?.isFile()||stat.size>65536)return;
    const runtime=JSON.parse(readFileSync(path,'utf8'));
    if(runtime?.version!==1||!Number.isInteger(runtime.pid)||runtime.pid<1||!Number.isInteger(runtime.port))return;
    process.kill(runtime.pid,0);
    origin=runtime.origin;
    port=runtime.port;
  }
  if(typeof origin!=='string'||!/^http:\/\/(127\.0\.0\.1|\[::1\]|localhost):[1-9]\d{0,4}\/?$/.test(origin))return;
  const url=new URL(origin);
  if(port!==undefined&&port!==Number(url.port||80))return;
  if(url.hostname==='localhost')url.hostname='127.0.0.1';
  return url;
}

async function ticket(origin:URL){
  const supplied=process.env.CAPSULE_T3_WS_TICKET;
  if(supplied)return supplied;
  const body=await new Promise<string>((resolve,reject)=>{
    // A direct connection keeps bearer credentials out of HTTP proxies and redirects.
    const req=request(new URL('/api/auth/websocket-ticket/rpc',origin),{
      method:'POST',agent:false,signal:AbortSignal.timeout(3000),
      headers:{Authorization:'Bearer '+process.env.CAPSULE_T3_TOKEN},
    },response=>{
      const fail=()=>{response.destroy();reject(new Error('T3 authentication failed'));};
      if(response.statusCode!==200)return fail();
      let data='';
      response.setEncoding('utf8');
      response.on('error',reject);
      response.on('data',chunk=>{
        data+=chunk;
        if(data.length>65536)fail();
      });
      response.on('end',()=>resolve(data));
    });
    req.on('error',reject);
    req.end();
  });
  const result=JSON.parse(body);
  if(typeof result?.ticket!=='string'||!result.ticket)throw new Error('Missing T3 ticket');
  return result.ticket;
}

// Effect RpcSerialization.layerJson. One bounded, non-streaming request at a
// time, with no reconnect or automatic replay on uncertain delivery.
type Method='agentSessions.scan'|'agentSessions.import';
export type RpcCall=(method:Method,payload:Record<string,string>)=>Promise<unknown>;

export async function withT3Rpc<T>(action:(call:RpcCall)=>Promise<T>):Promise<T>{
  const origin=localOrigin();
  if(!origin)throw new Error('T3 local server unavailable');
  const url=new URL('/ws',origin);
  url.protocol='ws:';
  url.searchParams.set('orchestrationProtocol','2');
  url.searchParams.set('wsTicket',await ticket(origin));
  const socket=new WebSocket(url);
  let sequence=0;
  try{
    const exchange=(tag?:Method,payload?:Record<string,string>)=>new Promise<unknown>((resolve,reject)=>{
      const id=tag?String(++sequence):'';
      const fail=()=>finish(false);
      const timer=setTimeout(fail,tag?12000:3000);
      function finish(ok:boolean,result?:unknown){
        clearTimeout(timer);
        socket.onopen=null;socket.onmessage=null;socket.onclose=null;
        socket.onerror=()=>{};
        if(ok)resolve(result);
        else reject(new Error('T3 RPC unavailable'));
      }
      socket.onclose=socket.onerror=fail;
      if(!tag){socket.onopen=()=>finish(true);return;}
      socket.onmessage=event=>{
        try{
          if(typeof event.data!=='string'||event.data.length>8*1024*1024)return fail();
          const frame=JSON.parse(event.data);
          if(frame?._tag==='Pong')return;
          if(frame?._tag!=='Exit'||frame.requestId!==id||frame.exit?._tag!=='Success')return fail();
          finish(true,frame.exit.value);
        }catch{fail();}
      };
      try{
        if(socket.readyState!==WebSocket.OPEN)return fail();
        socket.send(JSON.stringify({_tag:'Request',id,tag,payload,headers:[]}));
      }catch{fail();}
    });
    await exchange();
    return await action((tag,payload)=>exchange(tag,payload));
  }finally{socket.close();}
}
