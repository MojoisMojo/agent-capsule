// Stage npm's exact allowlist. GitHub keeps branch-local README links while
// npm gets assets pinned to the source commit that produced the tarball.
import {execFileSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root=fileURLToPath(new URL('..',import.meta.url));
const run=(cmd,args,cwd=root)=>execFileSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:16*1024*1024}).trim();
const {values}=parseArgs({options:{
  repository:{type:'string'},out:{type:'string'},'release-version':{type:'string'},'preview-version':{type:'string'},
}});
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const sourceVersion=manifest.version;
const preview=values['preview-version'];
const version=values['release-version']??preview;
if(version!==undefined){
  if(preview!==undefined && (values['release-version']!==undefined || !preview.includes('-dev.')))
    throw new Error('Use --preview-version only for a preview and omit --release-version');
  if(!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-dev\.[1-9]\d*)?$/.test(version))
    throw new Error('Invalid release version');
  manifest.version=version;
}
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
function packageReadme(file, text) {
  // A preview or a direct release bump has no matching SVG in the source commit.
  if (manifest.version === sourceVersion || file === 'README.en.md') return text;
  const badge = /<a href="https:\/\/www\.npmjs\.com\/package\/agent-capsule"><img src="docs\/assets\/readme\/package\.svg"[^>]*><\/a>/g;
  if (text.match(badge)?.length !== 1) throw new Error('Expected one npm badge in ' + file);
  return text.replace(badge, `<a href="https://www.npmjs.com/package/agent-capsule/v/${manifest.version}">agent-capsule ${manifest.version}</a>`);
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
    const text=packageReadme(file,readFileSync(path,'utf8'))
      .replace(/\b(src|href)="([^"]+)"/g,(_,key,url)=>key+'="'+publicLink(url,key==='src')+'"')
      .replace(/(\[[^\]\n]+\]\()([^\s)]+)\)/g,(_,start,url)=>start+publicLink(url,false)+')');
    writeFileSync(path,text);
  }
  console.log(run('npm',['pack','--ignore-scripts','--json','--pack-destination',output],stage));
} finally {rmSync(stage,{recursive:true,force:true});}
