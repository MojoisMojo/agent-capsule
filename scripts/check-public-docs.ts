// Render Markdown before reading links so that fenced examples and plain paths
// are never mistaken for references. GitHub supplies heading anchors itself.
import {execFileSync} from 'node:child_process';
import {readFileSync, statSync} from 'node:fs';
import {posix, resolve} from 'node:path';

const root = resolve(import.meta.dir, '..');
const tracked = new Set(execFileSync('git', ['-C', root, 'ls-files', '-z'], {encoding:'utf8'}).split('\0').filter(Boolean));
const documents = [...tracked].filter(name => /\.(md|html|svg)$/i.test(name));
const retired = /\b(?:agent[- ]go|capsule hub)\b/gi;
const issues: string[] = [];
const anchors = new Map<string,Set<string>>();
const references: {file:string; url:string}[] = [];
const decode = (s:string) => s.replace(/&(?:amp|lt|gt|quot|#39);/g, e => ({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[e]!));

for (const file of documents) {
  const raw = readFileSync(root + '/' + file, 'utf8');
  for (const found of raw.matchAll(retired)) issues.push(file+' · retired public name '+JSON.stringify(found[0]));
  const html = file.endsWith('.md') ? Bun.markdown.html(raw) : raw;
  const ids = new Set<string>();
  for (const tag of html.matchAll(/<[a-z][\w:-]*\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\s(href|xlink:href|src|srcset|id|name)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const value = decode(attr[2] ?? attr[3] ?? attr[4]);
      if (/^(id|name)$/i.test(attr[1])) ids.add(value);
      else {
        const urls = attr[1].toLowerCase()==='srcset' ? value.split(',').map(s => s.trim().split(/\s+/)[0]) : [value];
        for (const url of urls) if (!/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) references.push({file,url});
      }
    }
  }
  if (file.endsWith('.md')) {
    const used = new Set<string>();
    for (const h of html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
      const stem = decode(h[1].replace(/<[^>]+>/g,'')).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu,'').replace(/ /g,'-');
      let slug = stem, n = 1;
      while (used.has(slug)) slug = stem + '-' + n++;
      used.add(slug); ids.add(slug);
    }
  }
  anchors.set(file,ids);
}

let fragments = 0;
for (const {file,url} of references) {
  try {
    const [link,fragment] = url.split('#',2);
    const pathname = decodeURIComponent(link.split('?')[0]);
    const path = pathname ? posix.normalize(posix.join(posix.dirname(file),pathname)).replace(/\/$/,'') : file;
    if (pathname.startsWith('/') || path.startsWith('../')) throw new Error('outside repository');
    if (!tracked.has(path)) {
      const prefix = path === '.' ? '' : path+'/';
      if (![...tracked].some(name => name.startsWith(prefix)) || !statSync(root+'/'+path).isDirectory())
        throw new Error('missing tracked destination');
    }
    if (fragment) {
      fragments++;
      const anchor = decodeURIComponent(fragment);
      if (anchors.has(path) && !anchors.get(path)!.has(anchor)) throw new Error('unknown fragment');
      if (/^L\d+(-L\d+)?$/.test(anchor) && !anchors.has(path)) {
        const max = Number(anchor.split('-').at(-1)!.slice(1));
        if (max > readFileSync(root+'/'+path,'utf8').split('\n').length) throw new Error('source line exceeds file');
      }
    }
  } catch (e) { issues.push(file+' → '+url+' · '+(e as Error).message); }
}
console.log(JSON.stringify({documents:documents.length,internalReferences:references.length,fragments,issues},null,2));
if (issues.length) process.exitCode=1;
