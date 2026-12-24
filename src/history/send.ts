import {once} from 'node:events';
import {historyFrames} from './frames.ts';
import {readHistory} from './read.ts';

for(const bytes of historyFrames(readHistory())){
  if(!process.stdout.write(bytes))await once(process.stdout,'drain');
}
