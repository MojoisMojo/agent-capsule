// Run with the pinned Pi host in srt. Only the two authored teaching turns survive.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join,resolve} from 'node:path';
import {install,openHost,type HostJob} from '../../benchmark/probes/distribution-host.ts';
import {recorder,put,sha} from './record.ts';
const [root,runtime,release,cli]=process.argv.slice(2).map(p=>resolve(p));
process.chdir(root);
const job:HostJob={root,harness:'pi',runtime,installation:join(root,'installed'),store:join(root,'cas'),extractedPackage:release,
  pnpm:'',pnpmCache:'',pnpmStore:'',tarball:'',projectSkills:true};
const input=join(root,'mentor'),student=join(root,'my-paper'),resources=join(root,'captured/skills/citations');
for(const dir of [input,student,resources])mkdirSync(dir,{recursive:true});
writeFileSync(join(resources,'SKILL.md'),'---\nname: citations\ndescription: Check author-year citation order in a paper.\n---\nUse the included template.\n');
writeFileSync(join(resources,'template.txt'),'Author, year.\n');
writeFileSync(join(input,'AGENTS.md'),'Review the abstract before the body.\n');
const privateTerm='Unpublished lunar archive manuscript.';
writeFileSync(join(input,'mentor_private.tex'),privateTerm+'\n');writeFileSync('deny.txt',privateTerm+'\n');
const original='A student manuscript.\n';writeFileSync(join(student,'student_paper.tex'),original);
await install(job);
const requests:any[]=[];
const replies=['I will put the claim first.','I will check author-year citations.','Private draft seen.','Ready to review.'];
const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));requests.push(JSON.parse(Buffer.concat(chunks).toString()));
  const reply=replies.shift();assert(reply);
  const frame=(delta:unknown,finish_reason:string|null)=>'data: '+JSON.stringify({id:'style',object:'chat.completion.chunk',model:'distribution-fixture',created:1,choices:[{index:0,delta,finish_reason}]})+'\n\n';
  res.writeHead(200,{'content-type':'text/event-stream'});res.end(frame({role:'assistant',content:reply},null)+frame({},'stop')+'data: [DONE]\n\n');
});
server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert(address&&typeof address==='object');
const endpoint='http://127.0.0.1:'+address.port,host=await openHost(job,input,endpoint);
try{
  for(const prompt of ['Put the main claim in the first sentence.','Review citations in author-year order.','Archive this private note: '+privateTerm])await host.prompt(prompt);
  const count=requests.length,pluginCommand='/go save mentor --store ../cas --resources ../captured';
  await host.command(pluginCommand);
  const run=recorder(root,cli);
  const distill=run('distill','agent-go distill mentor --workspace-mode skeleton --turns 1-2 --store cas --ref style');
  const audit=run('audit','agent-go audit-share style --store cas --deny-terms deny.txt');
  assert.equal(audit.output.passed,true);assert.deepEqual(audit.output.findings,[]);
  const load=run('attach','agent-go load style --store cas --attach ./my-paper --target pi --into receipt');
  assert(!existsSync(join(student,'mentor_private.tex')));assert.equal(readFileSync(join(student,'student_paper.tex'),'utf8'),original);
  assert(!JSON.stringify(load.output).includes(privateTerm));
  // Attach a second time to a separate student's worktree using the installed native command;
  // this also activates its loader and lets the next request verify the two teaching turns.
  const second=join(root,'coauthor');mkdirSync(second);writeFileSync(join(second,'student_paper.tex'),original);
  await host.command('/go load style --store ../cas --attach ../coauthor --into ../second-receipt');
  assert.equal(host.cwd(),second);assert.equal(requests.length,count);
  await host.prompt('Continue the student review.');
  const next=JSON.stringify(requests.at(-1));assert(next.includes('Put the main claim in the first sentence.'));
  assert(next.includes('Review citations in author-year order.'));assert(next.includes('Check author-year citation order'));assert(!next.includes(privateTerm));
  put(join(root,'mentor-recording.json'),{pluginCommand,distill,audit,load,migrationModelCalls:0,selectedRules:2,
    draftAbsent:true,studentBytes:Buffer.byteLength(original),studentSha256:sha(original),requestSha256:sha(next),skillActivated:true});
}finally{await host.dispose();server.closeAllConnections();server.close();}
