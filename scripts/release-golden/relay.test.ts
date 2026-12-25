// Exercise an installed candidate. Only the host data and the Roam bridge are fixtures.
import {expect, test, onTestFinished} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {appendFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {join, resolve} from 'node:path';
import {nativeSurface} from '../../test/regression-corpus/native-surface.ts';
import {sourceNative, question, answer, followup, finalAnswer} from '../../test/regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';

const candidate = process.env.CAPSULE_GOLDEN_PACKAGE;
const targets = ['claude', 'dsh', 'pi', 'pi-roam', 't3code', 'codex'] as const;
type Message = {role: string, text: string};

// Add a synthetic turn to the exact file that the package restored. Only the
// message shapes come from the fixtures. Never execute historical tool calls.
function continueFile(host:'claude'|'dsh'|'pi'|'codex', path:string, cwd:string, rows:any[], user:string, reply:string) {
  const stamp = new Date().toISOString();
  const [u,a] = [randomUUID(),randomUUID()];
  const block = (text:string) => [{type:'text',text}];
  const write = (row:object) => appendFileSync(path,JSON.stringify(row)+'\n');
  if (host==='claude') {
    const last = rows.findLast(r=>r.uuid && r.sessionId);
    const base = {sessionId:last.sessionId,version:last.version,cwd,timestamp:stamp,isSidechain:false,userType:'external'};
    write({...base,type:'user',uuid:u,parentUuid:last.uuid,message:{role:'user',content:block(user)}});
    write({...base,type:'assistant',uuid:a,parentUuid:u,message:{role:'assistant',type:'message',
      id:a,model:'fixture',content:block(reply),stop_reason:'end_turn',usage:{input_tokens:0,output_tokens:0}}});
  } else if (host==='dsh') {
    const turn = rows.findLast(r=>r.type==='turn/end').data.turn+1;
    let seq = rows.at(-1).seq;
    for (const event of sourceNative('dsh',cwd).slice(-6) as any[]) {
      event.seq=++seq;
      if (event.data.turn) event.data.turn=turn;
      if (event.type==='user/message') Object.assign(event.data,{id:u.replaceAll('-',''),content:block(user)});
      if (event.type==='assistant/message') Object.assign(event.data.message,{id:a.replaceAll('-',''),content:block(reply)});
      write(event);
    }
  } else if (host==='pi') {
    let parent = rows.findLast(r=>r.id).id;
    for (const row of sourceNative('pi',cwd).slice(-2) as any[]) {
      row.id=randomUUID().replaceAll('-','');
      row.parentId=parent;
      row.timestamp=stamp;
      row.message.content=block(row.message.role==='user'?user:reply);
      write(row);
      parent=row.id;
    }
  } else {
    const event = (type:string,payload:object) => write({timestamp:stamp,type,payload});
    event('event_msg',{type:'task_started'});
    event('response_item',{type:'message',role:'user',content:[{type:'input_text',text:user}]});
    event('event_msg',{type:'user_message',message:user,local_images:[]});
    event('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:reply}]});
    event('event_msg',{type:'task_complete',last_agent_message:reply});
  }
}

for (const share of [false, true]) test.skipIf(!candidate)(
  'installed six-client relay with ' + (share ? 'a text share' : 'native tool history'), async () => {
    const pkg = resolve(candidate!);
    const cli = join(pkg, 'lib', 'cli.js');
    const {fixture} = await import('../../test/pi-roam-fixture.ts');
    const {t3Fixture} = await import('../../test/t3code-fixture.ts');
    const {drain, inbox} = await import(join(pkg, 'integrations/pi-roam/inbox.ts'));
    const root = realpathSync(mkdtempSync(join(tmpdir(),'release-relay-')));
    onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
    const {home, instance, pis, worker} = fixture(join(root,'destination-pi-roam'));
    const project = join(root,'initial');
    mkdirSync(project);
    let t3: ReturnType<typeof t3Fixture> | undefined;
    try {
      const env = {HOME:home, PATH:process.env.PATH, TMPDIR:root, CI:'1', CAPSULE_HOME:join(home,'.capsule'),
        CAPSULE_PI_ROAM_HOME:pis, T3CODE_HOME:join(root,'t3','profile')};
      const cap = (...args:string[]) => JSON.parse(execFileSync('node',[cli,...args,'--json'],
        {env,cwd:project,encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}));
      const seed = join(root,'rollout.jsonl');
      const archive = join(root,'start.capsule');
      const messages = [question,answer,followup,finalAnswer];
      const native = sourceNative('codex', project);
      writeFileSync(seed, native.map(row=>JSON.stringify(row)).join('\n')+'\n');
      writeFileSync(join(project,'local-only.txt'), 'Private project note');
      cap('save','--harness','codex','--session',seed,'-t','start','-o',archive,
        ...(share ? ['--share','-w','none','-s','none'] : ['-w','all']));
      if (share) cap('audit',archive);
      let ref = archive;
      for (const target of targets) {
        const destination = join(root,'destination-'+target);
        const load = () => cap('load',ref,'--to',target,'--into',destination,
          ...(target==='pi-roam' ? [] : ['--isolated-state']));
        const receipt = load();
        const host = target==='t3code' ? 'codex' : target;
        expect(receipt.harness).toBe(host);
        if (target==='t3code') expect(receipt.t3code).toMatchObject({status:'isolated',provider:'codex'});
        const rows = readFileSync(receipt.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
        const {conversation,calls,results} = nativeSurface(host,rows);
        expect(conversation.map(m=>m.role),target).toEqual(messages.map((_,i)=>i%2?'assistant':'user'));
        conversation.forEach((m,i)=>expect(m.text,target).toContain(messages[i]));
        const full = !share && ['claude','dsh','pi'].includes(target);
        expect(calls.length,target).toBe(full?1:0);
        expect(results.length,target).toBe(full?1:0);
        if (full) expect(results[0].text).toContain('console ready');
        expect(existsSync(join(receipt.workspace,'local-only.txt')),target).toBe(!share);
        const next = 'from-'+target;
        const scope = ['--dir',receipt.workspace,'-w',share?'none':'all','-t',next];
        const user = 'Confirm handoff in '+target+'.';
        const reply = 'Received in '+target+'.';
        messages.push(user,reply);
        if (target==='pi-roam') {
          expect(receipt.registration.status).toBe('queued');
          let delivered = 0;
          await drain(inbox(env.CAPSULE_HOME,instance),{
            async create(){return 'sample';},
            async commit(id:string,job:{lines:Message[]}){
              expect(id).toBe('sample');
              expect(job.lines).toEqual(rows);
              delivered++;
              worker.append(20,10,{kind:'pi.reset',head:20});
              [...job.lines,{role:"user",text:user},{role:"assistant",text:reply}].forEach(({role,text},i)=>worker.append(21+i,10,role==='user'
                ? {kind:'pi.user',model:[{role,content:text}]} : worker.answer(text)));
            },
          });
          expect(delivered).toBe(1);
          cap('save','--session',worker.path,'--harness','pi-roam',...scope);
        } else if (target==='t3code') {
          t3=t3Fixture(join(root,'t3'),receipt.workspace);
          t3.add('thread-a',{},[...conversation.map(m=>m.text),user,reply]);
          cap('save','thread-a','--harness','t3code',...scope);
        } else {
          continueFile(target,receipt.session,receipt.workspace,rows,user,reply);
          cap('save','--harness',host,'--session',receipt.session,...scope);
        }
        ref = next;
      }
      const last = cap('load',ref,'--to','codex','--isolated-state','--into',join(root,'last'));
      const copied = readFileSync(last.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
      const final = nativeSurface('codex',copied).conversation;
      expect(final).toHaveLength(messages.length);
      final.forEach((m,i)=>expect(m.text).toContain(messages[i]));
      const refs = cap('store','fsck').refs;
      for (const target of targets) expect(refs['from-'+target]).toBeDefined();
    } finally {
      t3?.close();
    }
  },120000);
