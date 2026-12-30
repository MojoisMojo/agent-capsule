// Archive paths describe the sender. Never resolve them against the current
// machine's working directory, drive or user profile.
import {posix,win32} from 'node:path';
import {fileURLToPath} from 'node:url';

// A projected tool argument may already contain the receiver's file URL.
export function archiveFilePath(value:string) {
  const url=new URL(value);
  return fileURLToPath(url,{windows:!!url.hostname || /^\/[a-z]:\//i.test(url.pathname)});
}

export function pathSyntax(value:string) {
  return /^(?:[a-z]:[/\\]|[/\\]{2}[^/\\]+[/\\][^/\\]+)/i.test(value) ? win32 : posix;
}

export function archiveDirectory(value:string) {
  const path=pathSyntax(value);
  return path.isAbsolute(value) && path.dirname(path.normalize(value))!==path.normalize(value);
}

export function withinArchive(root:string, candidate:string) {
  const path=pathSyntax(root);
  if(path!==pathSyntax(candidate)||!path.isAbsolute(root)||!path.isAbsolute(candidate))return false;
  const local=path.relative(root,candidate);
  return !path.isAbsolute(local)&&local!=='..'&&!local.startsWith('..'+path.sep);
}

/** Map a complete path field, including names containing whitespace. */
export function rebasePath(value:string, mappings:[string,string][]) {
  const match=mappings.filter(([from])=>withinArchive(from,value)).sort(([a],[b])=>b.length-a.length)[0];
  if(!match)return;
  const [from,to]=match,source=pathSyntax(from);
  const tail=source.relative(from,value);
  return tail?pathSyntax(to).join(to,...tail.split(source.sep)):to;
}
