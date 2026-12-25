import {posix} from 'node:path';

// v1 logical roots use the same spelling on every host, including Windows.
const root = posix.join(posix.sep, 'agent-go');
export const portableWorkspace = posix.join(root, 'workspace');
export const resourceRoot = posix.join(root, 'resources');
