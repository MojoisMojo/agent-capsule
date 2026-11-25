// A preallocated arena keeps the directory and allocation durable at the base
// checkpoint. Small children need one data flush. Each frame contains the full
// bounded tail, so a reader can retain its parent across a torn append.
import {createHash, randomBytes} from 'node:crypto';
import {closeSync, constants, fdatasyncSync, fstatSync, fsyncSync, openSync, readSync, writeFileSync, writeSync} from 'node:fs';
import {join} from 'node:path';
import {parseTail, type Tail} from './graph-tail.ts';

const capacity = 2 * 1024 * 1024;
const headerBytes = 68;
const empty = Buffer.alloc(headerBytes);
const sha = (bytes:Buffer) => createHash('sha256').update(bytes).digest();
export const journalPath = (root:string, epoch:string) => join(root,'.graph-v1.journal.' + epoch);

export interface Journal {
  epoch:string;
  end:number;
  digest?:string;
  tail?:Tail;
  damaged?:boolean;
}

export function createJournal(root:string):string {
  const epoch = randomBytes(16).toString('hex');
  const fd = openSync(journalPath(root,epoch),'wx',0o600);
  try {
    writeFileSync(fd,Buffer.alloc(capacity));
    fsyncSync(fd);
  } finally {closeSync(fd);}
  return epoch;
}

function checksum(epoch:string, offset:number, prefix:Buffer) {
  return createHash('sha256').update(epoch + '/' + offset + '/').update(prefix).digest();
}

function readAt(fd:number, bytes:Buffer, offset:number) {
  for (let at=0; at<bytes.length;) {
    const n=readSync(fd,bytes,at,bytes.length-at,offset+at);
    if (!n) throw new Error('Invalid graph tail journal length');
    at+=n;
  }
}

function writeAt(fd:number, bytes:Buffer, offset:number) {
  for (let at=0; at<bytes.length;) {
    const n=writeSync(fd,bytes,at,bytes.length-at,offset+at);
    if (!n) throw new Error('Incomplete graph journal write');
    at+=n;
  }
}

/** Size and inode stay fixed. Two writers on a coarse-clock volume can also
 * share an mtime/ctime. A cached tail must still end at the first blank header. */
export function journalStillEndsAt(root:string, journal:Journal):boolean {
  if (journal.damaged) return false;
  const fd=openSync(journalPath(root,journal.epoch),constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const header=Buffer.allocUnsafe(headerBytes);
    readAt(fd,header,journal.end);
    return header.equals(empty);
  } finally {closeSync(fd);}
}

export function readJournal(root:string, epoch:string, baseStamp:string):Journal {
  const fd=openSync(journalPath(root,epoch),constants.O_RDONLY|constants.O_NOFOLLOW);
  const state:Journal={epoch,end:0};
  try {
    if (fstatSync(fd).size!==capacity) throw new Error('Invalid graph tail journal length');
    const header=Buffer.alloc(headerBytes);
    let last:Buffer|undefined;
    while (state.end+headerBytes<=capacity) {
      readAt(fd,header,state.end);
      if (header.equals(empty)) break;
      const size=header.readUInt32LE(), digest=header.subarray(4,36);
      if (!size || size>1024*1024 || state.end+2*headerBytes+size>capacity ||
          !checksum(epoch,state.end,header.subarray(0,36)).equals(header.subarray(36))) {
        state.damaged=true;
        break;
      }
      const body=Buffer.allocUnsafe(size);
      readAt(fd,body,state.end+headerBytes);
      if (!sha(body).equals(digest)) {state.damaged=true;break;}
      last=body;
      state.digest=digest.toString('hex');
      state.end+=headerBytes+size;
    }
    if (last) state.tail=parseTail(last,baseStamp);
    return state;
  } finally { closeSync(fd); }
}

/** A previous writer may have died after the header write and before its flush.
 * Confirm such a frame before a different writer publishes a named ref. */
export function flushJournal(root:string, epoch:string) {
  const fd=openSync(journalPath(root,epoch),constants.O_RDWR|constants.O_NOFOLLOW);
  try {fdatasyncSync(fd);} finally {closeSync(fd);}
}

export function appendJournal(root:string, journal:Journal, body:Buffer):boolean {
  const start=journal.end, next=start+headerBytes+body.length;
  if (journal.damaged || next+headerBytes>capacity) return false;
  const header=Buffer.alloc(headerBytes);
  header.writeUInt32LE(body.length);
  sha(body).copy(header,4);
  checksum(journal.epoch,start,header.subarray(0,36)).copy(header,36);
  const fd=openSync(journalPath(root,journal.epoch),constants.O_RDWR|constants.O_NOFOLLOW);
  try {
    if (fstatSync(fd).size!==capacity) throw new Error('Invalid graph tail journal length');
    // Establish the next end marker first, including after a larger interrupted
    // append. The old header stays untouched until the complete body is present.
    writeAt(fd,empty,next);
    writeAt(fd,body,start+headerBytes);
    writeAt(fd,header,start);
    fdatasyncSync(fd);
  } finally {closeSync(fd);}
  return true;
}
