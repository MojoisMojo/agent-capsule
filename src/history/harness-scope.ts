import {harnessId,type Harness} from '../harnesses/catalog.ts';
import {historyReaders} from './read.ts';
import {webClients} from './web-coverage.ts';
import type {WebClient} from './web.ts';

export function harnessScope(input:string){
  const clients=new Set(input.toLowerCase().split(',').map(value=>value.trim()));
  const native=new Set<Harness>(),web=new Set<WebClient>();
  if(clients.size===1 && clients.has('all'))return {native:[...historyReaders],web:[...webClients]};
  for(const name of clients){
    const harness=harnessId(name);
    if(harness && historyReaders.some(id=>id===harness))native.add(harness);
    else if(name==='chatgpt'||name==='gemini')web.add(name);
    else throw new Error('Choose all or a comma-separated list of '+[...historyReaders,...webClients].join(', ')+'.');
  }
  return {native:[...native],web:[...web]};
}
