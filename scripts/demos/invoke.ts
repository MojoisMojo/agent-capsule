import {recorder} from './record.ts';
const [cwd,cli,label,command]=process.argv.slice(2);
console.log(JSON.stringify(recorder(cwd,cli)(label,command)));
