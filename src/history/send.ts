import {once} from 'node:events';
import {historyFrames} from './frames.ts';
import {readHistory,historyReaders} from './read.ts';

// A remote filter is supplied by the initiating CLI, before file discovery.
const wanted=process.env.CAPSULE_RECALL_READERS?.split(',');
const selected=wanted && historyReaders.filter(id=>wanted.includes(id));
for(const bytes of historyFrames(readHistory(process.env,process.cwd(),undefined,selected))){
  if(!process.stdout.write(bytes))await once(process.stdout,'drain');
}
