import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {realpathSync} from 'node:fs';

const snapshots = new Map<string, Map<string, string>>();

/** Read immutable evidence inputs with one Git process per batch. The batch
 * header gives an exact byte count even when a blob contains LF or NUL. */
export function historicalDigests(root: string, revision: string, files: string[]) {
  assert(/^[a-f0-9]{40}$/.test(revision), 'Invalid source snapshot revision');
  const key = JSON.stringify([realpathSync(root), revision]);
  let snapshot = snapshots.get(key);
  if (!snapshot) {
    snapshot = new Map();
    snapshots.set(key, snapshot);
  }
  const pending = files.filter(file => !snapshot.has(file));
  for (let start=0; start<pending.length; start+=32) {
    const batch = pending.slice(start, start+32);
    for (const file of batch) {
      assert(file.split('/').every(part => part && part !== '.' && part !== '..' && !/[\\\r\n\0]/.test(part)), 'Invalid historical evidence path');
    }
    const data = execFileSync('git', ['-C',root,'cat-file','--batch'], {
      input: batch.map(file => revision+':'+file+'\n').join(''), maxBuffer: 64*1024**2,
    });
    let offset = 0;
    for (const file of batch) {
      const line = data.indexOf(10, offset);
      assert(line >= offset, 'Missing Git object header for '+file);
      const header = /^[a-f0-9]{40,64} blob (\d+)$/.exec(data.toString('ascii', offset, line));
      assert(header, 'Missing historical file '+file);
      const end = line+1+Number(header[1]);
      assert(end < data.length && data[end] === 10, 'Incomplete historical blob '+file);
      snapshot.set(file, createHash('sha256').update(data.subarray(line+1,end)).digest('hex'));
      offset = end+1;
    }
    assert.equal(offset, data.length, 'Unexpected trailing Git batch data');
  }
  return snapshot;
}

export const darwinArm64Revision='4e9cdcf2320f30f84490792156ccd3a50126134a';
export function historicalJson(root:string,revision:string,path:string){
  historicalDigests(root,revision,[path]);
  return JSON.parse(execFileSync('git',['-C',root,'show',revision+':'+path],{encoding:'utf8'}));
}
