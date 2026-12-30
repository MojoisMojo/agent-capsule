import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,cpSync,existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {cliContract,examples,quickstart} from '../scripts/readme-commands.ts';

const project=resolve(import.meta.dir,'..'),cli=join(project,'src/cli.ts');
const pages=['README.md','README.zh-CN.md'].map(name=>readFileSync(join(project,name),'utf8'));
const genericSkill='skills/agent-capsule/SKILL.md';
const skill=readFileSync(join(project,genericSkill),'utf8');
const recall='skills/agent-capsule/recall/README.md';
const historyGuide=readFileSync(join(project,recall),'utf8');
const walkthrough='examples/quickstart/README.md';
const offline=readFileSync(join(project,walkthrough),'utf8');
const textPrompts=(section:string)=>[...section.matchAll(/^```text\n([\s\S]*?)\n```$/gm)].map(m=>m[1]);

test('stable and preview installs use the shared guide and separate terminal commands',()=>{
  const guide='https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md';
  for(const file of ['README.md','README.zh-CN.md']){
    const names=file==='README.md'?['stable','preview']:['正式版','预览版'];
    const main=readFileSync(join(project,file),'utf8').split(/^## (?:Install and update|安装和更新)$/m)[1].split(/^## /m)[0];
    const dsh=readFileSync(join(project,'integrations/dsh',file),'utf8');
    const plugin=dsh.split(/^## (?:Enable the plugin|启用插件)$/m)[1].split(/^## /m)[0];
    const checkInstall=(requests:string[])=>{
      expect(requests).toHaveLength(2);
      for(const [index,prompt] of requests.entries()){
        const [request,...links]=prompt.split('\n');
        expect(links).toEqual([guide]);
        expect(request).not.toContain('://');
        expect(prompt.toLowerCase()).toContain(names[index]);
        expect(prompt.toLowerCase()).not.toContain(names[1-index]);
        expect(prompt).not.toMatch(/\bnpm\b|\bcap(?:\.cmd)? (setup|doctor)\b/);
      }
    };
    const requests=textPrompts(main);
    checkInstall(requests);
    const agent=main.split('```text')[0];
    expect(agent).toContain(file==='README.md'?'Option 1 · Ask your agent':'方式一 · 交给 Agent');
    expect(main).toContain(file==='README.md'?'Option 2 · In a terminal':'方式二 · 在终端里');
    for(const client of ['Codex','Claude Code','DeepSeek Harness','DSH','Pi','Antigravity'])expect(agent).toContain(client);
    for(const prompt of requests)expect(prompt).toContain(file==='README.md'?'install or update to the latest':'安装或更新 Agent Capsule 最新的');
    expect(main).toContain('Node.js 22');
    expect(main).toContain('```sh\nnpm install -g agent-capsule@latest && cap setup && cap doctor\n```');
    expect(main).toContain('@next');
    expect(main).toContain('npm.cmd install -g agent-capsule@latest\ncap.cmd setup');
    expect(main).toContain('`cap update`');
    expect(main).toContain('`cap update --next`');
    const installs=textPrompts(plugin);
    checkInstall(installs);
    for(const prompt of installs)expect(prompt).toContain('DSH');
    for(const tag of ['latest','next'])expect(dsh).toContain('npm view agent-capsule@'+tag+' version');
  }
});

test('the standalone skill ships with the CLI and can be imported without a native client',()=>{
  const {files,pi}=JSON.parse(readFileSync(join(project,'package.json'),'utf8'));
  expect(pi.skills).toEqual([]);
  const guide=readFileSync(join(project,'INSTALL.md'),'utf8');
  const agents=guide.split('### Other agents')[1].split('## 4.')[0];
  const raw='https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/';
  expect(guide).not.toContain('raw.githubusercontent.com/');
  expect(agents).not.toMatch(/https?:\/\//);
  expect(agents).toContain('`skills/agent-capsule/`');
  expect(agents).toMatch(/missing.*`dev`.*`agentcapsule\/agent-capsule`/);
  for(const file of ['SKILL.md','recall/README.md']){
    expect(files).toContain('skills/agent-capsule/'+file);
    expect(agents).toContain('`'+file+'`');
  }
  const metadata=Bun.YAML.parse(skill.split(/^---$/m)[1]);
  expect(metadata).toMatchObject({name:'agent-capsule',description:expect.any(String)});
  expect(skill).toContain(raw+recall);
  expect(skill).toContain('cap recall --help');
  expect(skill).toContain('cap history --status --json');
  expect(skill).toContain('cap recall --local --harness pi-roam --json');
  expect(skill).not.toMatch(/~\/\.capsule|BypassSandbox|sandbox_permissions/);
  for(const content of [skill,historyGuide,guide])expect(content).not.toContain('skills/codex/recall');
  const globalCopy='~/.config/agents/skills/agent-capsule/';
  const projectCopy='.agents/skills/agent-capsule/';
  const fallback=agents.split('\n').find(line=>line.includes(globalCopy));
  expect(fallback).toMatch(/without skill support.*default.*~\/\.config.*project-only.*\.agents\/skills.*#5-report-back/i);
  expect(fallback).toContain('`'+projectCopy+'`');
  for(const file of ['docs/USAGE.md','docs/USAGE.zh-CN.md']){
    const manual=readFileSync(join(project,file),'utf8');
    for(const path of [globalCopy,projectCopy])expect(manual).toContain('`'+path+'`');
  }
  const work=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'skill-import-'));
  try{
    const destinations=[join(work,'agent-capsule'),join(work,'home',globalCopy.slice(2)),join(work,'project',projectCopy)];
    for(const dest of destinations){
      cpSync(join(project,'skills','agent-capsule'),dest,{recursive:true});
      const entry=readFileSync(join(dest,'SKILL.md'),'utf8');
      expect(entry).toBe(skill);
      const link=entry.match(/\[the Recall guide\]\(([^)]+)\)/)?.[1];
      expect(link).toBe('recall/README.md');
      expect(readFileSync(join(dest,link!),'utf8')).toBe(historyGuide);
    }
  }finally{rmSync(work,{recursive:true,force:true});}
});

test('single-file installs can act on selected sessions without assuming a native caller',()=>{
  const commands=examples(skill).map(({argv})=>argv.join(' '));
  for(const prefix of ['sessions --json','save 1 -o','save 1,3,5','save --from','export IMAGE_ID',
    'move SESSION_ID --dir PROJECT --to TARGET','move 1 --here --to TARGET','inspect ./FILE.capsule',
    'load ./FILE.capsule --into','load ./FILE.capsule --attach . --to TARGET --on-conflict fail',
    'save --share -w none -s none --from IMAGE_ID --turns','audit','images','remote ls','push','pull',
    'doctor --json','update --check --json','update --yes --expected VERSION']){
    expect(commands.some(cmd=>cmd.startsWith(prefix)),prefix).toBeTrue();
  }
  expect(skill).not.toMatch(/--allow-active-caller-turn|--caller-id|--harness codex|--to codex/);
  expect(skill).toContain('workspaceMissing');
  expect(skill).toContain('canReceive');
  expect(skill).toContain('shareReview.warnings');
  expect(skill).toContain('association: history-only');
  expect(skill).toContain('--dsh-profile web');
  expect(skill).toContain('shareReview.omittedTurns');
});

test('quick start offers one receiving-client prompt and one multi-machine collection prompt',()=>{
  for(const [i,page] of pages.entries()){
    const start=page.split(/^## (?:Quick start|快速上手)$/m)[1].split(/^## /m)[0];
    const [intro,move,collect]=start.split(/^### .+$/m);
    expect(textPrompts(intro)).toHaveLength(0);
    expect(move).toContain(i===0?'**Ask your agent**':'**在 Agent 里**');
    expect(textPrompts(move)).toHaveLength(1);
    const [request]=textPrompts(move);
    expect(request).toContain(i===0?'list my recent sessions':'列出最近的会话');
    expect(request).toContain(i===0?'pick one to move here':'选一段转到这里继续');
    expect(quickstart(move)).toBe('cap sessions\ncap move 1 --to dsh');
    expect(textPrompts(collect)).toHaveLength(1);
    const [history]=textPrompts(collect);
    expect(history).toStartWith(i===0?'Use cap to':'用 cap');
    expect(history).toContain(i===0?'all my machines onto this computer':'所有机器上的聊天记录到本机');
    expect(history).toContain(i===0?'too many, let me choose':'机器太多就让我选择');
    expect(collect).toContain(i===0?'first import can take a while':'首次收集可能需要较长时间');
    expect(collect).toContain(i===0?'original conversation':'原对话');
    for(const prompt of [request,history])expect(prompt).not.toMatch(/https?:|\bnpm\b|\bcap (sessions|recall|history|move)\b|--[a-z]|SSH|ChatGPT|Gemini/);
  }
});

test('both homepages keep the full year-end letter separate from the Recap skill',()=>{
  for(const [i,page] of pages.entries()){
    const review=page.split(/^### (?:Your year in review|年度汇总)$/m)[1].split(/^## /m)[0];
    const year=textPrompts(review);
    expect(year).toHaveLength(2);
    const [letter,recap]=year;
    expect(letter).toStartWith(i===0?'We’ve known each other for a long time.':'我们已经认识了很久，');
    expect(letter).toContain(i===0?'Use cap to look beyond our most recent chats':'请不要局限于我们最近的聊天，使用 cap 尽可能回顾这一年来你所认识的我');
    expect(letter).not.toMatch(/collect all my conversations|汇总今年的所有会话/i);
    expect(letter).not.toMatch(/let me choose|先让我选择/i);
    expect(letter).toContain(i===0?'a letter that’s truly for me':'一封真正写给我的');
    expect(review).toContain('https://github.com/agentcapsule/recap');
    expect(recap).toContain('agentcapsule/recap');
    expect(recap).toContain('capsule-recap');
  }
});

test('both languages keep chat instructions separate from terminal examples',()=>{
  for(const [i,guide] of ['docs/USAGE.md','docs/USAGE.zh-CN.md'].entries()){
    const text=readFileSync(join(project,guide),'utf8');
    const chat=text.split(/^### (?:In a terminal|在终端里)$/m)[0];
    for(const name of ['Codex','Claude Code','DeepSeek Harness','Pi','Antigravity'])expect(chat).toContain(name);
    expect(chat).not.toMatch(/--[a-z]|`cap |`npm /);
    expect(text).not.toMatch(/\/cap\s|cap\.cmd setup --skills|cap\.cmd load --help/);
    expect(text).toContain(i===0?'**In Agent**':'**在 Agent 里**');
    for(const page of [pages[i],text]){
      expect(page).not.toMatch(/\*\*In chat\*\*|\*\*在聊天里\*\*/);
      expect(page).not.toMatch(/1\.3\.\d|source builds?|源码版|从当前分支构建|\.tgz/);
      expect(page).toContain('cap.cmd');
    }
    expect(Bun.markdown.html(pages[i])).toContain('href="'+guide+'"');
    const search=text.split(/^## (?:Find past chats|日常汇总与回查)$/m)[1].split(/^## /m)[0];
    expect(search).toContain('cap recall --local');
    expect(search).toContain('cap history "');
    expect(search).toContain('cap history --session');
    expect(text).toContain('cap recall --host workstation');
    for(const phrase of ['WorkBuddy','Safari','Finder','SSH','cap.cmd setup','cap.cmd doctor'])expect(text).toContain(phrase);
  }
});

test('every README and usage guide command parses and each flag belongs to that subcommand',()=>{
  const verify=cliContract(cli);
  const guides=['docs/USAGE.md','docs/USAGE.zh-CN.md'].map(name=>readFileSync(join(project,name),'utf8'));
  for(const page of [...pages,...guides,skill,historyGuide]){
    const commands=examples(page);
    expect(commands.length).toBeGreaterThan(5);
    for(const command of commands) verify(command);
  }
  for(const command of examples(offline))verify(command);
  const trial=(argv:string[])=>verify({line:1,argv,fenced:true});
  trial(['save','1','-t','deadbeef']);
  trial(['save','--tag','20261217']);
  expect(()=>trial(['commit','--ref','ready'])).toThrow('Unknown command');
  expect(()=>trial(['save','--attach','paper'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','-o','unrelated.capsule'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','-rn','2'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','-I','notes'])).toThrow('Flag outside command usage');
  expect(()=>trial(['load','--expected'])).toThrow('CLI parser rejected');
  expect(examples('Inline `env LANG=C agent-go inspect checkpoint` and `bun link agent-go`.').map(example => example.argv))
    .toEqual([['inspect', 'checkpoint']]);
  expect(examples('```sh\nagent-go save \\\n --ref first && agent-go fork first --ref next | jq .image\n```\nInline `agent-go load`.').map(item=>item.argv))
    .toEqual([['save','--ref','first'],['fork','first','--ref','next'],['load']]);
},30_000);

test('both README handoffs and the linked offline walkthrough run through the installed CLI',()=>{
  const temp=process.env.AGENT_GO_TEST_TMP;
  if(!temp)throw new Error('Use bun run test or the srt sandbox-test wrapper for the README execution test');
  const work=mkdtempSync(join(temp,'readme-docs-'));
  try{
    const global=join(work,'bun-global'), env={...process.env,HOME:join(work,'home'),CAPSULE_HOME:join(work,'home','.capsule'),BUN_INSTALL:global,PATH:join(global,'bin')+':'+process.env.PATH,TMPDIR:work};
    mkdirSync(env.HOME,{recursive:true});
    mkdirSync(join(global,'bin'),{recursive:true});
    const source=join(work,'checkout');mkdirSync(source);
    writeFileSync(join(source,'package.json'),readFileSync(join(project,'package.json')));
    for(const name of ['lib','src','examples'])cpSync(join(project,name),join(source,name),{recursive:true});
    symlinkSync(join(project,'node_modules'),join(source,'node_modules'),'dir');
    execFileSync(process.execPath,['link'],{cwd:source,env,stdio:'pipe'});
    const {version}=JSON.parse(readFileSync(join(source,'package.json'),'utf8'));
    for(const bin of ['cap','capsule']){
      expect(execFileSync(join(global,'bin',bin),['--version'],{cwd:work,env,encoding:'utf8'})).toBe(version+'\n');
    }
    expect(existsSync(join(global,'bin','agent-go'))).toBe(false);
    expect(existsSync(join(global,'bin','agenti'))).toBe(false);
    for(const page of pages){
      expect(page).toContain(walkthrough);
      const fixture=mkdtempSync(join(work,'desktop-'));
      const hosts={...env,CODEX_HOME:join(fixture,'codex'),DSH_HOME:join(fixture,'dsh'),CAPSULE_HOME:join(fixture,'capsule')};
      execFileSync(process.execPath,[join(source,'examples/quickstart/setup.ts'),fixture],{env:hosts});
      const pool=join(hosts.CODEX_HOME,'sessions','2025','01','01');
      mkdirSync(pool,{recursive:true});
      copyFileSync(join(fixture,'rollout.jsonl'),join(pool,'rollout-quickstart.jsonl'));
      const workspace=join(fixture,'project');
      const shell=spawnSync('/bin/sh',['-eu','-c',quickstart(page)],{cwd:workspace,env:hosts,encoding:'utf8',timeout:50_000});
      expect(shell.status,shell.stderr).toBe(0);
      expect(shell.stdout).toContain('Review the evidence');
      const inbox=join(hosts.DSH_HOME,'capsule-imports','pending'),jobs=readdirSync(inbox);
      expect(jobs).toHaveLength(1);
      expect(JSON.parse(readFileSync(join(inbox,jobs[0],'request.json'),'utf8'))).toMatchObject({workspace,cross:true});
      expect(readFileSync(join(inbox,jobs[0],'session.jsonl'),'utf8')).toContain('I will check the evidence first.');
      expect(readFileSync(join(workspace,'mentor-private.txt'),'utf8')).toContain('Private working notes');
    }
    const before=new Set(readdirSync(work));
    execFileSync('/bin/sh',['-eu','-c',quickstart(offline)],{cwd:source,env,stdio:'pipe',timeout:50_000});
    const additions=readdirSync(work).filter(f=>!before.has(f));
    expect(additions).toHaveLength(1);
    const base=join(work,additions[0]);
    expect(readFileSync(join(base,'restored/mentor-private.txt'),'utf8')).toContain('Private working notes');
    const recovered=JSON.parse(readFileSync(join(base,'pi/recovery.json'),'utf8'));
    expect(recovered.harness).toBe('pi');
    expect(readFileSync(join(base,'paper/draft.md'),'utf8')).toBe('# Field report\n\nThe original student manuscript.\n');
    expect(existsSync(join(base,'paper/AGENTS.md'))).toBe(true);
    expect(existsSync(join(base,'paper/mentor-private.txt'))).toBe(false);
    expect(readFileSync(join(base,'store/refs/experiment'),'utf8').trim()).not.toBe(readFileSync(join(base,'store/refs/checkpoint'),'utf8').trim());
  }finally{rmSync(work,{force:true,recursive:true});}
},120_000);
