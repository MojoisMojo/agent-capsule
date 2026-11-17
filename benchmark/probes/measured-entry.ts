import {pathToFileURL} from 'node:url';
const [target,...args]=process.argv.slice(2);
process.on('exit',()=>process.stderr.write('\nAGENT_GO_RUSAGE '+JSON.stringify({maximumResidentSetSizeBytes:process.resourceUsage().maxRSS*1024})+'\n'));
process.argv=[process.execPath,target,...args];
await import(pathToFileURL(target).href);
