import {expect,test} from 'bun:test';
import {scrubText} from '../src/paths.ts';
import {sanitizeText} from '../src/stream-sanitizer.ts';

const begin=['-----BEGIN','PRIVATE KEY-----'].join(' ');
const end=['-----END','PRIVATE KEY-----'].join(' ');
function streamed(text:string,json=false,size=7){
  function* chunks(){for(let at=0;at<text.length;at+=size)yield text.slice(at,at+size);}
  const report={count:0};return {text:[...sanitizeText(chunks(),report,json)].join(''),count:report.count};
}

test('quoted PEM delimiter constants in historical code output are preserved',()=>{
  const code='const sentinel = "'+begin+'";\nconst finish = "'+end+'";\n';
  for(const value of [code,JSON.stringify({value:{output:code}})]){
    expect(scrubText(value)).toEqual({text:value,count:0});
    for(const size of [1,7,513])expect(streamed(value,false,size)).toEqual({text:value,count:0});
    const row=JSON.stringify({output:value});
    for(const size of [1,13])expect(streamed(row,true,size)).toEqual({text:row,count:0});
  }
});

test('a delimiter constant split at the sanitizer batch boundary stays literal',()=>{
  for(const padding of [32740,32741,32742,32743,32744,32745]){
    const code='x'.repeat(padding)+'\nconst marker = "'+begin+'";\n';
    expect(streamed(code)).toEqual({text:code,count:0});
    const json=JSON.stringify({output:code});
    expect(streamed(json,true)).toEqual({text:json,count:0});
  }
});

test('complete keys are still redacted and truncated key material still prevents capture',()=>{
  const key=begin+'\n'+'C'.repeat(96)+'\n'+end;
  for(const text of [key,'const credential = "'+begin+'";\n'+'C'.repeat(96)+'\n'+end]){
    expect(scrubText(text).text).not.toContain('C'.repeat(96));
    expect(streamed(JSON.stringify({text}),true).text).not.toContain('C'.repeat(96));
  }
  for(const text of [begin,begin+'\n'+'C'.repeat(96),'const credential = "'+begin+'";\n'+'C'.repeat(96)]){
    expect(()=>scrubText(text)).toThrow('Unterminated private key');
    expect(()=>streamed(JSON.stringify({text}),true)).toThrow('Unterminated private key');
  }
  expect(()=>streamed(JSON.stringify({first:begin,second:end}),true)).toThrow('Unterminated private key');
});

test('quoted markers cannot exempt private bodies after long blank lines or short base64 lines',()=>{
  for(const body of ['\n'.repeat(600)+'C'.repeat(96),'\nQUJD\nREVG\nR0hJ']){
    const text='const credential = "'+begin+'";'+body;
    expect(()=>scrubText(text)).toThrow('Unterminated private key');
    expect(()=>streamed(JSON.stringify({text}),true)).toThrow('Unterminated private key');
  }
});
