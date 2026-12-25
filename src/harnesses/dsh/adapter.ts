import {nativeAdmission} from '../../json-admission.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {randomUUID} from 'node:crypto';
import {basename,dirname,join} from 'node:path';
import {dshInheritedCount,rebindDshOwner} from '../../dsh-admission.ts';
import {writeJsonRows} from '../../session-io.ts';
import {assertSqliteSession,sqliteRows,sqliteSessions} from './sqlite.ts';
import {bucketSessions} from '../session-files.ts';
import {inspectNativeLog} from '../native-discovery.ts';
import {captureWorkerSpool} from '../worker-spool.ts';
import {encodeId,projectKey} from '../layout.ts';
import {projectDsh} from './project.ts';
import {assertDshJsonlCurrent} from './storage.ts';
import type {HarnessAdapter} from '../types.ts';

export const dshAdapter:HarnessAdapter<'dsh'>={
  id:'dsh', dialect:harnessDialects.dsh, visibleMessages:desktopMessages,
  captureFiles:'single-log',
  ...nativeAdmission('dsh'),
  *files(home,includeSkipped,context){
    const root=join(home,'sessions');
    const indexed=sqliteSessions(root,context?.historyError);
    const migrated=new Set(indexed.map(row=>encodeId(row.record.id)));
    yield* indexed;
    for(const file of bucketSessions(root,'dsh',includeSkipped,!!context?.historyError)){
      if(!migrated.has(basename(dirname(file))))yield file;
    }
  },
  discover:(...args)=>inspectNativeLog('dsh',...args),
  assertRecord:assertSqliteSession,
  assertSourceCurrent:assertDshJsonlCurrent,
  parse({session,directory,leafId,runtime,record}){
    if(record){
      const staged=join(directory,'session.v4.jsonl');
      writeJsonRows(staged,sqliteRows(session,record));
      session=staged;
    }
    return captureWorkerSpool('dsh',session,directory,leafId,runtime);
  },
  sourceId(first){if(!first.id)throw new Error('Image has no native session header');return String(first.id);},
  caller:null,
  receiver:{
    *replay({rows,header,sourceId,sessionId}){
      const rebind=sourceId!==sessionId;
      const inherited=rebind && header.isSeeded ? dshInheritedCount(true,rows()) : 0;
      let first=true;
      for(const row of rows()){
        if(first)row.id=sessionId;
        else if(rebind)rebindDshOwner(row,inherited,sourceId,sessionId);
        first=false;
        yield row;
      }
    },
    newId:()=>'session-'+randomUUID(),useId:id=>id,project:projectDsh,
    sessionPath:({cwd,sessionId})=>join('state',projectKey(cwd),encodeId(sessionId),'session.v4.jsonl'),
    desktop:{kind:'plugin'},
  },
};
