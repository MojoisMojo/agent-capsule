import {expect,mock,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir,type NetworkInterfaceInfo} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {version as cliVersion} from '../package.json';
import {capsuleHome} from '../src/capsule-paths.ts';
import {hasUpdateNetwork,refreshUpdateCache,spawnUpdateCheck,startUpdateNotifier,updateChannel,updateHint,
  updateInstallSource,updateInterval,updateNetworkAllowed,type UpdateChannel} from '../src/update-notifier.ts';

const tty={stdin:true,stdout:true,stderr:true};
const online=()=>true;
async function fixture(run:(f:ReturnType<typeof state>)=>void|Promise<void>){
  const f=state();
  try{await run(f);}finally{rmSync(f.home,{recursive:true,force:true});}
}
function state(){
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-update-'));
  let time=Date.now();
  const now=()=>time;
  const file=(channel:UpdateChannel='latest')=>join(home,'update-check',channel+'.json');
  const cache=(version?:string,channel:UpdateChannel='latest',checkedAt=time)=>{
    mkdirSync(dirname(file(channel)),{recursive:true});
    writeFileSync(file(channel),JSON.stringify({channel,checkedAt,version}));
  };
  const request=mock(async()=>Response.json({name:'agent-capsule',version:'2.0.0'}));
  const options={home,channel:'latest' as const,env:{},online,now,request};
  const launch=mock(()=>{}),write=mock(()=>{}),exits:((code:number)=>void)[]=[];
  const start=(overrides:Partial<Parameters<typeof startUpdateNotifier>[0]>={})=>startUpdateNotifier({
    version:'1.0.0',args:[],env:{},tty,online,home:()=>home,now,launch,write,source:()=>'cli',
    onExit:callback=>{exits.push(callback);},...overrides,
  });
  return {home,file,cache,request,options,start,launch,write,exits,now,advance:(ms:number)=>{time+=ms;}};
}

test('semver selects channels and compares numeric prereleases without crossing stable into next',async()=>{
  expect(updateChannel('1.2.3')).toBe('latest');
  expect(updateChannel('1.2.3+build.5')).toBe('latest');
  expect(updateChannel('1.2.3-dev.2')).toBe('next');
  expect(updateChannel('invalid')).toBeUndefined();
  await fixture(f=>{
    f.cache('1.2.3-dev.10','next');
    f.start({version:'1.2.3-dev.2'});
    expect(f.launch).not.toHaveBeenCalled();
    f.exits[0](0);
    expect(f.write.mock.calls.flat().join('')).toContain('1.2.3-dev.10 (next)');
    f.start({version:'1.2.2'});
    expect(f.launch).toHaveBeenCalledWith(f.home,'latest');
  });
});

test('silent modes skip cache reads, process launches and notifications, even with a cached update',async()=>{
  await fixture(f=>{
    f.cache('2.0.0');
    for(const overrides of [
      {args:['--json']},{args:['--json=true']},{args:['--allow-active-caller-turn']},{args:['transport-stdio']},
      {tty:{...tty,stdin:false}},{tty:{...tty,stdout:false}},{tty:{...tty,stderr:false}},
      {env:{CI:'1'}},{env:{CI:'false'}},{env:{CAPSULE_NO_UPDATE_CHECK:'1'}},
      {env:{CAPSULE_OFFLINE:'1'}},{env:{npm_config_offline:'true'}},{env:{NPM_CONFIG_OFFLINE:'true'}},
      {online:()=>false},{online:()=>{throw Error('unavailable');}},
    ]){
      const home=mock(()=>f.home);
      f.start({...overrides,home});
      expect(home).not.toHaveBeenCalled();
    }
    expect(f.launch).not.toHaveBeenCalled();
    expect(f.exits).toHaveLength(0);
    expect(f.write).not.toHaveBeenCalled();
  });
});

test('offline detection uses only local interfaces and honors explicit environment settings',()=>{
  const row=(internal:boolean)=>({internal} as NetworkInterfaceInfo);
  expect(hasUpdateNetwork(()=>({}))).toBe(false);
  expect(hasUpdateNetwork(()=>({loop:[row(true)]}))).toBe(false);
  expect(hasUpdateNetwork(()=>({lan:[row(false)]}))).toBe(true);
  expect(hasUpdateNetwork(()=>{throw Error('unavailable');})).toBe(false);
  const probe=mock(online);
  expect(updateNetworkAllowed({CAPSULE_OFFLINE:'true'},probe)).toBe(false);
  expect(probe).not.toHaveBeenCalled();
  expect(updateNetworkAllowed({CAPSULE_NO_UPDATE_CHECK:'0',npm_config_offline:'false'},probe)).toBe(true);
});

test('the worker also refuses offline, CI and disabled requests without creating a cache',async()=>{
  await fixture(async f=>{
    for(const env of [{CI:'1'},{CAPSULE_NO_UPDATE_CHECK:'1'},{CAPSULE_OFFLINE:'true'},{npm_config_offline:'1'}])
      await refreshUpdateCache({...f.options,env});
    await refreshUpdateCache({...f.options,online:()=>false});
    expect(f.request).not.toHaveBeenCalled();
    expect(readdirSync(f.home)).toEqual([]);
  });
});

test('registry refresh is cached for 24 hours, independently per channel',async()=>{
  await fixture(async f=>{
    const calls:{url:string;init:RequestInit}[]=[];
    const request=async(url:string,init:RequestInit)=>{
      calls.push({url,init});
      return Response.json({name:'agent-capsule',version:url.endsWith('next')?'3.0.0-dev.1':'2.0.0'});
    };
    await refreshUpdateCache({...f.options,request});
    expect(calls[0].url).toBe('https://registry.npmjs.org/agent-capsule/latest');
    expect(calls[0].init.redirect).toBe('error');
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(readFileSync(f.file(),'utf8'))).toEqual({channel:'latest',checkedAt:f.now(),version:'2.0.0'});
    f.advance(updateInterval-1);
    await refreshUpdateCache({...f.options,request});
    expect(calls).toHaveLength(1);
    await refreshUpdateCache({...f.options,channel:'next',request});
    expect(calls[1].url.endsWith('/next')).toBe(true);
    f.advance(1);
    await refreshUpdateCache({...f.options,request});
    expect(calls).toHaveLength(3);
  });
});

test('only fresh, newer cached versions print, on successful exit and to stderr only',async()=>{
  await fixture(f=>{
    for(const version of ['1.0.0','0.9.0','1.0.0+build.9',undefined]){
      f.cache(version);f.start();
    }
    expect(f.exits).toHaveLength(0);
    f.cache('2.0.0');f.start();
    expect(f.write).not.toHaveBeenCalled();
    f.exits[0](1);
    expect(f.write).not.toHaveBeenCalled();
    f.exits[0](0);
    expect(f.write.mock.calls.flat().join('')).toContain('cap update --latest --yes');
    f.advance(updateInterval);f.start();
    expect(f.launch).toHaveBeenCalledWith(f.home,'latest');
    expect(f.exits).toHaveLength(1);
  });
});

test('corrupt, future, oversized and wrong-channel caches are silently refreshed',async()=>{
  await fixture(f=>{
    f.cache();
    for(const value of ['{', 'null', 'x'.repeat(65537),
      JSON.stringify({channel:'next',checkedAt:f.now(),version:'2.0.0'}),
      JSON.stringify({channel:'latest',checkedAt:f.now()+1,version:'2.0.0'}),
      JSON.stringify({channel:'latest',checkedAt:f.now(),version:'2.0.0-dev.1'}),
      JSON.stringify({channel:'latest',checkedAt:f.now(),version:'2.0.0; echo bad'}),
    ]){writeFileSync(f.file(),value);f.start();}
    expect(f.launch).toHaveBeenCalledTimes(7);
    expect(f.exits).toHaveLength(0);
    f.start({launch:()=>{throw Error('spawn denied');}});
    f.start({home:()=>{throw Error('home unavailable');}});
  });
});

test('registry errors, invalid metadata, oversized bodies and timeouts are silent and rate limited',async()=>{
  const responses=[
    ()=>Response.json({}, {status:503}),()=>new Response('{'),()=>new Response('x'.repeat(65537)),
    ()=>Response.json({name:'unrelated',version:'2.0.0'}),
    ()=>Response.json({name:'agent-capsule',version:'2.0.0-dev.1'}),
    ()=>Response.json({name:'agent-capsule',version:'2.0.0\nunsafe'}),
    ()=>{throw Error('offline');},
  ];
  for(const response of responses)await fixture(async f=>{
    const request=mock(async()=>response());
    await refreshUpdateCache({...f.options,request});
    await refreshUpdateCache({...f.options,request});
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(readFileSync(f.file(),'utf8')).version).toBeUndefined();
    expect(readdirSync(dirname(f.file()))).toEqual(['latest.json']);
  });
  await fixture(async f=>{
    let aborted=false;
    const request=(_url:string,init:RequestInit)=>new Promise<Response>((_,reject)=>{
      init.signal!.addEventListener('abort',()=>{aborted=true;reject(Error('timeout'));});
    });
    await refreshUpdateCache({...f.options,request,timeoutMs:5});
    expect(aborted).toBe(true);
    expect(existsSync(f.file()+'.lock')).toBe(false);
  });
});

test('concurrent workers share a lease and a killed worker lease can expire',async()=>{
  await fixture(async f=>{
    let finish!:(response:Response)=>void;
    const request=mock(()=>new Promise<Response>(resolve=>{finish=resolve;}));
    const first=refreshUpdateCache({...f.options,request});
    await refreshUpdateCache({...f.options,request});
    expect(request).toHaveBeenCalledTimes(1);
    finish(Response.json({name:'agent-capsule',version:'2.0.0'}));await first;
    f.advance(updateInterval);
    mkdirSync(f.file()+'.lock');
    utimesSync(f.file()+'.lock',new Date(f.now()-updateInterval-1),new Date(f.now()-updateInterval-1));
    await refreshUpdateCache(f.options);
    expect(existsSync(f.file()+'.lock')).toBe(false);
    await refreshUpdateCache(f.options);
    expect(f.request).toHaveBeenCalledTimes(1);
  });
});

test('unwritable cache cannot trigger requests or break the CLI',async()=>{
  await fixture(async f=>{
    writeFileSync(join(f.home,'update-check'),'blocked');
    await refreshUpdateCache(f.options);
    expect(f.request).not.toHaveBeenCalled();
    expect(()=>f.start()).not.toThrow();
  });
});

test('installation provenance follows package ancestors including pnpm, custom DSH and Pi homes',()=>{
  const root=resolve('synthetic-install');
  const classify=(parts:string[],files:Record<string,unknown>={},git=false)=>updateInstallSource(join(root,...parts),
    file=>files[file],file=>git&&file===join(root,...parts,'.git'),{});
  expect(classify(['prefix','lib','node_modules','agent-capsule'])).toBe('cli');
  expect(classify(['checkout'],{},true)).toBe('checkout');
  expect(classify(['custom','profiles','web','node_modules','.pnpm','agent-capsule@1.0.0','node_modules','agent-capsule'],{
    [join(root,'custom','profiles','web','package.json')]:{dsh:{profile:{bundles:['agent-capsule']}},dependencies:{'agent-capsule':'1.0.0'}},
  })).toBe('dsh');
  expect(classify(['profiles','tui','node_modules','agent-capsule'],{
    [join(root,'profiles','tui','package.json')]:{dsh:{profile:{bundles:['agent-capsule']}}},
  })).toBe('dsh-tui');
  for(const [scope,expected] of [['custom-pi','pi'],['.pi','pi-project']] as const){
    expect(classify([scope,'npm','node_modules','agent-capsule'],{
      [join(root,scope,'settings.json')]:{packages:[{source:'npm:agent-capsule@1.0.0',extensions:['lib/pi.js']}]},
      [join(root,scope,'npm','package.json')]:{dependencies:{'agent-capsule':'1.0.0'}},
    })).toBe(expected);
  }
  expect(classify(['project','node_modules','agent-capsule'],{
    [join(root,'project','package.json')]:{name:'app',dependencies:{tool:'1.0.0'}},
  })).toBe('project');
  expect(classify(['project','node_modules','agent-capsule'],{
    [join(root,'project','package.json')]:{devDependencies:{'agent-capsule':'1.0.0'}},
  })).toBe('project');
});

test('upgrade hints pin fresh releases and preserve host approval and replacement steps',()=>{
  expect(updateHint('cli','2.0.0-dev.1')).toContain('cap update --next --yes');
  const dsh=updateHint('dsh','2.0.0');
  expect(dsh).toContain('Plugins → Add Plugin: agent-capsule@2.0.0');
  expect(dsh).toContain('replacement');expect(dsh).toContain('install-script approval');
  expect(dsh).toContain('24 hours');
  expect(updateHint('dsh-tui','2.0.0')).toContain('dsh plugin --profile tui add agent-capsule@2.0.0');
  expect(updateHint('pi','2.0.0')).toContain('pi install npm:agent-capsule@2.0.0');
  expect(updateHint('pi-project','2.0.0')).toContain('pi install -l npm:agent-capsule@2.0.0');
  expect(updateHint('cli','2.0.0; echo bad')).toBe('');
});

test('background launch uses the current runtime with detached ignored stdio and unrefs immediately',()=>{
  const on=mock((_event:string,_callback:()=>void)=>{}),unref=mock(()=>{});
  const launch=mock(()=>({on,unref}));
  spawnUpdateCheck(resolve('synthetic-home'),'next',launch as any);
  const [runtime,args,options]=launch.mock.calls[0] as unknown as [string,string[],any];
  expect(runtime).toBe(process.execPath);
  expect(args).toEqual([resolve(import.meta.dir,'../src/update-check.ts'),'next']);
  expect(options).toMatchObject({detached:true,stdio:'ignore',windowsHide:true});
  expect(options.env.CAPSULE_HOME).toBe(resolve('synthetic-home'));
  expect(on.mock.calls[0][0]).toBe('error');
  expect(unref).toHaveBeenCalledTimes(1);
});

test('CAPSULE_HOME is respected and a fresh cache works in both source and built CLI without networking',async()=>{
  await fixture(f=>{
    // Each subprocess has only synthetic state; the preloader makes accidental
    // traffic fail and exposes an interactive TTY without touching a real one.
    const channel=updateChannel(cliVersion)!;
    f.cache('999.0.0',channel);
    const preloader=join(f.home,'preload.mjs');
    writeFileSync(preloader,`
import os from 'node:os';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const networkInterfaces=()=>({lan:[{internal:false}]});
const spawn=()=>{throw Error('worker forbidden in cached tests');};
if(process.versions.bun){
  const {mock}=await import('bun:test');
  mock.module('node:os',()=>({...os,networkInterfaces}));
  mock.module('node:child_process',()=>({...cp,spawn}));
}else{
  os.networkInterfaces=networkInterfaces;cp.spawn=spawn;syncBuiltinESMExports();
}
for(const stream of [process.stdin,process.stdout,process.stderr])Object.defineProperty(stream,'isTTY',{value:true});
globalThis.fetch=()=>{throw Error('network forbidden in tests');};
`);
    const runs=[{runtime:process.execPath,flag:'--preload',entry:'src/cli.ts'},
      {runtime:process.execPath,flag:'--preload',entry:'lib/cli.js'}];
    const node=Bun.which('node');
    if(node&&Number(spawnSync(node,['--version'],{encoding:'utf8'}).stdout?.match(/^v(\d+)/)?.[1])>=22)
      runs.push({runtime:node,flag:'--import',entry:'lib/cli.js'});
    for(const {runtime,flag,entry} of runs){
      const result=spawnSync(runtime,[flag,preloader,resolve(import.meta.dir,'..',entry),'--version'],{
        cwd:f.home,env:{PATH:process.env.PATH,HOME:f.home,CAPSULE_HOME:f.home},encoding:'utf8',timeout:5000,
      });
      expect(result.status,result.stderr).toBe(0);
      expect(result.stderr).toContain('999.0.0 ('+channel+')');
      expect(result.stdout.trim()).toBe(cliVersion);
    }
    const previous=process.env.CAPSULE_HOME;
    try{process.env.CAPSULE_HOME=f.home;expect(capsuleHome()).toBe(f.home);}
    finally{if(previous===undefined)delete process.env.CAPSULE_HOME;else process.env.CAPSULE_HOME=previous;}
  });
});

test('short commands exit before a blocked registry resolves; detached workers still persist results',async()=>{
  await fixture(async f=>{
    const parent=join(f.home,'parent.mjs'),worker=join(f.home,'worker.mjs');
    const module=new URL('../src/update-notifier.ts',import.meta.url).href;
    writeFileSync(parent,`
import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {startUpdateNotifier,spawnUpdateCheck} from ${JSON.stringify(module)};
const home=process.env.CAPSULE_HOME;
startUpdateNotifier({version:'1.0.0',args:[],env:{},online:()=>true,home:()=>home,
  tty:{stdin:true,stdout:true,stderr:true},
  launch:(home,channel)=>spawnUpdateCheck(home,channel,(runtime,args,options)=>{
    const child=spawn(runtime,[${JSON.stringify(worker)},channel],options);
    writeFileSync(join(home,'worker.pid'),String(child.pid));
    return child;
  }),
});
process.stdout.write('command finished\\n');
`);
    writeFileSync(worker,`
import {existsSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {refreshUpdateCache} from ${JSON.stringify(module)};
const home=process.env.CAPSULE_HOME;
await refreshUpdateCache({home,channel:process.argv[2],env:{},online:()=>true,
  request:async(url,init)=>{
    writeFileSync(join(home,'started'),url);
    await new Promise((resolve,reject)=>{
      const timer=setInterval(()=>{if(existsSync(join(home,'release'))){clearInterval(timer);resolve();}},5);
      init.signal.addEventListener('abort',()=>{clearInterval(timer);reject(Error('timeout'));});
    });
    return Response.json({name:'agent-capsule',version:'999.0.0'});
  },
});
process.exit(0);
`);
    const waitFor=async(condition:()=>boolean)=>{
      const deadline=Date.now()+4000;
      while(!condition()){
        if(Date.now()>deadline)throw Error('Synthetic worker did not finish');
        await new Promise(resolve=>setTimeout(resolve,10));
      }
    };
    try{
      const child=spawnSync(process.execPath,[parent],{
        cwd:f.home,env:{PATH:process.env.PATH,HOME:f.home,CAPSULE_HOME:f.home},encoding:'utf8',timeout:3000,
      });
      expect(child.status,child.stderr).toBe(0);
      expect(child.stdout).toBe('command finished\n');
      expect(child.stderr).toBe('');
      await waitFor(()=>existsSync(join(f.home,'started')));
      expect(readFileSync(join(f.home,'started'),'utf8')).toBe('https://registry.npmjs.org/agent-capsule/latest');
      expect(JSON.parse(readFileSync(f.file(),'utf8')).version).toBeUndefined();
      writeFileSync(join(f.home,'release'),'');
      await waitFor(()=>{
        try{return JSON.parse(readFileSync(f.file(),'utf8')).version==='999.0.0'&&!existsSync(f.file()+'.lock');}catch{return false;}
      });
    }finally{
      try{process.kill(Number(readFileSync(join(f.home,'worker.pid'),'utf8')));}catch{}
    }
  });
},10000);
