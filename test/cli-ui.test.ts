import {auditText,transferText,gcText} from '../src/cli/render.ts';
import {expect,test} from 'bun:test';
import {stripVTControlCharacters as plain} from 'node:util';
import {clip,displayText,width} from '../src/cli-ui.ts';
import {renderMainHelp,commandHelp} from '../src/cli/help.ts';
import {sessionsText} from '../src/cli-sessions.ts';
import {imagesText} from '../src/cli-images.ts';
import {welcomeText} from '../src/cli/welcome.ts';

function fits(text:string,columns:number){
  for(const line of text.split('\n'))expect(width(plain(line)),line).toBeLessThanOrEqual(columns);
}

test('clip keeps complete graphemes and accounts for the ellipsis',()=>{
  expect(displayText('a\u200Db\u202Ec')).toBe('a b c');
  for(const glyph of ['中','📦','👩‍💻','👩🏽‍💻','🏳️‍🌈','👨‍👩‍👦','a\u0301','🇨🇦']){
    expect(displayText(glyph)).toBe(glyph);
    const budget=width(glyph)+1;
    expect(clip(glyph+'123',budget)).toBe(glyph+'…');
    expect(clip(glyph+'123',budget-1)).toBe('…');
    expect(clip(glyph+'123',0)).toBe('');
  }
});

test('the overview, command pages and welcome card use the same widths with or without color',()=>{
  for(const columns of [40,60,80,100,140]){
    for(const all of [false,true]){
      const page=renderMainHelp({columns,all,color:true});
      expect(page).toContain('\x1b');
      expect(plain(page)).toBe(renderMainHelp({columns,all}));
      fits(page,columns);
      expect(plain(commandHelp('save',all,columns,true))).toBe(commandHelp('save',all,columns));
    }
    const card=welcomeText({clients:['Codex','Pi'],scanComplete:true,
      latest:{harness:'codex',title:'终端测试'.repeat(30)+'\n\x1b[2K'}},{columns,color:true});
    fits(card,columns);
    expect(card).not.toContain('\x1b[2K');
  }
});

test('welcome and help put daily recall before advanced browser and host options',()=>{
  const card=welcomeText({clients:[],latest:undefined,scanComplete:true});
  for(const text of [card,renderMainHelp()]){
    expect(text).toContain('cap recall');
    expect(text).toContain('cap history "cache"');
  }
  const basic=commandHelp('recall'),full=commandHelp('recall',true);
  for(const needle of ['office chats','all local accounts','--index','SSH','5 minutes'])expect(basic).toContain(needle);
  for(const needle of ['diagnose-web','agentsview','--web','--profile','--pick-hosts','--list-id']){
    expect(basic).not.toContain(needle);
    expect(full).toContain(needle);
  }
});

test('session columns align across scripts, and narrowing never clips a selector or renumbers a skipped row',()=>{
  const base={session:'example',nativeCwd:'.',completedAtMs:Date.now(),harness:'codex' as const};
  const rows=[
    {...base,id:'abcdef10',workspace:'中文📦',title:'first',skipped:'busy'},
    {...base,id:'abcdef11',workspace:'sample',title:'second 项目'.repeat(20)},
  ];
  const options={all:true,total:2,truncated:false,scanLimited:false};
  const text=sessionsText(rows,options);
  expect(text).not.toContain('\x1b');
  const [header,one,two]=text.split('\n');
  expect(width(one.split('first')[0])).toBe(header.indexOf('SUMMARY'));
  expect(width(two.split('second')[0])).toBe(header.indexOf('SUMMARY'));
  for(const columns of [40,60,80,100]){
    const rendered=sessionsText(rows,options,{columns,color:true});
    fits(rendered,columns);
    expect(plain(rendered)).toContain('abcdef11');
    expect(plain(rendered)).toContain('skipped');
    expect(plain(rendered)).toContain('cap save 2 -t <name>');
  }
});

test('empty session searches report a bounded scan without claiming the entire history was searched',()=>{
  const candidates=Array.from({length:500},(_,index)=>({
    session:'example',nativeCwd:'.',workspace:'.',completedAtMs:0,harness:'codex' as const,id:String(index),
  }));
  for(const all of [false,true]){
    const options={all,candidates,total:0,truncated:true,scanLimited:true};
    const result=sessionsText([],options);
    expect(result).toContain('500 sessions checked');
    expect(result).toContain('Older sessions may be missing');
    expect(result).toContain('--harness');
    const narrow=sessionsText([],options,{columns:40});
    fits(narrow,40);
    expect(narrow.replace(/\s+/g,' ')).toBe(result);
    const complete=sessionsText([],{all,total:0,truncated:false,scanLimited:false});
    expect(complete).toBe(all?'No recent main sessions found across workspaces.':'No recent main sessions found in this workspace.');
    const tty=sessionsText([],{all,total:0,truncated:false,scanLimited:false},{columns:40});
    fits(tty,40);
    expect(tty.replace(/\s+/g,' ')).toContain(all?'Finish a conversation':'look in other projects');
    expect(narrow).not.toContain('cap sessions -a');
  }
});

test('image sizes are right aligned and share binary units with progress',()=>{
  const rows=['中文','sample'].map((name,i)=>({name,image:'abc123',updatedAtMs:Date.now(),size:i?2048:32}));
  const text=imagesText(rows);
  const [header,one,two]=text.split('\n');
  expect(width(one.split('abc123')[0])).toBe(header.indexOf('IMAGE'));
  expect(width(one.split(' B')[0])+2).toBe(width(two.split(' KiB')[0])+4);
  expect(two).toContain('2.0 KiB');
  fits(imagesText(rows,{columns:40,color:true}),40);
});

test('summaries omit URL auth and queries, preserve totals and distinguish deferred sweeps',()=>{
  const view={columns:80},image='b'.repeat(64);
  const receipt={image,transferredBytes:2048,transferredObjects:2,reachableObjects:4};
  const text=transferText(receipt,view,'pull','https://viewer@registry.invalid/team?sample=hidden','copy','custom store');
  expect(text).toContain('https://registry.invalid/team');
  expect(text).not.toMatch(/viewer|hidden/);
  expect(text).toContain("cap load copy --store 'custom store'");
  const audit=auditText({image,passed:false,scannedObjects:12,scannedFiles:10,counts:{sample:1001},
    findings:[{rule:'sample',plane:'workspace',object:image,path:'中文\x1b[2K'}]},view);
  expect(audit).toContain('Showing 1 of 1001');
  expect(audit).not.toContain('\x1b');
  const gc=gcText({dryRun:true,reachableObjects:42,orphanObjects:0,orphanBytes:0,sealBytes:0,
    expiredIncoming:0,activeUploads:1,objectSweepDeferred:true},view);
  expect(gc).toContain('Would remove');
  expect(gc).toContain('Object sweep deferred');
});

test('picker matches normalized words across fields without dangling narrow separators',async()=>{
  const {pickerOptions}=await import('../src/cli-selection.ts');
  const row={session:'fixture',workspace:'paper',nativeCwd:'.',completedAtMs:1,harness:'claude' as const,
    title:'Résumé',firstMessage:'Write draft',id:'abcdef12'};
  for(let columns=40;columns<=50;columns++){
    const {filter,choices}=pickerOptions([row],columns);
    expect(filter(' ＣＬＡＵＤＥ  abc draft résumé paper ',choices[0])).toBe(true);
    expect(filter('draft missing',choices[0])).toBe(false);
    expect(choices[0].label).not.toMatch(/·\s*$/);
  }
});

test('picker supports @<harness> exact and alias filters without treating h: as harness syntax',async()=>{
  const {pickerOptions}=await import('../src/cli-selection.ts');
  const rows=[
    {session:'s1',workspace:'paper',nativeCwd:'.',completedAtMs:3,harness:'codex' as const,title:'Release draft',firstMessage:'Release draft',id:'1111aaaa'},
    {session:'s2',workspace:'paper',nativeCwd:'.',completedAtMs:2,harness:'claude' as const,title:'Discuss codex draft',firstMessage:'Discuss codex draft',id:'2222bbbb'},
    {session:'s3',workspace:'paper',nativeCwd:'.',completedAtMs:1,harness:'antigravity' as const,title:'Plan UI',firstMessage:'Plan UI',id:'3333cccc'},
  ];
  const {filter,choices}=pickerOptions(rows,100);
  expect(filter('@codex',choices[0])).toBe(true);
  expect(filter('@codex',choices[1])).toBe(false);
  expect(filter('@claude-code draft',choices[1])).toBe(true);
  expect(filter('@claude-code draft',choices[0])).toBe(false);
  expect(filter('@ag',choices[2])).toBe(true);
  expect(filter('@ag',choices[0])).toBe(false);
  expect(filter('@co',choices[0])).toBe(true);
  expect(filter('@co',choices[1])).toBe(false);
  expect(filter('@codex draft',choices[0])).toBe(true);
  expect(filter('h:codex',choices[0])).toBe(false);
});
