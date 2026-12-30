import {expect, test} from 'bun:test';
import {closeSync, mkdtempSync, openSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBundle, unbundle} from '../src/bundle.ts';
import {validateDistributionGraph} from '../src/distribution.ts';
import {validateNativeStream, validateViewStream} from '../src/harnesses/formats.ts';
import {writeAll} from '../src/session-io.ts';
import {Store} from '../src/store.ts';

function* pieces(text: string|Buffer, width: number) {
  const bytes = typeof text === 'string' ? Buffer.from(text) : text;
  for (let start=0; start<bytes.length; start+=width) yield bytes.subarray(start,start+width);
}

test('projection syntax and streamed native headers survive UTF-8, punctuation and field escapes at any boundary', () => {
  const views = [
    '{}', '\r\n { "a": [], "b": {}, "c":[true, false, null] } \t',
    '{"emoji":"漢字🙂","surrogate":"\\ud83d\\ude00","control":"\\b\\f\\n\\r\\t","quotes":"\\\"\\\\\\/"}',
    '{"array":[-0,0.1,-123.4500e-2,1E+3,0e-02]}',
    JSON.stringify({items:Array.from({length:47},(_,i)=>({i,info:[null,i%2===0,'π']}))}),
  ];
  for (const view of views) for (const width of [1,2,5,64]) {
    expect(() => validateViewStream(pieces(view,width))).not.toThrow();
  }
  const session = ' \r\n{"typ\\u0065":"session","version":3.0,"i\\u0064":"🌱"}\r\n\n{"type":"custom-long-name","data":[{},-2.1e+3]}\n\t';
  for (const width of [1,3,7,64]) expect(() => validateNativeStream(pieces(session,width),'pi')).not.toThrow();
  expect(() => validateNativeStream(pieces(session,3),'dsh')).toThrow('header');
  const invalid = ['[]','{}[]','{"a":}','{"a":1,}','{"a":[0,]}','{"a":01}','{"a":1e-}','{"a":1.}','{"a":.1}',
    '{"a":"x\ty"}','{"a":"\\u12q3"}','{"a":"\\g"}','{"a":tru}','{"a":[{]}','{"a":[]'] ;
  for (const view of invalid) expect(() => validateViewStream(pieces(view,1))).toThrow();
  expect(() => validateViewStream(pieces(Buffer.from([123,34,97,34,58,34,0xfe,34,125]),1))).toThrow();
  const head = '{"type":"session","version":4,"id":"d"}';
  expect(() => validateNativeStream(pieces(head,1),'dsh')).toThrow();
  expect(() => validateNativeStream(pieces(head+'\n{"type":false}\n',8),'dsh')).toThrow('record');
  expect(() => validateNativeStream(pieces(head+'\n{"type":"a",\n"value":0}\n',8),'dsh')).toThrow();
  expect(() => validateNativeStream(pieces(head+'\n{}\n',8),'dsh')).toThrow('record');
  expect(() => validateNativeStream(pieces(head.replace('"id"', '"idPrefix"')+'\n',4),'dsh')).toThrow('header');
  expect(() => validateViewStream(pieces('{"n":'+'['.repeat(520)+'0'+']'.repeat(520)+'}',64))).toThrow('nesting');
});

test('full distribution admits distinct legacy v1 native and provider records larger than 64 MiB without Store.get on either',async () => {
  const directory = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'legacy-registry-'));
  try {
    const source = new Store(join(directory,'source'));
    const block = Buffer.alloc(1024*1024,'x');
    function legacy(name:string, prefix:string, suffix:string) {
      const path = join(directory,name);
      const fd = openSync(path,'wx',0o600);
      try {
        writeAll(fd,prefix);
        for (let n=0; n<65; n++) writeAll(fd,block);
        writeAll(fd,suffix);
      } finally {closeSync(fd);}
      const id = source.putFile(path);
      rmSync(path);
      return id;
    }
    const first = JSON.stringify({type:'session',version:3,id:'legacy',cwd:'/legacy'})+'\n';
    const native = legacy('old.jsonl',first+'{"type":"custom","id":"large","parentId":null,"data":{"text":"','"}}\n');
    const message = legacy('view.json','{"role":"user","content":"','"}');
    const empty = source.putJson({});
    const image = source.putJson({kind:'image',version:1,harness:'pi',harnessVersion:'1.5.2',cwd:'/legacy',
      workspace:source.putJson({kind:'tree',entries:[]}),native:[native],view:{header:empty,model:empty,messages:[message]},
      redactions:{count:0,excluded:[]},notes:[]});
    const get = source.get.bind(source);
    source.get = id => {
      if (id === native || id === message) throw new Error('Whole legacy object read during distribution');
      return get(id);
    };
    const archive = join(directory,'legacy.agb');
    const packed = await createBundle(source,image,archive);
    expect(packed.transferredBytes).toBeGreaterThan(130*1024**2);
    const target = new Store(join(directory,'target'));
    expect((await unbundle(target,archive,{ref:'legacy'})).image).toBe(image);
    const graph = validateDistributionGraph(target,target.resolve('legacy'));
    expect(graph.has(native)).toBe(true);
    expect(graph.has(message)).toBe(true);
    expect(target.fsck().valid).toBe(true);
  } finally {rmSync(directory,{recursive:true,force:true});}
},120000);
