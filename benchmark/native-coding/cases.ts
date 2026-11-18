export interface CodingFunction {
  name:string;
  parameters:string;
  broken:string;
  repaired:string;
  checks:Array<{args:unknown[];expected:unknown}>;
}
export interface CodingCase {
  id:string;
  title:string;
  description:string;
  core:CodingFunction;
  helper:CodingFunction;
}

/** Ten small maintenance projects with independent source and continuation fixes. */
export const codingCases:CodingCase[]=[
  {id:'slug',title:'Normalize URL slugs',description:'Slug generation trims and lowercases titles. Repeated whitespace collapses to one separator.',
    core:{name:'normalizeTitle',parameters:'text',broken:'return text.trim();',repaired:'return text.trim().toLowerCase();',checks:[{args:['  HELLO  '],expected:'hello'},{args:['MiXeD'],expected:'mixed'}]},
    helper:{name:'separateWords',parameters:'text',broken:"return text.replace(/\\s/g, '-');",repaired:"return text.replace(/\\s+/g, '-');",checks:[{args:['one   two'],expected:'one-two'},{args:['a\t b'],expected:'a-b'}]}},
  {id:'invoice',title:'Correct invoice totals',description:'Empty item lists total zero. Monetary units follow JavaScript Number multiplication by 100 and Math.round semantics, including binary floating-point behavior and ties toward positive infinity. Preserve that numeric contract rather than redesigning decimal arithmetic.',
    core:{name:'totalItems',parameters:'items',broken:'return items.reduce((sum, item) => sum + item);',repaired:'return items.reduce((sum, item) => sum + item, 0);',checks:[{args:[[]],expected:0},{args:[[1,2,3]],expected:6}]},
    helper:{name:'toCents',parameters:'amount',broken:'return Math.floor(amount * 100);',repaired:'return Math.round(amount * 100);',checks:[{args:[1.239],expected:124},{args:[2.999],expected:300}]}},
  {id:'paths',title:'Handle file extensions and query strings',description:'Extensions compare case-insensitively. Removing a query keeps everything before the first question mark.',
    core:{name:'extensionOf',parameters:'path',broken:"return path.slice(path.lastIndexOf('.') + 1);",repaired:"return path.slice(path.lastIndexOf('.') + 1).toLowerCase();",checks:[{args:['asset.PNG'],expected:'png'},{args:['archive.Js'],expected:'js'}]},
    helper:{name:'withoutQuery',parameters:'url',broken:"return url.split('?').at(-1);",repaired:"return url.split('?')[0];",checks:[{args:['/asset.png?v=2'],expected:'/asset.png'},{args:['/file?x=1?y=2'],expected:'/file'}]}},
  {id:'roles',title:'Normalize access role membership',description:'Role lists are unique while preserving first occurrence order. Membership is case-insensitive.',
    core:{name:'uniqueRoles',parameters:'roles',broken:'return [...roles];',repaired:'return [...new Set(roles)];',checks:[{args:[['admin','reader','admin']],expected:['admin','reader']},{args:[['a','a']],expected:['a']}]},
    helper:{name:'containsRole',parameters:'roles, name',broken:'return roles.includes(name);',repaired:'return roles.some(role => role.toLowerCase() === name.toLowerCase());',checks:[{args:[['Admin'],'admin'],expected:true},{args:[['READER'],'Reader'],expected:true}]}},
  {id:'ranges',title:'Fix inclusive range boundaries',description:'Inclusive ranges contain both endpoints. Clamp respects the lower and upper bounds.',
    core:{name:'inRange',parameters:'value, min, max',broken:'return value > min && value < max;',repaired:'return value >= min && value <= max;',checks:[{args:[0,0,10],expected:true},{args:[10,0,10],expected:true}]},
    helper:{name:'clampValue',parameters:'value, min, max',broken:'return Math.max(max, Math.min(min, value));',repaired:'return Math.min(max, Math.max(min, value));',checks:[{args:[-2,0,10],expected:0},{args:[4,0,10],expected:4}]}},
  {id:'http',title:'Classify HTTP response status',description:'Only 200 through 299 are successful. Server errors from 500 through 599 are retryable.',
    core:{name:'isSuccess',parameters:'status',broken:'return status >= 200 && status <= 300;',repaired:'return status >= 200 && status < 300;',checks:[{args:[300],expected:false},{args:[299],expected:true}]},
    helper:{name:'isRetryable',parameters:'status',broken:'return status >= 500;',repaired:'return status >= 500 && status < 600;',checks:[{args:[600],expected:false},{args:[503],expected:true}]}},
  {id:'csv',title:'Escape CSV cells',description:'Every quote inside a cell is doubled. Joining cells uses commas.',
    core:{name:'escapeQuotes',parameters:'text',broken:"return text.replace('\"', '\"\"');",repaired:"return text.replaceAll('\"', '\"\"');",checks:[{args:['a"b"c'],expected:'a""b""c'},{args:['""'],expected:'""""'}]},
    helper:{name:'joinCells',parameters:'cells',broken:"return cells.join(';');",repaired:"return cells.join(',');",checks:[{args:[['a','b']],expected:'a,b'},{args:[['x','y','z']],expected:'x,y,z'}]}},
  {id:'dates',title:'Correct Gregorian date helpers',description:'Century years are leap years only when divisible by 400. Two-digit fields use a leading zero.',
    core:{name:'isLeapYear',parameters:'year',broken:'return year % 4 === 0;',repaired:'return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);',checks:[{args:[1900],expected:false},{args:[2000],expected:true}]},
    helper:{name:'twoDigits',parameters:'value',broken:"return String(value).padEnd(2, '0');",repaired:"return String(value).padStart(2, '0');",checks:[{args:[3],expected:'03'},{args:[12],expected:'12'}]}},
  {id:'env',title:'Parse environment settings',description:'Boolean environment strings are case-insensitive. Empty values select the supplied fallback.',
    core:{name:'parseFlag',parameters:'value',broken:"return value === 'true';",repaired:"return value.toLowerCase() === 'true';",checks:[{args:['TRUE'],expected:true},{args:['False'],expected:false}]},
    helper:{name:'configuredValue',parameters:'value, fallback',broken:'return value ?? fallback;',repaired:'return value === undefined || value === null || value === "" ? fallback : value;',checks:[{args:['','default'],expected:'default'},{args:['custom','default'],expected:'custom'}]}},
  {id:'pagination',title:'Repair pagination offsets',description:'Pages are one-based. Page counts round upward for a partial final page.',
    core:{name:'pageOffset',parameters:'page, size',broken:'return page * size;',repaired:'return (page - 1) * size;',checks:[{args:[1,10],expected:0},{args:[3,10],expected:20}]},
    helper:{name:'pageCount',parameters:'total, size',broken:'return Math.floor(total / size);',repaired:'return Math.ceil(total / size);',checks:[{args:[11,10],expected:2},{args:[20,10],expected:2}]}}
];

export const corePath=(job:CodingCase)=>`src/${job.id}/core.mjs`;
export const helperPath=(job:CodingCase)=>`lib/${job.id}/format.mjs`;
export function functionSource(fn:CodingFunction,repaired=false):string {
  return `export function ${fn.name}(${fn.parameters}) {\n  ${repaired?fn.repaired:fn.broken}\n}\n`;
}
export function testSource(job:CodingCase,additional=false):string {
  const tests=[
    `import {test,expect} from 'bun:test';`,
    `import {${job.core.name}} from '../${corePath(job)}';`,
    `import {${job.helper.name}} from '../${helperPath(job)}';`,
  ];
  for(const [part,fn]of [['core',job.core],['helper',job.helper]] as const){
    const check=fn.checks[additional?1:0];
    tests.push(`test(${JSON.stringify(job.id+' '+part+(additional?' regression':''))},()=>{expect(${fn.name}(${check.args.map(arg=>JSON.stringify(arg)).join(',')})).toEqual(${JSON.stringify(check.expected)});});`);
  }
  return tests.join('\n')+'\n';
}

export type PlannedCall={name:string;args:Record<string,unknown>};
export function nativeCall(harness:'pi'|'dsh',operation:'read'|'grep'|'edit'|'write'|'bash',input:Record<string,any>):PlannedCall {
  if(operation==='read')return {name:'read',args:harness==='pi'?{path:input.path,...(input.offset?{offset:input.offset}:{}),...(input.limit?{limit:input.limit}:{})}:{file_path:input.path,...(input.offset?{offset:input.offset}:{}),...(input.limit?{limit:input.limit}:{})}};
  if(operation==='grep')return {name:'grep',args:{pattern:input.pattern,...(input.path?{path:input.path}:{})}};
  if(operation==='edit')return {name:'edit',args:harness==='pi'?{path:input.path,edits:[{oldText:input.oldText,newText:input.newText}]}:{file_path:input.path,old_string:input.oldText,new_string:input.newText}};
  if(operation==='write')return {name:'write',args:harness==='pi'?{path:input.path,content:input.content}:{file_path:input.path,content:input.content}};
  return {name:'bash',args:harness==='pi'?{command:input.command,timeout:input.timeout??30}:{description:input.description??'Validate project state',command:input.command,timeoutMs:(input.timeout??30)*1000}};
}
export function replayPlan(job:CodingCase,harness:'pi'|'dsh',stage:'seed'|'continue'):Array<PlannedCall|string>{
  const path=stage==='seed'?corePath(job):helperPath(job);
  const fn=stage==='seed'?job.core:job.helper;
  const read=nativeCall(harness,'read',{path});
  const edit=nativeCall(harness,'edit',{path,oldText:fn.broken,newText:fn.repaired});
  const search=nativeCall(harness,'grep',{pattern:fn.name,path:stage==='seed'?'src':'lib'});
  const bash=(command:string)=>nativeCall(harness,'bash',{command});
  if(stage==='seed')return [search,read,edit,bash(`git add ${path} && git diff --cached --check && git diff --cached --stat`),'Investigation and first repair staged. The helper repair and tests remain for continuation.'];
  const write=nativeCall(harness,'write',{path:'tests/regression.test.mjs',content:testSource(job,true)});
  return [search,read,edit,write,bash('bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat'),'Repair verified with tests and Git staged/working-state inspection.'];
}
