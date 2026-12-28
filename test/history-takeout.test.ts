import {afterEach,beforeEach,expect,test} from 'bun:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {importHistory} from '../src/history/transfer.ts';
import {searchHistory} from '../src/history/search.ts';

let root:string,home:string,file:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'takeout-'));
  home=join(root,'private');file=join(root,'MyActivity.html');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));

function card(text:string,heading='Gemini Apps'){
  return '<div class="outer-cell"><div class="header-cell"><p>'+heading+'<br></p></div>'+
    '<div class="content-cell mdl-typography--text-right">PRIVATE</div>'+
    '<div class="content-cell">'+text+'</div>'+
    '<div class="content-cell mdl-typography--caption">PRIVATE</div></div>';
}
const wrap=(cards:string)=>'<html><head><title>My Activity History</title></head><body>'+cards+'</body></html>';
const date='Jan 2, 2025, 3:04:05 PM UTC';
const read=()=>importHistory(file,false,home);

test('Takeout activity keeps dated pairs separate, ignores unrelated product cards and drops active markup',async()=>{
  const long='字'.repeat(25000);
  writeFileSync(file,wrap(
    card('Prompted&nbsp;What &amp; why?<br>'+long+'<br>'+date+
      '<br><p>Use <a href="missing">the link</a></p><pre>  one\n  two</pre>'+
      '<script>PRIVATE</script><style>PRIVATE</style><span hidden>PRIVATE</span><img src="missing">')+
    card('Prompted next<br>Jan 3, 2025, 12:04:05 AM GMT+08:00<br>')+
    card('Prompted PRIVATE<br>'+date+'<br>PRIVATE','Search')+card('Visited PRIVATE<br>'+date)));
  expect(await read()).toMatchObject({imported:2,skipped:1,messages:3,partial:2});
  const [match]=searchHistory(['What & why'],{role:'user',harness:'gemini'},home).items;
  expect(match).toMatchObject({gaps:['single-turn'],time:'2025-01-02T15:04:05.000Z'});
  expect(searchHistory([],{session:match.id},home).items.map(m=>m.timeBasis)).toEqual(['activity','activity']);
  expect(searchHistory([],{session:match.id},home).items.map(m=>m.role)).toEqual(['user','assistant']);
  expect(searchHistory(['the link'],{},home).items[0].text).toContain('  one\n  two');
  expect(searchHistory(['next'],{},home).items[0]).toMatchObject({gaps:['prompt-only'],time:'2025-01-02T16:04:05.000Z'});
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
  expect(await read()).toMatchObject({duplicates:2,imported:0});
});

test('recognized Chinese activity and numeric zones never depend on the local calendar',async()=>{
  writeFileSync(file,wrap(card('提示词：继续<br>2025年1月1日 上午12:30:00 GMT+8<br><p>好的</p>','Gemini 应用')));
  expect(await read()).toMatchObject({imported:1,messages:2});
  const [hit]=searchHistory(['好的'],{role:'assistant',until:'2025-01-01'},home).items;
  expect(hit.time).toBe('2024-12-31T16:30:00.000Z');
});

test('ambiguous boundaries, unknown time zones, invalid dates and truncated documents publish nothing',async()=>{
  const good=card('Prompted hello<br>'+date+'<br>answer');
  for(const html of [wrap(good).slice(0,-7),wrap(card('Prompted no date<br>text')),
    wrap(card('Prompted example<br>'+date+'<br>'+date+'<br>text')),
    wrap(card('Prompted example<br>Feb 31, 2025, 3:04:05 PM UTC<br>text')),
    wrap(card('Prompted example<br>Feb 20, 2025, 3:04:05 PM CST<br>text'))]){
    writeFileSync(file,html);
    await expect(read()).rejects.toThrow('MyActivity.html');
  }
  writeFileSync(file,wrap(good));
  expect(await read()).toMatchObject({imported:1,duplicates:0});
});
