import {homedir} from 'node:os';
import {join} from 'node:path';

// setup pins the launcher home when installing into a named Pi.
export const home=process.env.CAPSULE_HOME || process.env.AGENT_GO_HOME || join(homedir(),'.capsule');
