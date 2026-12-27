// Keep synchronous filesystem, hashing and SQLite work off the interactive
// terminal thread. The worker owns the history lock for its entire lifetime.
import {parentPort,workerData} from 'node:worker_threads';
import type {Harness} from './harnesses/catalog.ts';
import {collectHistory} from './history/collect.ts';
import {sshSources} from './history/ssh.ts';

export type RecallJob={selection:Parameters<typeof sshSources>[0];filter?:Harness[]};
const port=parentPort;
if(!port)throw new Error('Expected a recall worker thread.');
const {selection,filter}=workerData as RecallJob;
const receipt=await collectHistory(sshSources(selection,filter),undefined,undefined,process.cwd(),filter,
  update=>port.postMessage({update}));
port.postMessage({receipt});
