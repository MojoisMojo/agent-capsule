import {capsuleHome} from './capsule-paths.ts';
import {refreshUpdateCache} from './update-notifier.ts';

const channel=process.argv[2];
if(channel==='latest'||channel==='next')await refreshUpdateCache({home:capsuleHome(),channel});
// Bound the detached worker's lifetime even if the HTTP client keeps idle sockets.
process.exit(0);
