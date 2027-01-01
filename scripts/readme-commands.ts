// Inspect Markdown commands as data. Only the explicitly marked quickstart is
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

export function quickstart(markdown:string) {
  const matches=[...markdown.matchAll(/<!-- quickstart:begin -->\s*```(?:sh|bash)\r?\n([\s\S]*?)\r?\n```\s*<!-- quickstart:end -->/g)];
  assert.equal(matches.length,1,'Expected one marked shell quickstart');
  return matches[0][1];
}

export function cliContract(cli:string){
  const run=(args:string[])=>execFileSync(process.execPath,[cli,...args,'--help'],{
    encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10_000,
  });
  const cache=new Map<string,{flags:Set<string>}>();
  const commandInfo=(args:string[])=>{
    const key=JSON.stringify(args);
    let entry=cache.get(key);
    if(!entry){
      const help=run([...args,'--all']);
      assert(!help.startsWith('No help is available'),'Unknown command: '+args.join(' '));
      // Only option labels belong to this command. Example prerequisites
      // can mention other commands and flags, such as save -o in load help.
      const labels=help.split('\n').filter(line=>line.startsWith('  -'))
        .map(line=>line.trimStart().split(/ {2,}/,1)[0]).join('\n');
      entry={flags:new Set(labels.match(/(?:--[a-z][a-z-]+|(?<!\w)-(?:rn|[a-zA-Z0-9])\b)/g)??[])};
      cache.set(key,entry);
    }
    return entry;
  };
  const seen=new Set<string>();
  return (example:Example)=>{
    const [cmd,sub]=example.argv;
    const where='README line '+example.line+' ('+example.argv.join(' ')+')';
    if(cmd!=='--help'){
      const helpArgs=['store','hub'].includes(cmd)?[cmd,sub]:[cmd];
      const {flags}=commandInfo(helpArgs);
      const used=example.argv.filter(w=>/^-[a-zA-Z-]/.test(w)).map(w=>w.split('=')[0]);
      for(const flag of used){
        assert(flag==='--help'||flags.has(flag)||(flag==='--output'&&flags.has('-o')),'Flag outside command usage at '+where+': '+flag);
      }
    }
    const key=JSON.stringify(example.argv);
    if(!seen.has(key)) {
      assert.doesNotThrow(()=>run(example.argv),'CLI parser rejected '+where);
      seen.add(key);
    }
  };
}
