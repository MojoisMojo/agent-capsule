// Inspect Markdown and HTML commands as data. Only the explicitly marked quickstart is
// executed by the sandboxed test, in a separate temporary installation.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

export type Example = {line:number; argv:string[]; fenced:boolean; binary?:string};
type Signature = {words:string[]; flags:Set<string>};
const BINARIES = new Set(['capsule', 'cap', 'agent-go', 'agenti']);

// The examples use POSIX shell words, simple quotes, and line continuation.
// Preserve a quoted argument as one value without expanding or running it.
function shellWords(line:string) {
  const words:string[]=[];
  let word='', quote='', escaped=false, started=false;
  const flush=()=>{if(started)words.push(word); word=''; started=false;};
  for(const c of line) {
    if(escaped){word+=c;escaped=false;started=true;continue;}
    if(c==='\\' && quote!=="'"){escaped=true;continue;}
    if(quote){if(c===quote)quote='';else word+=c;continue;}
    if(c==='"'||c==="'"){quote=c;started=true;continue;}
    if(c==='#'&&!started)break;
    if(c==='|'||c===';'||c==='&'){flush();words.push(c);continue;}
    if(/\s/.test(c))flush();
    else {word+=c;started=true;}
  }
  assert(!quote&&!escaped,'Incomplete shell word in README: '+line);
  flush();
  return words;
}

export function examples(markdown:string):Example[] {
  const result:Example[]=[];
  const lines=markdown.split(/\r?\n/);
  let fence=false;
  const collect=(line:string,lineNumber:number,fenced:boolean)=>{
    if(!/\b(?:capsule|cap|agent-go|agenti)(?=\s|$)/.test(line))return;
    const words=shellWords(line);
    // Capture multiple commands and pipelines in a single code span or block.
    for(let i=0;i<words.length;i++) {
      if(!BINARIES.has(words[i]))continue;
      // Skip mentions used as package operands or prose (e.g. package-manager install or "a capsule is").
      let start = i;
      if (words[start - 1] === 'run' && words[start - 2] === 'bun') start -= 2;
      while (start > 0 && /^[A-Za-z_][A-Za-z_0-9]*=/.test(words[start - 1])) start--;
      if (words[start - 1] === 'env') start--;
      if (start > 0 && !['$', '|', ';', '&'].includes(words[start - 1])) continue;
      let end=i+1;
      while(end<words.length&&!['|',';','&'].includes(words[end])&&!/^\d*[<>]/.test(words[end]))end++;
      if(end>i+1)result.push({line:lineNumber,binary:words[i],argv:words.slice(i+1,end),fenced});
    }
  };
  for(let index=0;index<lines.length;index++){
    if(/^\s*```/.test(lines[index])){fence=!fence;continue;}
    const number=index+1;
    let line=lines[index];
    if(fence){
      while(/\\\s*$/.test(line)&&index+1<lines.length)line=line.replace(/\\\s*$/,' ')+lines[++index].trimStart();
      collect(line,number,true);
    } else {
      for(const match of line.matchAll(/`([^`]+)`/g))collect(match[1],number,false);
    }
  }
  return result;
}

export function htmlExamples(html:string):Example[] {
  const md = html
    .split(/\r?\n/)
    .map(line => [...line.matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/g)]
      .map(m => '`' + m[1].replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"') + '`')
      .join(' '))
    .join('\n');
  return examples(md);
}

export function quickstart(markdown:string) {
  const matches=[...markdown.matchAll(/<!-- quickstart:begin -->\s*```(?:sh|bash)\r?\n([\s\S]*?)\r?\n```\s*<!-- quickstart:end -->/g)];
  assert.equal(matches.length,1,'Expected one marked shell quickstart');
  return matches[0][1];
}

export function cliContract(cli:string){
  const parse=(args:string[])=>execFileSync(process.execPath,[cli,...args,'--help'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const help=parse([]);
  const signature:Signature[]=help.split('\n').filter(l=>/^(?:capsule|agent-go) /.test(l)).map(line=>{
    const [,cmd,sub]=line.split(' ');
    return {words:['store','bundle','hub'].includes(cmd)?[cmd,sub]:[cmd],flags:new Set(line.match(/(?:--[a-z][a-z-]+|(?<!\w)-o\b)/g)??[])};
  });
  const seen=new Set<string>();
  return (example:Example)=>{
    const [cmd,sub]=example.argv;
    const where='README line '+example.line+' ('+example.argv.join(' ')+')';
    if(cmd!=='--help'){
      const matches=signature.filter(s=>s.words[0]===cmd && (s.words.length===1||s.words[1]===sub));
      assert(matches.length,'Unknown command or subcommand at '+where);
      const flags=example.argv.filter(w=>/^-[a-z-]/.test(w)).map(w=>w.split('=')[0]);
      for(const flag of flags){
        assert(flag==='--help'||matches.some(s=>s.flags.has(flag)||(flag==='--output'&&s.flags.has('-o'))),'Flag outside command usage at '+where+': '+flag);
      }
    }
    const key=JSON.stringify(example.argv);
    if(!seen.has(key)) {
      assert.doesNotThrow(()=>parse(example.argv),'CLI parser rejected '+where);
      seen.add(key);
    }
  };
}
