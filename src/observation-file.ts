// These local hints may be lost or torn. Consumers authenticate the entire
// payload and bind it to the expected image before using any cached state.
import {closeSync, constants, fstatSync, ftruncateSync, mkdirSync, openSync, readSync, writeSync} from 'node:fs';
import {dirname} from 'node:path';

const safeOpen = constants.O_NOFOLLOW | constants.O_NONBLOCK;
const receiptLimit = 4096;

export function readObservation(path:string, limit:number, exact=false):Buffer|undefined {
  const fd=openSync(path, constants.O_RDONLY | safeOpen);
  try {
    const s=fstatSync(fd);
    if (!s.isFile() || s.nlink!==1 || s.size>limit || (exact && s.size!==limit)) return;
    const data=Buffer.allocUnsafe(s.size);
    for (let at=0; at<data.length;) {
      const n=readSync(fd,data,at,data.length-at,at);
      if (!n) return;
      at+=n;
    }
    return data;
  } finally { closeSync(fd); }
}

export function readReceipt(path:string) {
  const bytes=readObservation(path,receiptLimit);
  return bytes && JSON.parse(bytes.toString('utf8'));
}

export function writeObservation(path:string, bytes:Buffer):boolean {
  const flags=constants.O_WRONLY | constants.O_CREAT | safeOpen;
  let fd:number;
  try { fd=openSync(path,flags,0o600); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error;
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    fd=openSync(path,flags,0o600);
  }
  try {
    const s=fstatSync(fd);
    if (!s.isFile() || s.nlink!==1) return false;
    for (let at=0; at<bytes.length;) {
      const n=writeSync(fd,bytes,at,bytes.length-at,at);
      if (!n) return false;
      at+=n;
    }
    if (s.size>bytes.length) ftruncateSync(fd,bytes.length);
    return true;
  } finally { closeSync(fd); }
}

export function writeReceipt(path:string, value:unknown) {
  const json=Buffer.from(JSON.stringify(value));
  if (json.length>receiptLimit) return;
  // Keep the allocated extent across updates. Trailing JSON whitespace also
  // lets readers open the smaller, variable-length receipts from older stores.
  const record=Buffer.alloc(receiptLimit,0x20);
  json.copy(record);
  writeObservation(path,record);
}
