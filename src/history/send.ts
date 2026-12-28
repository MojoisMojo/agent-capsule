import {once} from 'node:events';
import {historyFrames} from './frames.ts';
import {readHistory} from './read.ts';
import {historyReaders,isSSHReader} from './clients.ts';

// A remote filter is supplied by the initiating CLI, before file discovery.
const wanted=process.env.CAPSULE_RECALL_READERS?.split(',');
const selected=historyReaders.filter(id=>isSSHReader(id) && (!wanted || wanted.includes(id)));
for(const bytes of historyFrames(readHistory(process.env,process.cwd(),undefined,selected))){
  if(!process.stdout.write(bytes))await once(process.stdout,'drain');
}
