import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {registeredHarnesses, type Harness} from '../src/harnesses/catalog.ts';
import {getHarnessAdapter} from '../src/harnesses/registry.ts';
import {harnessDialects} from '../src/harnesses/tool-catalog.ts';
import {antigravityMirrorVersion} from '../src/harnesses/antigravity/source.ts';
import {verifiedVersions} from '../src/harness-compatibility.ts';
import {projectionSources} from '../src/projection-sources.ts';
import {DSH_BUILTIN_SIGNATURES} from '../src/tool-dialects-catalog.ts';
import {t3Format} from '../src/harnesses/t3code/format.ts';
import compatibility from '../compatibility.json';
import {humanPreview} from '../src/desktop-text.ts';
import codex from '../benchmark/capabilities/codex-equivalence.json';
import sdk from '../benchmark/capabilities/antigravity-active-caller.json';
import cli from '../benchmark/capabilities/antigravity-cli-caller.json';

const root = resolve(import.meta.dir, '..');
const filenames = {
  t3code:'t3code',dsh:'deepseek-harness', pi:'pi', claude:'claude-code', codex:'codex', antigravity:'antigravity','pi-roam':'pi-roam',
} satisfies Record<Harness, string>;

const pins: Partial<Record<Harness, {revision:string}>> = projectionSources;

// Keep overloaded registrations as separate signatures, including optional
// argument names. The linked source catalog retains the nested JSON schemas.
export function dshSignatureTable():string {
  const rows = DSH_BUILTIN_SIGNATURES.map(({name,fields,required})=>{
    const args = Object.entries(fields).map(([key,type]) =>
      key+(required.includes(key)?'':'?')+': '+type).join(', ');
    return '| `'+name+'` | '+(args?'`'+args+'`':'No arguments')+' |';
  });
  return ['| Registered name | Input fields |','| --- | --- |',...rows].join('\n');
}

function field(doc:string, key:string):string {
  const prefix = '| '+key+' | ';
  const line = doc.split('\n').find(line => line.startsWith(prefix));
  if (!line?.endsWith(' |')) throw new Error('Missing format metadata: '+key);
  return line.slice(prefix.length, -2).trim();
}

function catalogue(doc:string, label:string):string[] {
  const line = doc.split('\n').find(line => line.startsWith(label+': '));
  if (!line) throw new Error('Missing '+label);
  return Array.from(line.matchAll(/`([^`]+)`/g), match=>match[1]).sort();
}

export function checkHost(host:Harness, doc:string):void {
  doc=doc.replaceAll('\r\n','\n');
  const versions:string[] = host==='t3code'?[compatibility.t3code.baseline,t3Format]:host==='antigravity' ? [sdk.sdk, cli.agyVersion, antigravityMirrorVersion] :
    host==='pi-roam'?[compatibility['pi-roam'].baseline,'d9f5a45']:[verifiedVersions[host]];
  const pin = pins[host];
  if (pin) versions.push(pin.revision);
  if (host==='codex') versions.push(codex.pin.revision);
  const header = field(doc,'Analyzed Harness Version');
  const tokens: string[] = header.match(/[A-Za-z\d./-]+/g) ?? [];
  for (const version of versions) {
    if (!tokens.includes(version)) throw new Error(host+' has a stale analyzed version: '+version);
  }
  if (!/^\d+\.\d+\.\d+$/.test(field(doc,'Spec Revision')) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(field(doc,'Last Verified Date')) ||
      !['Production Verified','Partial / Preview','Schema Probe Pending'].includes(field(doc,'Verification Status'))) {
    throw new Error(host+' has invalid verification metadata');
  }
  if (host==='pi' || host==='dsh') {
    const version = Number(/JSONL v(\d+)\b/.exec(header)?.[1]);
    const line = JSON.stringify({type:'session',version,id:'schema-probe'})+'\n';
    getHarnessAdapter(host).validateSegment([Buffer.from(line)], false);
  }
  const names = catalogue(doc,'Tool roster');
  if (JSON.stringify(names)!==JSON.stringify([...harnessDialects[host].names].sort())) {
    throw new Error(host+' tool roster differs from the registered dialect');
  }
  if (host==='dsh' && !doc.includes(dshSignatureTable())) throw new Error('Stale DSH tool signatures');
  if (!field(doc,'Capsule Adapter Entrypoints').includes('](../../src/')) throw new Error(host+' lacks adapter links');
  const sections = Array.from(doc.matchAll(/^## (\d+)\. .+$/gm), match=>Number(match[1]));
  if (sections.join(',')!=='1,2,3,4,5,6,7,8,9') throw new Error(host+' has missing or unordered sections');
}

export function checkAmbient(doc:string, implementation:string):void {
  // The parser keeps the input envelope set private. Read only that declaration
  // and exercise each documented name through the public preview function.
  const declaration = /const ambient = new Set\(\[([^\]]+)\]\)/.exec(implementation);
  if (!declaration) throw new Error('Cannot locate the ambient input catalog');
  const expected = Array.from(declaration[1].matchAll(/'([^']+)'/g), match=>match[1]).sort();
  const actual = catalogue(doc,'Input packets');
  if (JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error('Ambient catalog differs from the reader');
  for (const name of actual) {
    const input = '<'+name+'>internal</'+name+'>\nKeep me';
    if (humanPreview(input)!=='Keep me') throw new Error('Documented input packet is visible: '+name);
  }
}

if (import.meta.main) {
  const read = (path:string)=>readFileSync(resolve(root,path),'utf8');
  const dir = 'docs/session-formats/';
  const index = read(dir+'README.md'),guide=read('docs/ADDING-A-HARNESS.md');
  for (const host of Object.keys(projectionSources)) {
    if (!Object.hasOwn(filenames,host)) throw new Error('Missing specification for projection source '+host);
  }
  checkAmbient(index, read('src/desktop-text.ts'));
  for (const host of registeredHarnesses) {
    const filename = filenames[host]+'.md';
    const linked=index.includes(']('+filename+')')||guide.includes('](session-formats/'+filename+')');
    if (!linked) throw new Error('Missing registry link: '+host);
    checkHost(host,read(dir+filename));
  }
  console.log('Session format specifications match '+registeredHarnesses.length+' registered harnesses.');
}
