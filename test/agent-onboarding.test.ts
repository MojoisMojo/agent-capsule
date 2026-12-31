import {expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {companionSetupHint,unconfiguredSkillHosts} from '../src/onboarding-hint.ts';
import {Store} from '../src/store.ts';
import {ChatSelections} from '../src/chat-pull.ts';
import {chatCommand,chatHelp} from '../integrations/chat-command.ts';
import {retainHostIO} from '../integrations/host-io.ts';

const root=resolve(import.meta.dir,'..');
const read=(relativePath:string)=>readFileSync(join(root,relativePath),'utf8');

test('browser collection is discoverable from both homepages, the user guides and agent instructions',()=>{
  for(const [home,manual,heading,start] of [
    ['README.md','docs/USAGE.md','Import web chats','Start collection'],
    ['README.zh-CN.md','docs/USAGE.zh-CN.md','导入网页聊天','开始收集'],
  ]){
    const collect=read(home).split(/^### (?:Collect chats|聊天汇总)$/m)[1].split(/^## /m)[0];
    const anchor=heading.toLowerCase().replaceAll(' ','-');
    expect(decodeURI(Bun.markdown.html(collect))).toContain('href="'+manual+'#'+anchor+'"');
    const web=read(manual).split('## '+heading+'\n')[1].split(/^## /m)[0];
    expect(web).toContain(start);
    for(const phrase of ['ChatGPT','Gemini','DeepSeek','--harness deepseek','https://chat.deepseek.com/','cap recall --safari','Chromium','--web-range year','cap recall --harness chatgpt,gemini'])
      expect(web).toContain(phrase);
  }
  for(const file of ['INSTALL.md','skills/agent-capsule/recall/README.md']){
    const page=read(file);
    expect(page).toContain('recall --safari');
    expect(page).toContain('Chromium');
    expect(page).toContain('--web-range year');
  }
  const guide=read('skills/agent-capsule/recall/README.md');
  expect(guide).toContain('waiting-for-browser');
  expect(guide).toContain('Start collection');
  expect(guide).toContain('Allow JavaScript from Apple Events');
});

test('all skill and plugin entry points check local history before refreshing and let users select SSH hosts',()=>{
  const guide=read('skills/agent-capsule/recall/README.md');
  for(const dir of ['skills/codex','skills/claude','skills/antigravity','integrations/claude/skills/capsule','integrations/antigravity/skills/cap']){
    const skill=read(dir+'/SKILL.md');
    expect(skill).toContain('even from an earlier chat');
    expect(skill).toContain('history --status --json');
    expect(skill).toContain('monthly chat counts, titles');
    expect(skill).toContain('按月查会话数和标题');
    expect(skill).toContain('let the user choose SSH hosts');
    expect(skill).toContain('without a second setup prompt');
    expect(skill).not.toContain('--install-remote');
    expect(skill).toContain('Continue the original request after their reply');
    const standalone=read(dir+'/recall/README.md').replaceAll('\r\n','\n');
    expect(standalone).toEndWith(guide.replaceAll('\r\n','\n').replaceAll('`cap ','`~/.capsule/bin/cap '));
  }
  expect(guide).toContain('wait for the answer before collecting');
  expect(guide).toContain('Ask by default');
  expect(guide).toContain('1–5 SSH aliases');
  expect(guide).toMatch(/more than 5 SSH aliases.*ask.*all machines/);
  expect(guide).toContain('Show every alias');
  expect(guide).toContain('Newer versions are kept');
  expect(guide).toContain('without a second setup prompt');
  expect(read('integrations/plugin-skill.ts')).toContain('multi_select: true');
  expect(guide).toContain('temporary Markdown');
  expect(guide).toContain('Cancel or skip stops collection');
  expect(guide).toContain('`needsRecall` is false');
  expect(guide).toContain('Wait for consent before collecting');
  expect(guide).toContain('continue the original request');
  expect(guide).toContain('one source selection');
  expect(guide).toContain('web.chatgpt');
  expect(guide).toContain('web.gemini');
  expect(guide).toContain('web.deepseek');
  for(const label of ['系统设置','数据管理','导出所有历史对话','导出','下载'])
    expect(guide).toContain(label);
  expect(guide).toContain('webZipSources');
  expect(guide).toContain('recall import "deepseek.zip" --harness deepseek --json');
  expect(guide).toContain('without repeating the source selection or machine scan');
  expect(guide).toContain('recall import "export.zip" --harness chatgpt --json');
  expect(guide).toContain('recall import "takeout.zip" --harness gemini --json');
  expect(guide).toContain('After import or a skip, continue the original request');
  expect(guide).not.toContain('after extraction');
  expect(guide).toContain('--source ssh:ALIAS');
  expect(guide).toContain('history "literal phrase" --json');
  expect(guide).toContain('history --since 2026-03-01 --until 2026-04-01 -n 100 --json');
  expect(guide).toContain('`--offset` set to `nextOffset` until it is `null`');
  expect(guide).toContain('`count` is its message count');
  expect(guide).toContain('never zip, tar or script a custom archive');
  expect(guide).toContain('recall export --index --json');
  expect(guide).toContain('recall import FILE --json');
  expect(guide).toContain('请导入这个历史包');
  expect(guide).not.toContain('recall import "chats.hcapsule"');
  for(const phrase of ['browser.url','5 分钟','WorkBuddy','QwenWork','DuMate','profileIds','outside the workspace sandbox','recall --local --harness pi-roam --json','qoder,qodercli','only when explicitly selected'])
    expect(guide).toContain(phrase);
  for(const [client,permission] of [['antigravity','BypassSandbox: true'],['codex','require_escalated'],['claude','/sandbox']]){
    expect(read('skills/'+client+'/SKILL.md')).toContain(permission);
    expect(guide).not.toContain(permission);
  }
  expect(read('integrations/plugin-skill.ts')).toContain('In Pi or DSH request only the required host permissions');
  expect(guide).toContain('Never apply old numbers to a new list');
  expect(guide).not.toContain(' recall --json');
});

test('the agent selects a release before setup and checks the installed CLI for support',()=>{
  const guide=read('INSTALL.md');
  const choice=guide.split('## 2. Install the CLI')[0];
  expect(choice).toMatch(/no preference.*stable.*agent-capsule@latest.*--latest/i);
  expect(choice).toMatch(/explicit preview.*agent-capsule@next.*--next/i);
  expect(guide).toContain('cap --version --json');
  expect(guide).toContain('cap recall --help --all');
  const windows=guide.split('## Native Windows')[1].split('### Move a session')[0];
  expect(windows).toContain('agent-capsule@next');
  expect(windows).toContain('cap.cmd --version --json');
  expect(windows).toMatch(/cap\.cmd --help --all[\s\S]+cap\.cmd recall --help[\s\S]+cap\.cmd doctor --json/);
  const dsh=guide.split('### Manage the current DSH plugin')[1].split('## Updating Capsule')[0];
  for(const channel of ['latest','next'])expect(dsh).toContain('npm view agent-capsule@'+channel+' version');
});

test('the installation guide distinguishes model instructions from a Pi Roam panel',()=>{
  const guide=read('INSTALL.md');
  const agents=guide.split('### Other agents')[1].split('## 4.')[0];
  for(const phrase of ['Keep the relative paths','single-file','update the same location','custom files and symlinks','verify the active','pending reload'])
    expect(agents).toContain(phrase);
  expect(guide).toContain('The extension supplies model instructions');
  for(const phrase of ['piRoamPlugin','piRoamSkill','Home folder skills','@cap','cap setup --pi-roam --json',
    'Collect Pi Roam only when explicitly selected','This avoids running setup for unrelated clients'])
    expect(guide).toContain(phrase);
});

test('Windows setup keeps the npm launcher even when no Skill launcher was created',()=>{
  const steps=read('INSTALL.md').split('## Native Windows')[1].split('### Move a session')[0];
  expect(steps).toMatch(/`--prefix`.*Otherwise, run `npm\.cmd prefix -g`/);
  expect(steps).toContain("& '<prefix>\\cap.cmd'");
  expect(steps).toContain('cap.cmd setup --json\ncap.cmd doctor --json');
  expect(steps).toMatch(/`command`.*optional.*`integrations\.launcherPath`.*`false`/);
});

test('installation alone offers one chat prompt per category in each language',()=>{
  const report=read('INSTALL.md').split('## 5. Report back')[1].split('\n## ')[0];
  expect(report).toContain('skip the examples');
  expect(report).toContain('one per category');
  const categories=report.split('\n').filter(line=>line.startsWith('- **'));
  expect(categories).toHaveLength(3);
  for(const line of categories){
    const prompts=Array.from(line.matchAll(/“([^”]+)”/g),match=>match[1]);
    expect(prompts).toHaveLength(2);
    expect(prompts.some(prompt=>prompt.startsWith('用 cap '))).toBe(true);
    expect(prompts.some(prompt=>prompt.startsWith('Use cap '))).toBe(true);
  }
  const [handoff,pack,history]=categories;
  expect(handoff).toContain('Save or hand off a coding session');
  for(const field of ['installed: true','canReceive: true'])expect(handoff).toContain(field);
  expect(pack).toContain('Change computers or share a solution');
  expect(pack).toContain('text-only');
  expect(history).toContain('Collect and review chat history');
  for(const client of ['Codex','Claude Code','Antigravity','Pi','DSH'])expect(history).toContain(client);
  expect(report).toContain('without a leading `/cap`');
  expect(handoff).toContain('用 cap 列出这个项目最近的对话。');
  expect(handoff).toContain('Use cap to list recent chats in this project.');
  expect(history).toContain('用 cap 汇总这台电脑上的聊天。');
  expect(history).toContain('Use cap to collect chats on this computer.');
});

test('DSH installation guidance uses current-profile tools and gates live bundle replacement',()=>{
  const guide=read('INSTALL.md');
  const steps=guide.split('### Manage the current DSH plugin')[1].split('## Updating Capsule')[0];
  const calls=[...steps.matchAll(/`(\{"action":.*?\})`/g)].map(match=>JSON.parse(match[1]));
  expect(calls).toEqual([
    {action:'list_bundles',limit:100},
    {action:'install_bundle',target:'agent-capsule@VERSION',enabled:true},
    {action:'remove_bundle',target:'agent-capsule'},
  ]);
  expect(steps).toContain('nextOffset');
  expect(steps).toContain('Preserve disabled plugins');
  expect(steps).toContain('ask whether to update');
  expect(steps).toMatch(/already-installed[\s\S]+explicit approval for replacement[\s\S]+remove_bundle/);
  expect(steps).toContain('pendingBuilds');
  expect(steps).toContain('restart-required');
  expect(guide).toContain('cap setup --dsh-profile web --json`, then separately `cap doctor --json');
});

test('Claude Code marketplace and plugin bundle stay aligned with skills/claude',()=>{
  const marketplace=JSON.parse(read('.claude-plugin/marketplace.json'));
  expect(marketplace.name).toBe('agent-capsule');
  expect(Array.isArray(marketplace.plugins)).toBe(true);
  expect(marketplace.plugins).toHaveLength(1);
  expect(marketplace.plugins[0]).toMatchObject({
    name:'agent-capsule',
    source:'./integrations/claude',
  });

  const plugin=JSON.parse(read('integrations/claude/.claude-plugin/plugin.json'));
  expect(plugin).toMatchObject({
    name:'agent-capsule',
    displayName:'Agent Capsule',
    license:'MIT',
  });

  const baseSkill=read('skills/claude/SKILL.md');
  const pluginSkill=read('integrations/claude/skills/capsule/SKILL.md');
  const pluginCommand=read('integrations/claude/commands/cap.md');
  expect(pluginSkill).toBe(baseSkill);
  expect(pluginCommand).toBe(baseSkill.replace(/^name: capsule$/m,'name: cap').replace('(recall/README.md)','(../skills/capsule/recall/README.md)')+'\nRequest from this chat:\n\n$ARGUMENTS\n');
  expect(pluginSkill).not.toContain('{{CAP}}');
  expect(pluginCommand).not.toContain('{{CAP}}');
});

test('Antigravity plugin bundle declares only supported fields and matches skills/antigravity',()=>{
  const allowedKeys=new Set([
    'name','description','logo','suggestedPrompts','displayName','version','author','homepage','repository','disabled',
  ]);
  const manifest=JSON.parse(read('integrations/antigravity/plugin.json'));
  for(const key of Object.keys(manifest)){
    expect(allowedKeys.has(key)).toBe(true);
  }
  expect(manifest.name).toBe('agent-capsule');
  expect(Array.isArray(manifest.suggestedPrompts)).toBe(true);
  expect(manifest.suggestedPrompts.length).toBeGreaterThan(0);
  expect(manifest.suggestedPrompts.length).toBeLessThanOrEqual(3);
  expect(existsSync(join(root,'integrations/antigravity',manifest.logo))).toBe(true);

  const baseSkill=read('skills/antigravity/SKILL.md');
  const pluginSkill=read('integrations/antigravity/skills/cap/SKILL.md');
  expect(pluginSkill).toBe(baseSkill);
  expect(pluginSkill).not.toContain('{{CAP}}');
});

test('companionSetupHint reports detected skill hosts without Capsule skills and clears once configured',()=>{
  const scratch=mkdtempSync(join(tmpdir(),'capsule-onboarding-hint-'));
  const previous={
    HOME:process.env.HOME,
    CODEX_HOME:process.env.CODEX_HOME,
    CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,
    PATH:process.env.PATH,
  };
  try{
    const home=join(scratch,'home');
    const codexHome=join(scratch,'codex');
    const claudeHome=join(scratch,'claude');
    mkdirSync(home,{recursive:true});
    process.env.HOME=home;
    process.env.CODEX_HOME=codexHome;
    process.env.CLAUDE_CONFIG_DIR=claudeHome;
    process.env.PATH='';

    expect(unconfiguredSkillHosts()).toEqual([]);
    expect(companionSetupHint('en-US')).toBeUndefined();

    mkdirSync(join(codexHome,'sessions'),{recursive:true});
    mkdirSync(join(home,'.gemini','antigravity'),{recursive:true});
    expect(unconfiguredSkillHosts()).toEqual(['codex','antigravity']);
    expect(companionSetupHint('en-US')).toContain('Codex, Antigravity');
    expect(companionSetupHint('en-US')).toContain('/cap setup');
    expect(companionSetupHint('zh-CN')).toContain('Codex、Antigravity');
    expect(companionSetupHint('zh-CN')).toContain('/cap setup');

    mkdirSync(join(codexHome,'skills','capsule'),{recursive:true});
    writeFileSync(join(codexHome,'skills','capsule','SKILL.md'),'# Codex Capsule\n');
    mkdirSync(join(home,'.gemini','config','plugins','agent-capsule','skills','cap'),{recursive:true});
    writeFileSync(join(home,'.gemini','config','plugins','agent-capsule','skills','cap','SKILL.md'),'# Antigravity Capsule\n');

    expect(unconfiguredSkillHosts()).toEqual([]);
    expect(companionSetupHint('en-US')).toBeUndefined();
    expect(companionSetupHint('zh-CN')).toBeUndefined();
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(scratch,{recursive:true,force:true});
  }
});

test('skill recipes preserve the requested action and scope when selecting earlier sessions',()=>{
  const popups={
    'skills/codex/SKILL.md':'request_user_input',
    'skills/claude/SKILL.md':'AskUserQuestion',
    'skills/antigravity/SKILL.md':'ask_question',
  } as const;
  for(const [path,popup] of Object.entries(popups)){
    const text=read(path);
    expect(text).toMatch(/^description: .*回顾以前聊过什么/m);
    expect(text).toContain('CALLER_NO_HISTORY');
    expect(text).toContain('skip self-capture');
    expect(text).toContain('~/.capsule/bin/cap sessions --json');
    expect(text).toContain('“把昨天的对话接到 Codex” → `move`');
    expect(text).toContain('“上周怎么决定的” → `history`');
    expect(text).toContain('keep `move` and the requested `--to`');
    expect(text).toContain('`workspaceMissing` even on a `ready` row');
    expect(text).toContain('save <row> --json');
    expect(text).toContain('load <new-ref> --here --to');
    expect(text).toContain('`git` defaults at the Git root only');
    expect(text).toContain('`used` defaults in a repository subdirectory');
    expect(text).toContain('`--here` can apply Git changes');
    expect(text).toContain('save --from SOURCE_REF -w none -s none');
    expect(text).toContain('save --share -w none -s none --from IMAGE_ID');
    expect(text).toContain('export <saved.image> -o');
    expect(text).not.toMatch(/Capture preview|keep current project files untouched|retry with `-f`|save -t my-work/);
    expect(text).toContain('打包多个会话');
    expect(text).toContain('推到远程机器');
    expect(text).toContain('-rn 3');
    expect(text).toContain('1,3,5');
    expect(text).toContain('-I <path>');
    expect(text).toContain('-X <path>');
    expect(text).toContain('cap remote add');
    expect(text).toContain('cap push');
    expect(text).toContain('cap pull');
    expect(text).toContain('cap rm <name>');
    expect(text).toContain('cap update --check --json');
    expect(text).toContain('ask the user whether to update');
    expect(text).toContain('~/.capsule/bin/cap update --yes --expected VERSION`, then separately `~/.capsule/bin/cap doctor --json');
    expect(text).toContain('Update includes setup');
    expect(text).toContain('syncs integrations to the current CLI version');
    expect(text).toContain('minimumReleaseAge');
    expect(text).toContain('plugin_manager');
    expect(text).toContain('INSTALL.md#manage-the-current-dsh-plugin');
    expect(text).toContain('/dev/INSTALL.md#manage-the-current-dsh-plugin');
    expect(text).toContain('/dev/INSTALL.md#updating-capsule');
    expect(text).not.toMatch(/doctor --json` with the same launcher and channel flag/);
    expect(text).toContain('~/.capsule/bin/cap setup --json`, then separately `~/.capsule/bin/cap doctor --json');
    expect(text).toContain('更新 cap');
    expect(text).toContain('agent-capsule@next');
    expect(text).toContain('cap image rename');
    expect(text).toContain('--grep');
    expect(text).not.toMatch(/cap save -i|codex resume|claude --resume| && /);
    expect(text).toContain('Show the next matches in chat');
    expect(text).toContain('project sidebar in Codex or DSH');
    expect(text).toContain('in-chat `/resume`');
    expect(text).toContain('browser.url');
    expect(text).toContain('ENOENT');
    expect(text).toContain('始终允许');
    expect(text).toContain(path.includes('codex')?'require_escalated':path.includes('claude')?'/sandbox':'BypassSandbox: true');
    expect(text).toContain('verbatim original title');
    expect(text).toContain('Never quote internal rule phrases');
    expect(text).toContain('Desktop');
    expect(text).toContain(popup);
    expect(text).not.toContain('or has no earlier completed turn');
  }
  expect(read('skills/codex/SKILL.md')).toContain('request_user_input_async');
  expect(read('skills/antigravity/SKILL.md')).toContain('does not create a native session');
  expect(read('integrations/claude/skills/capsule/SKILL.md')).toBe(read('skills/claude/SKILL.md'));
  expect(read('integrations/antigravity/skills/cap/SKILL.md')).toBe(read('skills/antigravity/SKILL.md'));
  expect(read('integrations/claude/commands/cap.md')).toContain('AskUserQuestion');
  const installGuide=read('INSTALL.md');
  const windows=installGuide.split('## Route by Host')[0];
  expect(windows).toContain('npm.cmd install -g');
  expect(installGuide).toContain('Only report verified clients as ready');
  expect(installGuide).toContain('Installation alone never authorizes reading chats');
  expect(installGuide).toContain('cap history --status --json');
  expect(windows).toContain('cap.cmd history --status --json');
  expect(installGuide).toContain('Wait for the user\'s choice');
  expect(installGuide).toContain('Continue the original request without asking the user to repeat it');
  expect(installGuide).not.toContain('on this computer only');
  expect(installGuide).not.toMatch(/\/cap (history|recall|sessions)| && /);
  for(const phrase of ['browser.url','始终允许','require_escalated','BypassSandbox: true','/sandbox','DSH and Pi'])
    expect(installGuide).toContain(phrase);
  for(const [file,request] of [
    ['README.md','Use cap to look beyond our most recent chats'],
    ['README.zh-CN.md','使用 cap 尽可能回顾这一年来你所认识的我'],
  ]){
    const example=read(file).split(/^### /m).find(section=>section.includes(request));
    expect(example).toBeDefined();
    expect(example).not.toContain('> /cap\n');
    expect(example).not.toContain('/cap recall');
  }
  expect(windows).not.toMatch(/setup --skills|load --help|history-only/);
  expect(installGuide).toContain('check for updates or upgrade an existing installation');
  expect(installGuide).toContain('installed `agent-capsule/package.json`');
  expect(installGuide).toContain('agent-capsule@VERSION');
  expect(installGuide).toContain('cap setup --json`, then separately `cap doctor --json');
  expect(installGuide).toContain('ask whether to update');
  expect(installGuide).toContain('cap update --check --json');
});

test('/cap save in an empty chat lists candidate sessions and asks which session and mode to pack',async()=>{
  const scratch=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-empty-save-')));
  const previous={
    HOME:process.env.HOME,
    CODEX_HOME:process.env.CODEX_HOME,
    CAPSULE_HOME:process.env.CAPSULE_HOME,
    PI_CODING_AGENT_DIR:process.env.PI_CODING_AGENT_DIR,
    DSH_HOME:process.env.DSH_HOME,
    CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,
  };
  try{
    const home=join(scratch,'home'),project=join(scratch,'project');
    const codexHome=join(home,'.codex'),sessions=join(codexHome,'sessions','2025','01','01');
    mkdirSync(project,{recursive:true});
    writeFileSync(join(project,'AGENTS.md'),'# Test project\n');
    mkdirSync(sessions,{recursive:true});
    const ts='2025-01-01T00:00:00.000Z';
    writeFileSync(join(sessions,'rollout-demo.jsonl'),[
      {timestamp:ts,type:'session_meta',payload:{id:'11111111-2222-4333-8444-555555555555',timestamp:ts,cwd:project,originator:'codex_exec',cli_version:'0.135.0',source:'exec',thread_source:'user'}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_started'}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Fix login redirect'}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'user_message',message:'Fix login redirect',local_images:[]}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Done'}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_complete',last_agent_message:'Done'}},
    ].map(row=>JSON.stringify(row)).join('\n')+'\n');
    process.env.HOME=home;
    process.env.CODEX_HOME=codexHome;
    process.env.CAPSULE_HOME=join(home,'.capsule');
    process.env.PI_CODING_AGENT_DIR=join(home,'.pi','agent');
    process.env.DSH_HOME=join(home,'.dsh');
    process.env.CLAUDE_CONFIG_DIR=join(home,'.claude');

    const release=retainHostIO();
    const selections=new ChatSelections();
    try{
      const notices:string[]=[];
      const run=(text:string,harness:'pi'|'dsh'='dsh')=>chatCommand(text,{
        historyNotice:notice=>notices.push(notice),
        harness,
        id:'empty-chat',
        cwd:project,
        session:'',
        selections,
        help:'help',
        activeTools:async()=>[],
        capture:async()=>{throw new Error('EMPTY_SESSION: No completed conversation turn in this chat yet.');},
        activate:async()=>({accepted:true,text:''}),
      });
      for(const verb of ['commit','open','pack','switch','eject','recent','distill','share','audit-share']){
        await expect(run(verb)).rejects.toThrow('Unknown command /cap '+verb);
      }
      for(const host of ['pi','dsh'] as const){
        const receipt=await run('recall --local',host);
        const status=await run('history --status',host);
        expect(status).toContain('Local chats were collected today');
        for(const reply of [status,await run('recall --list-hosts',host),await run('history "no-such-phrase"',host)])
          expect(reply).not.toMatch(/\/cap |--[a-z]/);
        await expect(run('history --status --role user',host)).rejects.toThrow('without search terms');
        const directory=join(home,'.capsule','history');
        expect(receipt).toContain(directory);
        expect(receipt).toContain('ask about earlier chats');
        expect(receipt).not.toMatch(/\/cap |--[a-z]/);
        expect(receipt).not.toContain('Fix login redirect');
        expect(JSON.parse(notices.at(-1)!)).toMatchObject({directory,complete:1,partial:0,status:'complete'});
        expect(JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8')).sessions).toHaveLength(1);
        expect(JSON.parse(notices.at(-1)!).lookup.args).toEqual(['history','--json']);
        const lookup=await run('history "login redirect" --role user',host);
        expect(lookup).toContain('Fix login redirect');
        expect(lookup).not.toMatch(/\/cap |--[a-z]/);
        expect(lookup).not.toContain('Google Takeout');
        await expect(run('history --host other',host)).rejects.toThrow();
        await expect(run('recall --local --host other',host)).rejects.toThrow('Usage');
      }
      expect(notices).toHaveLength(2);
      for(const host of ['pi','dsh'] as const){
        const packed=await run('recall export --index',host);
        expect(packed).toContain('ask about earlier chats');
        expect(packed).toContain('agent on that device');
        expect(packed).not.toMatch(/\/cap |--[a-z]/);
        expect(notices.at(-1)).not.toContain('Google Takeout');
        expect(packed).toContain('Codex · 2025-01-01');
        expect(packed).not.toContain('Fix login redirect');
        expect(JSON.parse(notices.at(-1)!).lookup.args).toEqual(['history','--json']);
        expect(notices.at(-1)).not.toContain('Fix login redirect');
      }
      expect(notices).toHaveLength(4);
      writeFileSync(join(project,'my activity.json'),JSON.stringify([
        {header:'Gemini Apps',time:ts,title:'Prompted private question'},
      ]));
      for(const host of ['pi','dsh'] as const){
        const result=await run('recall import @"my activity.json" --harness gemini',host);
        expect(result).toContain('prompt-only');
        expect(JSON.parse(notices.at(-1)!)).toMatchObject({web:{gemini:{messages:1,undated:0}},lookup:{args:['history','--json']}});
        expect(notices.at(-1)).not.toMatch(/private question|my activity/);
        expect(await run('history "private question" --harness gemini --since 2025-01-01 --until 2026-01-01',host)).toContain('private question');
        await expect(run('recall import @"my activity.json" --harness chatgpt',host)).rejects.toThrow();
      }
      expect(notices).toHaveLength(6);
      for(const host of ['pi','dsh'] as const){
        const mixed=await run('recall --local --harness codex,workbuddy',host);
        expect(mixed).toContain('Codex');
        expect(mixed).not.toMatch(/\/cap |--[a-z]|unreadable/);
        await expect(run('recall --harness chatgpt --web-range invalid',host)).rejects.toThrow('range');
        await expect(run('recall --harness workbuddy --host laptop',host)).rejects.toThrow('coding client');
      }
      const reply=await run('save');
      expect(reply).toContain('/cap save <number> [-t <name>]');
      expect(reply).toContain('new session without completed turns');
      expect(reply).toContain('Fix login redirect');
      expect(reply).toContain('-w none|used|git|all');
      expect(selections.select('empty-chat','1')?.id).toBe('11111111-2222-4333-8444-555555555555');
      expect(await run('save 1')).toMatch(/Saved image project-\d{4}-\d{4}/);
      expect(await run('save 1 -t picked -w all')).toContain('Saved image picked');
      const store=new Store(join(home,'.capsule','store'));
      const source=store.image(store.resolve('picked'));
      expect(source.content).toEqual({chat:'full',paths:'keep',skills:'local'});
      for(const host of ['pi','dsh'] as const){
        const help=chatHelp(host);
        expect(help).toContain('coding and office chats');
        for(const flag of ['--web-range','--profile','agentsview','--pick-hosts']){
          expect(help).not.toContain(flag);
          expect(chatHelp(host,true)).toContain(flag);
        }
        for(const word of ['--from','--share','--chat','--skills','--paths','--workspace','--dir','/cap audit'])expect(help).toContain(word);
        expect(help).not.toMatch(/distill|audit-share|\/cap share/);
        expect(await run('save --from picked --share -c calls -s none -p keep -w none --turns 1 -t '+host+' -o '+host+'.capsule',host)).toContain('Saved image '+host);
        const child=store.image(store.resolve(host));
        expect(child.content).toEqual({chat:'calls',paths:'keep',skills:'none',turns:'1'});
        expect(child.derivedFrom).toBe(store.resolve('picked'));
        expect(child.resources).toBeUndefined();
        expect(await run('audit '+host+'.capsule',host)).toContain('"passed"');
        await expect(run('save 1 --from picked',host)).rejects.toThrow('live session');
      }
      expect(store.resolve('pi')).toBe(store.resolve('dsh'));
      const filename='~/picked session.capsule';
      expect(await run('export picked "../home/picked session.capsule"')).toContain(join(home,'picked session.capsule'));
      const inspected=await run('inspect picked');
      expect(JSON.parse(inspected).id).toBe(store.resolve('picked'));
      const archive='"../home/picked session.capsule"';
      expect(await run('inspect '+archive,'pi')).toBe(inspected);
      writeFileSync(join(project,'terms.txt'),'Fix login redirect\n');
      const audit=JSON.parse(await run('audit '+archive+' --deny-terms terms.txt'));
      expect(audit.counts['deny-term']).toBeGreaterThan(0);
      expect(JSON.parse(await run('diff picked pi'))).toMatchObject({from:store.resolve('picked'),to:store.resolve('pi')});
      expect(JSON.parse(await run('store gc --dry-run','pi')).dryRun).toBe(true);
      for(const invalid of ['inspect','audit picked pi','diff picked','store fsck'])
        await expect(run(invalid)).rejects.toThrow('/cap store gc');
      expect(await run('load "'+filename+'" pi --isolated-state -d recovered')).toContain('Restored');
      expect(readFileSync(join(project,'recovered','workspace','AGENTS.md'),'utf8')).toBe('# Test project\n');
      expect(await run('save 1 --tag deadbeef --ref deadbeef')).toContain('Saved image deadbeef');
      await expect(run('save 1 -t one --ref two')).rejects.toThrow('Conflicting');
      for(const text of ['save demo','save 1 demo'])await expect(run(text)).rejects.toThrow('Use -t <name>');
    }finally{release();}
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(scratch,{recursive:true,force:true});
  }
});

test('chatCommand saves a multi-session collection, exports, pushes and restores it in DSH and Pi',async()=>{
  const scratch=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-chat-mainline-')));
  const previous={
    HOME:process.env.HOME,
    CODEX_HOME:process.env.CODEX_HOME,
    CAPSULE_HOME:process.env.CAPSULE_HOME,
    PI_CODING_AGENT_DIR:process.env.PI_CODING_AGENT_DIR,
    DSH_HOME:process.env.DSH_HOME,
    CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,
  };
  try{
    const home=join(scratch,'home'),project=join(scratch,'project'),peer=join(scratch,'peer-store');
    const codexHome=join(home,'.codex'),sessions=join(codexHome,'sessions','2025','01','01');
    mkdirSync(project,{recursive:true});mkdirSync(sessions,{recursive:true});mkdirSync(peer,{recursive:true});
    writeFileSync(join(project,'AGENTS.md'),'# Project\n');
    const writeCodex=(file:string,id:string,ts:string,prompt:string)=>writeFileSync(join(sessions,file),[
      {timestamp:ts,type:'session_meta',payload:{id,timestamp:ts,cwd:project,originator:'codex_exec',cli_version:'0.135.0',source:'exec',thread_source:'user'}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_started'}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:prompt}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'user_message',message:prompt,local_images:[]}},
      {timestamp:ts,type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Done'}]}},
      {timestamp:ts,type:'event_msg',payload:{type:'task_complete',last_agent_message:'Done'}},
    ].map(row=>JSON.stringify(row)).join('\n')+'\n');
    writeCodex('rollout-a.jsonl','aaaaaaaa-1111-4111-8111-111111111111','2025-01-01T00:00:00.000Z','First task');
    writeCodex('rollout-b.jsonl','bbbbbbbb-2222-4222-8222-222222222222','2025-01-02T00:00:00.000Z','Second task');

    process.env.HOME=home;
    process.env.CODEX_HOME=codexHome;
    process.env.CAPSULE_HOME=join(home,'.capsule');
    process.env.PI_CODING_AGENT_DIR=join(home,'.pi','agent');
    process.env.DSH_HOME=join(home,'.dsh');
    process.env.CLAUDE_CONFIG_DIR=join(home,'.claude');

    const release=retainHostIO();
    const selections=new ChatSelections();
    try{
      const registrations:string[]=[];
      let rejectNextPair=false;
      const run=(text:string,harness:'pi'|'dsh'='dsh')=>chatCommand(text,{
        harness,id:'chat-1',cwd:project,session:'',selections,help:'help',
        activeTools:async()=>[],
        capture:async()=>{throw new Error('not used');},
        activate:async()=>{throw new Error('A collection must not switch the current chat');},
        registerDsh:harness==='dsh'?async({sessionId,workspace,session})=>{
          expect(existsSync(session)).toBe(true);
          if(rejectNextPair && registrations.length===3)throw new Error('registration refused');
          registrations.push(sessionId);
          return {sessionId,workspace,status:'registered',profile:'web'};
        }:undefined,
      });

      expect(await run(`remote add localpeer ${JSON.stringify(peer)}`)).toContain('Added remote localpeer');
      expect(await run('remote ls')).toContain('localpeer');
      expect(await run('save -rn 2 -o auto.capsule')).toMatch(/Saved 2 sessions in image project-\d{4}-\d{4}/);
      expect(existsSync(join(project,'auto.capsule'))).toBe(true);
      expect(await run('save -rn 2 -t batch -w none -s local')).toContain('Saved 2 sessions in image batch');
      expect(await run('export batch')).toContain(join(project,'batch.capsule'));
      expect(existsSync(join(project,'batch.capsule'))).toBe(true);
      expect(await run('push batch localpeer')).toContain('Pushed batch');
      await expect(run('push batch typo-target')).rejects.toThrow('Unknown target');
      expect(await run('image ls')).toContain('batch');
      const direct=await run('load batch');
      expect(new Set(registrations).size).toBe(2);
      for(const id of registrations)expect(direct).toContain(id);
      expect(direct.match(/✓ Ready/g)).toHaveLength(2);
      expect((await run('load batch --isolated-state -d isolated')).match(/isolated restore/g)).toHaveLength(2);
      expect(existsSync(join(project,'isolated','members','2','recovery.json'))).toBe(true);
      expect(registrations).toHaveLength(2);
      expect(await run('image rename batch renamed-batch')).toBe('Renamed local image batch -> renamed-batch');
      expect(await run('image rm renamed-batch')).toBe('Removed local image renamed-batch');
      const pi=await run('load batch.capsule','pi');
      expect(pi).toContain('1/2');
      expect(pi).toContain('2/2');
      const piRoot=join(home,'.pi','agent','sessions');
      const imported=readdirSync(piRoot,{recursive:true,encoding:'utf8'}).filter(name=>name.endsWith('.jsonl'));
      expect(imported).toHaveLength(2);
      const transcripts=imported.map(name=>readFileSync(join(piRoot,name),'utf8')).join('\n');
      for(const prompt of ['First task','Second task'])expect(transcripts).toContain(prompt);
      const attached=join(scratch,'attached');
      mkdirSync(attached);
      const receipt=await run('load batch.capsule --attach ../attached','pi');
      expect(receipt.match(/attached to existing project/g)).toHaveLength(1);
      expect(readFileSync(join(attached,'AGENTS.md'),'utf8')).toBe('# Project\n');
      rejectNextPair=true;
      await expect(run('load batch.capsule')).rejects.toThrow('Collection member 2 failed (1 restored): registration refused');
      expect(await run('remote rm localpeer')).toBe('Removed remote localpeer');
    }finally{release();}
  }finally{
    for(const [key,value] of Object.entries(previous)){
      if(value===undefined)delete process.env[key];
      else process.env[key]=value;
    }
    rmSync(scratch,{recursive:true,force:true});
  }
});
