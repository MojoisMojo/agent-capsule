import {basename,dirname,join} from 'node:path';
import {encodeId} from '../layout.ts';
import {bucketSessions} from '../session-files.ts';
import {sqliteSessions} from './sqlite.ts';
import type {SessionFiles} from '../types.ts';

export const dshSessionFiles:SessionFiles=function*(home,includeSkipped,context){
  const root=join(home,'sessions');
  const indexed=sqliteSessions(root,context?.historyError);
  const migrated=new Set(indexed.map(row=>encodeId(row.record.id)));
  yield* indexed;
  for(const file of bucketSessions(root,'dsh',includeSkipped,!!context?.historyError)){
    if(!migrated.has(basename(dirname(file))))yield file;
  }
};
