import {StringDecoder} from 'node:string_decoder';
import {readFileSync} from 'node:fs';
import {validateDistributionGraph} from './distribution.ts';
import {treePaths} from './inspect.ts';
import {fileBuffers,jsonLines} from './session-io.ts';
import {withStoreActivity} from './store-activity.ts';
import {codexLineageDescriptor} from './codex-lineage.ts';
import {Store} from './store.ts';
import type {FileNode,Image,TreeNode} from './types.ts';

export interface ShareOptions {denyTerms?:string[]}
export interface ShareFinding {rule:string;plane:string;object:string;path?:string;termIndex?:number}
export function readDenyTerms(file:string) {
  const text=readFileSync(file,'utf8');
  const terms:unknown=text.trimStart().startsWith('[')?JSON.parse(text):text.split(/\r?\n/).filter(Boolean);
  return validateTerms(terms);
}
function validateTerms(terms:unknown): string[] {
  if(!Array.isArray(terms)||terms.length>1024||!terms.every(t=>typeof t==='string' && t.length>0 && t.length<=4096))
    throw new Error('Deny terms must be a list of at most 1024 nonempty strings of up to 4096 characters');
  return terms;
}

const privateFile=/(?:^|\/)(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|ecdsa|ed25519)(?:\.pub)?|credentials(?:\.[^/]*)?|auth\.json|[^/]*\.(?:pem|p12|pfx|key)|(?:[^/]*[-_.])?(?:private|secret)(?:[-_.][^/]*)?)(?:$|\/)/i;
const checks:[string,RegExp][]=[
  ['credential',/\b(?:Bearer\s+(?!\[|<|redacted\b)[A-Za-z0-9._~+\/=-]{12,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----)/i],
  ['personal-path',/(?:\/(?:Users|home)\/(?!shared(?:\/|$))[^/\s"\\]+|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+)/i],
  ['host-path',/(?:\b[\w.-]+@[\w.-]+:\/|\bfile:\/\/(?!localhost\/)[\w.-]+\/)/],
  ['git-remote',/(?:\b(?:git|ssh):\/\/[^\s]+|\b(?:[\w.-]+@)[\w.-]+:[\w./~-]+|(?:^|\s)url\s*=\s*https?:\/\/\S+|https?:\/\/[^\s"'<>]+\.git\b)/i],
];
function highEntropy(text:string,known:Set<string>) {
  for(const [candidate] of text.matchAll(/(?<![A-Za-z0-9_-])[A-Za-z0-9_+-]{28,}(?![A-Za-z0-9_-])/g)){
    if(known.has(candidate)||/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(candidate))continue;
    if(!/[a-zA-Z]/.test(candidate)||(!/\d/.test(candidate)&&!(candidate.length>=32&&/[a-z]/.test(candidate)&&/[A-Z]/.test(candidate))))continue;
    const freq=new Map<string,number>();
    for(const c of candidate)freq.set(c,(freq.get(c)??0)+1);
    let entropy=0;for(const n of freq.values()){const p=n/candidate.length;entropy-=p*Math.log2(p);}
    if(entropy>=(/^[a-f0-9]+$/i.test(candidate)?3.45:4.15))return true;
  }
  return false;
}

// The publication report identifies immutable objects without echoing suspected credentials.
export function auditShare(store:Store,selector:string,options:ShareOptions={}) {
  return withStoreActivity(store.root,()=>{
    const root=store.resolve(selector),graph=validateDistributionGraph(store,root);
    const terms=validateTerms(options.denyTerms??[]);
    const findings:ShareFinding[]=[],counts:Record<string,number>=Object.create(null);
    const structural=new Set<string>(), files=new Set<string>(), seenMetadata=new Set<string>(), seenNative=new Set<string>();
    const add=(where:Omit<ShareFinding,'rule'>,rule:string,termIndex?:number)=>{
      counts[rule]=(counts[rule]??0)+1;
      if(findings.length<1000)findings.push({...where,rule,...(termIndex===undefined?{}:{termIndex})});
    };
    const inspectText=(text:string,where:Omit<ShareFinding,'rule'>)=>{
      for(const [rule,rx] of checks)if(rx.test(text))add(where,rule);
      if(highEntropy(text,graph))add(where,'high-entropy');
      terms.forEach((term,i)=>{if(text.includes(term))add(where,'deny-term',i+1);});
    };
    const inspectValue=(value:unknown,where:Omit<ShareFinding,'rule'>)=>{
      const pending:unknown[]=[value];
      while(pending.length) {
        const next=pending.pop();
        if(typeof next==='string')inspectText(next,where);
        else if(next && typeof next==='object') for(const [key,item] of Object.entries(next)) {
          inspectText(key,where);pending.push(item);
        }
      }
    };
    const meta=(id:string,plane:string)=>{
      if(!seenMetadata.has(id)) {seenMetadata.add(id);inspectValue(store.json(id),{plane,object:id});}
    };
    const overlap=Math.max(256,...terms.map(t=>t.length));
    const collection=store.collection(root);
    if(collection)inspectValue(collection,{plane:'collection',object:root});
    const heads=collection?.members.map(member=>member.image)??[root];
    const seenImages=new Set<string>();
    for(const head of heads)for(let id:string|undefined=head;id&&!seenImages.has(id);) {
      seenImages.add(id);
      const image:Image=store.image(id);
      if(codexLineageDescriptor(store.json(image.view.header)))add({plane:'artifacts',object:id},'inherited-private-history');
      // A detached provenance digest does not introduce a graph edge.
      const {workflow,derivedFrom,...manifest}=image;
      if(derivedFrom!==undefined){
        if(typeof derivedFrom!=='string'||!/^[a-f0-9]{64}$/.test(derivedFrom))add({plane:'lineage',object:id},'invalid-source-digest');
        else terms.forEach((term,i)=>{if(derivedFrom.includes(term))add({plane:'lineage',object:id!},'deny-term',i+1);});
      }
      inspectValue(manifest,{plane:'image',object:id});
      if(workflow){
        const {source,...rest}=workflow;
        if(!/^[a-f0-9]{64}$/.test(source))add({plane:'lineage',object:id},'invalid-source-digest');
        terms.forEach((term,i)=>{if(source.includes(term))add({plane:'lineage',object:id!},'deny-term',i+1);});
        inspectValue(rest,{plane:'lineage',object:id});
      }
      if(image.policy)meta(image.policy,'policy');
      meta(image.view.header,'context');meta(image.view.model,'model');
      for(const message of image.view.messages)meta(message,'message');
      const nativeKey=image.native.join('/');
      if(!seenNative.has(nativeKey)){
        seenNative.add(nativeKey);
        const segments=image.native;
        function* bytes(){for(const segment of segments)yield* fileBuffers(store.objectPath(segment));}
        for(const row of jsonLines(bytes()))inspectValue(row,{object:id,plane:'native'});
      }
      for(const [plane,tree] of [['workspace',image.workspace],['resources',image.resources],['artifacts',image.artifacts],['git',image.git]] as const){
        if(!tree)continue;
        if(plane==='artifacts'&&store.json<TreeNode>(tree).entries.some(entry=>entry.name==='capsule-history'))
          add({plane,object:tree},'source-history');
        const nodes=[tree];
        while(nodes.length){
          const nodeId=nodes.pop()!;if(structural.has(nodeId))continue;
          structural.add(nodeId);
          const node=store.json<TreeNode|FileNode>(nodeId);
          inspectValue(node,{plane:plane+'-metadata',object:nodeId});
          if(node.kind==='tree')for(const entry of node.entries)if(entry.id)nodes.push(entry.id);
        }
        for(const item of treePaths(store,tree)) {
          const hidden=privateFile.test(item.path)||terms.some(term=>item.path.includes(term))||
            checks.some(([,pattern])=>pattern.test(item.path))||highEntropy(item.path,graph);
          const location={plane,object:item.kind==='file'?item.value:tree,...(hidden?{}:{path:item.path})};
          if(hidden)add(location,'sensitive-name');
          inspectText(item.path,location);
          if(item.kind==='link'){inspectText(item.value,location);continue;}
          const interpretation=/\.(jsonl|ndjson)$/i.test(item.path)?'jsonl':/\.json$/i.test(item.path)?'json':'raw';
          const fileKey=item.value+':'+interpretation;
          if(files.has(fileKey))continue;
          files.add(fileKey);
          const file=store.json<FileNode>(item.value),decoder=new StringDecoder('utf8');
          function* content(){for(const chunk of file.chunks)yield* fileBuffers(store.objectPath(chunk));}
          let tail='',opaque=false;
          for(const bytes of content()) {
            if(!opaque && (bytes.includes(0)||bytes.subarray(0,2).equals(Buffer.from([0x1f,0x8b]))))opaque=true;
            const text=tail+decoder.write(bytes);
            if(text.includes('\uFFFD'))opaque=true;
            inspectText(text,location);tail=text.slice(-overlap);
          }
          const end=decoder.end();if(end.includes('\uFFFD'))opaque=true;
          inspectText(tail+end,location);
          if(!opaque && /\.(?:json|jsonl|ndjson)$/i.test(item.path)){
            // Decode JSON escapes as well as scanning the underlying bytes. Oversized or
            // malformed structured files are reported for review before publication.
            try{
              if(/\.(?:jsonl|ndjson)$/i.test(item.path)){
                for(const record of jsonLines(content()))inspectValue(record,location);
              }else{
                const parts:string[]=[],decode=new StringDecoder('utf8');let size=0;
                for(const bytes of content()){
                  size+=bytes.length;if(size>8*1024**2)throw new Error('JSON review size');
                  parts.push(decode.write(bytes));
                }
                parts.push(decode.end());inspectValue(JSON.parse(parts.join('')),location);
              }
            }catch{add(location,'unreviewable-json');}
          }
          if(opaque)add(location,'opaque-file');
        }
      }
      id=image.parent;
    }
    return {image:root,passed:findings.length===0,scannedObjects:graph.size,scannedFiles:files.size,counts,findings};
  });
}

export function requirePublicShare(store:Store,root:string,options:ShareOptions={}) {
  const report=auditShare(store,root,options);
  if(!report.passed)throw new Error('Public sharing blocked: '+JSON.stringify(report));
}
