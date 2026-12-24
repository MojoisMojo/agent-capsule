import {globSync,readFileSync,realpathSync,statSync} from 'node:fs';
import {isIP} from 'node:net';
import {homedir} from 'node:os';
import {dirname,join,parse,resolve} from 'node:path';

export function validHost(name:string){
  return name.length<=255 && (/^[a-z0-9_][a-z0-9_.-]*$/i.test(name)||isIP(name)===6);
}

function words(line:string){
  const result:string[]=[];
  let current='',quote='',escape=false;
  for(const char of line.trim()){
    if(escape){current+=char;escape=false;}
    else if(char==='\\')escape=true;
    else if(quote){if(char===quote)quote='';else current+=char;}
    else if(char==='"'||char==="'")quote=char;
    else if(char==='#'&&!current)break;
    else if(/\s/.test(char)){if(current)result.push(current);current='';}
    else current+=char;
  }
  if(quote||escape)throw new Error('Malformed SSH directive');
  if(current)result.push(current);
  return result;
}

// Only enumerate concrete Host names. Leave all connection options, jump
// hosts and pattern matching to ssh itself. Never execute Match commands.
export function configuredHosts(home=process.env.HOME||homedir(),
    system=process.platform==='win32' && process.env.ProgramData?
      join(process.env.ProgramData,'ssh','ssh_config'):join(parse(home).root,'etc','ssh','ssh_config')){
  const hosts=new Map<string,string>();
  let incomplete=false,files=0;
  const visiting=new Set<string>();
  function visit(file:string,base:string,depth=0){
    if(depth>16 || ++files>2048){incomplete=true;return;}
    const state=statSync(file,{throwIfNoEntry:false});
    if(!state)return;
    if(!state.isFile()||state.size>4*1024*1024){incomplete=true;return;}
    const path=realpathSync(file);
    if(visiting.has(path)){incomplete=true;return;}
    visiting.add(path);
    try{
      let conditional=false;
      for(const line of readFileSync(path,'utf8').split(/\r?\n/)){
        const match=/^\s*(host|include|match)(?:\s*=\s*|\s+)(.*)$/i.exec(line);
        if(!match)continue;
        try{
          const key=match[1].toLowerCase(),args=words(match[2]);
          if(!args.length){incomplete=true;continue;}
          if(key==='match'){conditional=args.length!==1||args[0].toLowerCase()!=='all';continue;}
          if(key==='host'){
            conditional=!args.includes('*')||args.some(arg=>arg.startsWith('!'));
            for(const alias of args){
              if(alias.startsWith('!')||/[*?]/.test(alias))continue;
              if(!validHost(alias)){incomplete=true;continue;}
              if(!hosts.has(alias.toLowerCase()))hosts.set(alias.toLowerCase(),alias);
            }
            continue;
          }
          // A conditional Include cannot authorize a new target on its own.
          if(conditional){incomplete=true;continue;}
          for(const arg of args){
            if(/[%$]|^~[^/]/.test(arg)||arg.includes('**')){incomplete=true;continue;}
            const pattern=arg.startsWith('~/')?join(home,arg.slice(2)):resolve(base,arg);
            const paths=/[*?[]/.test(pattern)?globSync(pattern).sort():[pattern];
            for(const child of paths)visit(child,base,depth+1);
          }
        }catch{incomplete=true;}
      }
    }finally{visiting.delete(path);}
  }
  for(const path of [join(home,'.ssh','config'),system]){
    try{visit(path,dirname(path));}catch{incomplete=true;}
  }
  return {hosts:[...hosts.values()],incomplete};
}
