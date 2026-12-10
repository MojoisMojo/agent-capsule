// Inspect the actual npm payload with system tar; never extract it to disk.
import {execFileSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {hostname,homedir} from 'node:os';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

// Keep these publication checks aligned with check-public-paths.ts and the
// recognizable-credential rule in src/share-audit.ts. Code hashes and identifiers
// are expected here, so the share audit's entropy heuristic does not apply.
const rules=[
  ['personal-path',/(?:\/(?:Users|home)\/(?!shared(?:\/|$))[^/\s"\\]+|[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+)/i],
  ['machine-temporary-path',/\/(?:private\/)?var\/folders\/[A-Za-z0-9_-]+\//],
  ['internal-experiment-path',/\.local-output[\\/]/],
  ['recognizable-credential',/\b(?:Bearer\s+(?!\[|<|redacted\b|authentication required\b)[A-Za-z0-9._~+\/=-]{12,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN [\w ]*PRIVATE KEY-----)/i],
];
const limits={archive:16*1024**2,entry:8*1024**2,total:64*1024**2,files:2048};
function tar(args,maxBuffer=4*1024**2){
  try{return execFileSync('tar',args,{maxBuffer,timeout:30000,stdio:['ignore','pipe','pipe']});}
  catch{throw new Error('Cannot inspect npm archive with system tar (format, output or time limit).');}
}
export function scanPackage(tarball){
  const archive=resolve(tarball);
  if(statSync(archive).size>limits.archive)throw new Error('Npm archive exceeds the 16 MiB review limit.');
  const names=tar(['-tzf',archive]).toString('utf8').trimEnd().split('\n');
  if(names.length>limits.files)throw new Error('Npm archive exceeds the 2048-entry review limit.');
  // Reject links and special files rather than following them. Both GNU tar
  // and BSD tar put the entry type first in their verbose listing.
  const types=tar(['-tvzf',archive]).toString('utf8').trimEnd().split('\n');
  if(types.length!==names.length||types.some(line=>!/^[-d]/.test(line)))
    throw new Error('Npm archive contains a link or an unsupported entry type.');
  const seen=new Set(),findings=[];
  const host=hostname().split('.')[0];
  const needles=[homedir(),...(host.length>3&&!['localhost','localhost6'].includes(host)?[host]:[])];
  const inspect=(name,bytes,index)=>{
    const texts=[name+'\0'+bytes.toString('latin1'),bytes.toString('utf16le')];
    const file=rules.some(([,pattern])=>pattern.test(name))?'(sensitive entry '+index+')':name;
    for(const [rule,pattern]of rules)if(texts.some(text=>pattern.test(text)))findings.push({file,rule});
    if(needles.filter(value=>value.length>1).some(value=>name.includes(value)||
      bytes.includes(Buffer.from(value))||bytes.includes(Buffer.from(value,'utf16le'))))
      findings.push({file,rule:'machine-specific-literal'});
  };
  let total=0,files=0;
  for(const [index,name]of names.entries()){
    if(!name.startsWith('package/')||/[\r\n\\]/.test(name)||
      name.split('/').some(part=>part==='..'||part==='.')||seen.has(name))
      throw new Error('Npm archive contains an unsafe or duplicate entry name.');
    seen.add(name);
    if(name.endsWith('/')){inspect(name,Buffer.alloc(0),index+1);continue;}
    const bytes=tar(['-xOzf',archive,'--',name],limits.entry);
    total+=bytes.length;
    if(total>limits.total)throw new Error('Npm payload exceeds the 64 MiB review limit.');
    files++;inspect(name,bytes,index+1);
  }
  return {files,bytes:total,findings};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values}=parseArgs({options:{tarball:{type:'string'}}});
  if(!values.tarball)throw new Error('Use --tarball PATH');
  const report=scanPackage(values.tarball);
  console.log(JSON.stringify(report,null,2));
  if(report.findings.length)process.exitCode=1;
}
