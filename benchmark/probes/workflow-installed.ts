// Native /cap command and resource activation using an already installed release tarball.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {openHost,type HostJob} from './distribution-host.ts';
const job:HostJob=JSON.parse(readFileSync(process.argv[2],'utf8'));
const input=join(job.root,'mentor'),output=join(job.root,'student'),sidecar=join(job.root,'recovery'),resources=join(job.root,'captured');
const packageDir=join(resources,'skills','citations');
for(const dir of [input,output,packageDir])mkdirSync(dir,{recursive:true});
writeFileSync(join(packageDir,'SKILL.md'),'---\nname: citations\ndescription: Check author-year citation order in a paper.\n---\nUse the included citation template.\n');
writeFileSync(join(packageDir,'template.txt'),'Author, year.\n');
writeFileSync(join(input,'mentor_private.tex'),'Private mentor draft.\n');
writeFileSync(join(output,'student_paper.tex'),'Student draft.\n');
const requests:any[]=[];const replies:string[]=[];
const server=createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
  requests.push(JSON.parse(Buffer.concat(chunks).toString()));const response=replies.shift();
  if(!response){res.writeHead(500);res.end();return;}
  const frame=(delta:unknown,finish_reason:string|null)=>'data: '+JSON.stringify({id:'r',object:'chat.completion.chunk',model:'distribution-fixture',created:1,choices:[{index:0,delta,finish_reason}]})+'\n\n';
  res.writeHead(200,{'content-type':'text/event-stream'});res.end(frame({role:'assistant',content:response},null)+frame({},'stop')+'data: [DONE]\n\n');
});
server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert(address&&typeof address==='object');
const host=await openHost({...job,projectSkills:true},input,'http://127.0.0.1:'+address.port);
try{
  replies.push('The author-year convention is established.');
  await host.prompt('Retain the author-year review convention.');
  const before=requests.length;assert.equal(before,1);
  const command=(text:string)=>host.command('/cap '+text+' --store '+JSON.stringify(job.store));
  await command('save -t mentor --resources '+JSON.stringify(resources));
  await command('save --share --from mentor -t share --turns 1');
  await command('inspect share');await command('diff mentor share');await command('audit share');
  await command('load share --attach '+JSON.stringify(output)+' --into '+JSON.stringify(sidecar));
  host.activate(sidecar);assert.equal(host.cwd(),output);assert.equal(requests.length,before);
  const receipt=JSON.parse(readFileSync(join(sidecar,'recovery.json'),'utf8'));assert(receipt.activatedResources.includes('.agents/skills/citations'));
  assert(!existsSync(join(output,'mentor_private.tex')));assert.equal(readFileSync(join(output,'student_paper.tex'),'utf8'),'Student draft.\n');
  assert.equal(readFileSync(join(output,'.agents/skills/citations/template.txt'),'utf8'),'Author, year.\n');
  assert(!existsSync(join(output,'.agent-go-attach.lock')));
  replies.push('Ready to review.');await host.prompt('Continue the student review.');
  const next=JSON.stringify(requests[1]);assert(next.includes('Retain the author-year review convention.'));
  assert(next.includes('Check author-year citation order in a paper.'),'Captured package missing from actual native prompt');
  assert(!next.includes('Private mentor draft.'));assert.equal(requests.length,2);
  writeFileSync(join(job.root,'report.json'),JSON.stringify({harness:job.harness,os:process.platform,arch:process.arch,pluginCommands:6,
    migrationModelCalls:0,externalModelCalls:0,sourceAndContinuationHttpCalls:2,defaultLoaderSkillInRequest:true,freshSession:receipt.sessionId,
    studentFilePreserved:true,excludedDraftAbsent:true,requestSha256:createHash('sha256').update(next).digest('hex')},null,2));
}finally{writeFileSync(join(job.root,'http.json'),JSON.stringify(requests));await host.dispose();server.closeAllConnections();server.close();}
