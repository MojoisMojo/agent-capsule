// Stage npm's exact allowlist. GitHub keeps branch-local README links while
// npm gets assets pinned to the source commit that produced the tarball.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {scanPackage} from './check-package-public.mjs';

const root=fileURLToPath(new URL('..',import.meta.url));
const run=(cmd,args,cwd=root)=>execFileSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:16*1024*1024}).trim();
const {values}=parseArgs({options:{repository:{type:'string'},out:{type:'string'}}});
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const repository = values.repository ?? 'https://github.com/agentcapsule/agent-capsule';
if(!/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/.test(repository??'') || !values.out)
  throw new Error('Use --out DIRECTORY with an optional --repository https://github.com/OWNER/REPO');
const revision=run('git',['rev-parse','HEAD']);
const output=realpathSync(resolve(values.out));
if(run('git',['status','--porcelain','--untracked-files=normal']))
  throw new Error('Pack from a clean source checkout so README assets match its revision');
const tracked=new Set(run('git',['ls-files','-z']).split('\0'));
const raw=repository.replace('github.com','raw.githubusercontent.com')+'/'+revision+'/';
function publicLink(link,asset){
  if (/^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(link)) return link;
  const file=link.split(/[?#]/,1)[0].replace(/^\.\//,'');
  if (!tracked.has(file) && ![...tracked].some(name=>name.startsWith(file+'/')))
    throw new Error('Unresolved README link: '+link);
  if (asset || file.endsWith('.capsule')) return raw+link;
  return repository+(tracked.has(file)?'/blob/':'/tree/')+revision+'/'+link;
}
const stage=mkdtempSync(join(tmpdir(),'capsule-npm-'));
try {
  const [plan]=JSON.parse(run('npm',['pack','--dry-run','--ignore-scripts','--json']));
  for(const {path} of plan.files) {
    if(path.endsWith('.webp'))throw new Error('Large illustration in npm allowlist');
    const dest=join(stage,path);
    mkdirSync(dirname(dest),{recursive:true});
    cpSync(join(root,path),dest);
  }
  Object.assign(manifest,{gitHead:revision,repository:{type:'git',url:'git+'+repository+'.git'},homepage:repository+'#readme',bugs:{url:repository+'/issues'}});
  writeFileSync(join(stage,'package.json'),JSON.stringify(manifest,null,2)+'\n');
  for(const file of ['README.md','README.en.md','README.zh-CN.md']){
    const path=join(stage,file);
    const text=readFileSync(path,'utf8')
      .replace(/\b(src|href)="([^"]+)"/g,(_,key,url)=>key+'="'+publicLink(url,key==='src')+'"')
      .replace(/(\[[^\]\n]+\]\()([^\s)]+)\)/g,(_,start,url)=>start+publicLink(url,false)+')');
    writeFileSync(path,text);
  }
  const packed=JSON.parse(run('npm',['pack','--ignore-scripts','--json','--pack-destination',output],stage));
  const report=scanPackage(join(output,packed[0].filename));
  if(report.findings.length)throw new Error('Public package scan blocked publication: '+JSON.stringify(report));
  console.log(JSON.stringify(packed));
} finally {rmSync(stage,{recursive:true,force:true});}
