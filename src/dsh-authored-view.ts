import {createHash} from 'node:crypto';
import type {DatabaseSync} from './sqlite.ts';
import {jsonLines, verifiedObjectBuffers} from './session-io.ts';
import type {Store} from './store.ts';
import type {Image, RecordValue} from './types.ts';

/** DSH projects runtime context into role=user. Resolve genuine user turns from
 * current native surface nodes, using the pinned text projection for identity. */
export function* dshAuthoredView(store: Store, image: Pick<Image,'native'|'view'>, db: DatabaseSync): Generator<{id: string; message: RecordValue}> {
  db.exec('CREATE TABLE surface(seq INTEGER PRIMARY KEY,position INTEGER UNIQUE,author TEXT,digest TEXT); CREATE INDEX surface_user ON surface(digest,author)');
  const index=db.prepare('INSERT INTO surface VALUES(?,?,?,?)'),position=db.prepare('SELECT position FROM surface WHERE seq=?');
  const remove=db.prepare('DELETE FROM surface WHERE position BETWEEN ? AND ?');
  const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
  const text=(content:unknown)=>typeof content==='string'?content:Array.isArray(content)?content.filter(b=>b?.type==='text').map(b=>b.text).join(''):undefined;
  const bytes=function*(){for(const id of image.native)yield* verifiedObjectBuffers(store.objectPath(id),id);};
  let end=0;
  for(const row of jsonLines(bytes())){
    if(!row.surfaceOp)continue;
    let order=++end;
    if(row.surfaceOp!=='append'){
      const a=position.get(row.surfaceOp.startSeq),b=position.get(row.surfaceOp.endSeq);
      if(!a||!b||Number(a.position)>Number(b.position))throw new Error('Cannot resolve DSH teaching surface replacement');
      order=Number(a.position);remove.run(a.position,b.position);
    }
    const message=row.data?.message??row.data;
    const value=row.type==='user/message'?text(message?.content):undefined;
    const author=row.type==='user/message'&&message?.source?.kind==='user'?'user':'host';
    index.run(row.seq,order,author,value===undefined?null:hash(value));
  }
  const authors=db.prepare('SELECT DISTINCT author FROM surface WHERE digest=?');
  for(const id of image.view.messages){
    const row=store.json<RecordValue>(id);
    if(row.role==='user'){
      const value=text(row.content);
      if(value===undefined)throw new Error('Unsupported DSH teaching user content');
      const possible=authors.all(hash(value));
      if(!possible.some(record=>record.author==='user'))continue;
      if(possible.some(record=>record.author!=='user'))throw new Error('Ambiguous DSH user and runtime-context provenance');
    }
    yield {id, message: row};
  }
}
