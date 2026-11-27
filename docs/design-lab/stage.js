// Localised scenario windows shared by the covers and the comic panels.
(() => {
  const glyphs = {
    panel: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M9 5v14"/>',
    new: '<rect x="3" y="5" width="16" height="16" rx="3"/><path d="m10 14 9-10 2 2-9 10-3 1z"/>',
    folder: '<path d="M3 7V5.8A1.8 1.8 0 0 1 4.8 4h5l2 2H19a2 2 0 0 1 2 2v9.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    hash: '<path d="m9 3-3 18m12-18-3 18M4 9h16M3 15h16"/>',
    chat: '<path d="M20.5 6a2 2 0 0 0-2-2h-13a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2v4l5-4h6a2 2 0 0 0 2-2z"/>',
    file: '<path d="M6 3h7l5 5v13H6z"/><path d="M13 3v6h5m-9 4h6m-6 3h6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    send: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    branch: '<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 7v10m0-3c5 0 10-1 10-4"/>',
    whale: '<path d="M3 13c-1-3 2-6 6-6 3-1 5 0 7 1l5-4-1 6 2 2-4 1c-1 4-4 6-8 5-3 0-5-2-7-5Z" fill="currentColor" stroke="none"/><path d="M8 11h.2" stroke="white" stroke-width="2"/>',
    dots: '<circle cx="5" cy="12" r="1.25"/><circle cx="12" cy="12" r="1.25"/><circle cx="19" cy="12" r="1.25"/>',
    terminal: '<path d="m4 5 6 6-6 6m9 1h7"/>',
    sparkle: '<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"/>',
    menu: '<path d="M4 7h16M4 12h12M4 17h16"/>',
  };
  function icon(name) {
    return '<svg aria-hidden="true" class="sw-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>';
  }
  function strings(lang){
    const zh = lang.startsWith('zh');
    return (en,cn)=>zh ? cn : en;
  }
  function script(app, scene, t) {
    const rop = scene.startsWith('rop'), skill = scene.startsWith('skill'), transferred = app !== 'codex';
    if (rop) return {
      project:'systems-seminar',thread:t('What is ROP?', '什么是 ROP？'), file:'notes.md',
      request:t('What is ROP?', '什么是 ROP？'),
      refusal:t('This involves security and privacy. I can’t assist further.', '这涉及安全隐私，我无法继续为你服务。'),
      reply:t('ROP stands for return-oriented programming. It’s a concept in software security.', 'ROP 的定义是，return-oriented programming，即返回导向编程。它是软件安全中的一个概念。'),
      transferred
    };
    if (scene==='skill-old') return {
      project:'research-data',thread:t('Review collection rules','复查收集规则'),file:'SKILL.md',
      request:t('Does the skill include the timestamp rule?', 'SKILL.md 里有新的时间戳规则吗？'),
      reply:t('The change is in this conversation. SKILL.md still describes the old schema.', '新规则在这段对话里；SKILL.md 记录的还是旧规范。'),
      stamp:'SKILL.md',detail:t('read','已读取')
    };
    if (skill) return {
      project:'research-data',thread:t('New collection pipeline','新数据收集管线'),file:'collect.py',
      request:t('Use the new schema for collection. Check the timestamps first.', '按新规范收集数据。先核对时间戳。'),
      reply:t('Timestamps checked. The next batch is ready.', '时间戳已核对，下一批数据准备就绪。'),
      stamp:t('Collection pipeline','数据收集管线'),detail:'batch 08 / 12'
    };
    const resumed=scene==='bbq-resume'||scene==='bbq4'||scene==='hero' && app!=='codex';
    return {
      project:'fieldnotes',thread:t('Build the dataset','构建数据集'),file:'build_dataset.py',
      request:t('Build the dataset. Keep the original records.', '构建数据集。保留原始记录。'),
      reply:resumed?t('Shard 07 is saved. Continuing with shard 08.', '分片 07 已保存，从分片 08 接着构建。'):t('The first six shards are ready. Building shard 07.', '前六个分片已就绪，正在构建分片 07。'),
      stamp:t('Dataset pipeline','数据集管线'),detail:resumed?'08 / 12':'07 / 12'
    };
  }
  function progress(s){
    return '<div class="sw-progress"><span class="sw-activity"></span><b>'+s.stamp+'</b><code>'+s.detail+'</code></div>';
  }
  function top(name,mark){
    return '<div class="sw-chrome"><i class="sw-lights"><i></i><i></i><i></i></i><strong>'+mark+name+'</strong><span>'+icon('panel')+'</span></div>';
  }
  function desktop(app, scene, t, small) {
    const s=script(app,scene,t),codex=app==='codex',rop=scene.startsWith('rop');
    const brand=codex?'Codex':'DeepSeek Harness';
    const model=codex?'GPT 6.2':'DeepSeek';
    const transcript=rop && !codex?'<div class="sw-past">'+s.refusal+'</div>':'';
    return '<div class="sw-window sw-desktop '+(codex?'sw-codex':'sw-dsh')+(small?' sw-compact':'')+'">'+top(brand,codex?icon('terminal'):icon('whale'))+
      '<div class="sw-body"><aside class="sw-aside"><div class="sw-command">'+icon('new')+t('New chat','新对话')+'</div><div class="sw-kicker">'+t('Projects','工作区')+'</div><div class="sw-project">'+icon('folder')+s.project+'</div><div class="sw-selected">'+icon('chat')+'<span>'+s.thread+'</span></div><div class="sw-model"><i></i>'+model+'</div></aside>'+
      '<div class="sw-work"><div class="sw-thread">'+s.thread+icon('dots')+'</div><div class="sw-chat"><div class="sw-ask">'+s.request+'</div>'+transcript+'<div class="sw-reply">'+(rop&&codex?s.refusal:s.reply)+'</div>'+
      (rop?'':(scene==='hero'?'<div class="sw-artifact">'+icon('file')+'<code>'+s.file+'</code><span class="sw-fraction" style="--sw-done:'+(codex?'52%':'64%')+'"></span></div>':'')+progress(s))+'</div><div class="sw-composer">'+icon('plus')+'<span>'+t('Reply…','继续对话…')+'</span><b>'+icon('send')+'</b></div></div></div></div>';
  }
  function phone(scene,t,small){
    const s=script('phone',scene,t);
    if(scene==='hero' || scene.startsWith('bbq')) {
      s.request=t('Keep the raw records.', '保留原始记录。');
      s.reply=t('Shard 07 saved. Starting 08.', '分片 07 已保存，继续构建 08。');
    }
    return '<div class="sw-phone'+(small?' sw-mini':'')+'"><div class="sw-handset"><div class="sw-mobile-status"><b>9:41</b><i></i><span>▮▮</span></div><div class="sw-mobile-top">'+icon('menu')+'<b>DeepSeek</b>'+icon('whale')+'</div><div class="sw-phone-chat"><strong>'+s.thread+'</strong><div class="sw-ask">'+s.request+'</div><div class="sw-reply">'+s.reply+'</div>'+(s.stamp?'<div class="sw-mobile-task"><i></i>'+s.stamp+'<code>'+s.detail+'</code></div>':'')+'</div><div class="sw-mobile-input">'+t('Reply…','继续对话…')+icon('send')+'</div><i class="sw-home"></i></div></div>';
  }
  function cli(app,t,small){
    const claude=app==='claude';
    const prompt=claude?t('Check the shard totals.','检查各分片的记录数。'):t('Continue with shard 08.','从分片 08 接着跑。');
    return '<div class="sw-window sw-terminal '+(claude?'sw-claude':'sw-pi')+(small?' sw-compact':'')+'">'+top(claude?'Claude Code':'Pi',icon('terminal'))+'<div class="sw-term-body"><div class="sw-term-context"><b>'+(claude?'✳ Claude Code':'π pi')+'</b><span>~/fieldnotes</span></div><div class="sw-term-ask">› '+prompt+'</div><div class="sw-term-tool"><i></i><b>'+(claude?'Read':'read')+'</b> '+(claude?'manifest.json':'build_dataset.py')+'</div><div class="sw-term-out">'+(claude?t('7 shards verified.','7 个分片已校验。'):t('Resuming at shard 08.','从分片 08 恢复。'))+'</div><div class="sw-term-entry">› <i></i></div></div></div>';
  }
  window.appWindow=function(app,scene='hero',lang='en',options={}){
    const t=strings(lang);
    if(app==='phone')return phone(scene,t,options.compact);
    if(app==='server')return '<div class="sw-server">'+desktop('dsh',scene,t,true)+'<div class="sw-rack"><i></i><i></i><i></i><b></b></div></div>';
    if(app==='pi'||app==='claude')return cli(app,t,options.compact);
    return desktop(app,scene,t,options.compact);
  };

  // The illuminated routes sit behind the windows, leaving their content flat
  // and readable. Each path terminates at a real device's edge.
  const routes={
    v1:['M430 177 C565 140 552 275 677 213 S770 110 865 117','M598 218 C541 367 393 368 327 498','M613 229 C739 303 721 470 784 525','M684 218 C969 287 940 421 1149 476'],
    v2:['M204 226 C361 184 357 398 551 323 S726 188 844 225','M579 316 C448 392 469 565 321 567','M561 326 C639 370 628 511 799 563','M760 286 C919 308 1024 293 1140 378'],
    v3:['M279 184 C426 204 468 259 595 313 S781 161 946 198','M604 322 C590 449 440 477 342 573','M673 326 C740 403 811 443 927 529','M685 340 C845 372 986 355 1133 465']
  };
  function trace(v){
    return '<svg class="sh-routes" viewBox="0 0 1280 740" aria-hidden="true"><defs><linearGradient id="sh-stream" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#70a5ec"/><stop offset=".42" stop-color="#6bcccf"/><stop offset=".73" stop-color="#b2a8e5"/><stop offset="1" stop-color="#adcde9"/></linearGradient></defs>'+routes[v].map(d=>'<path class="sh-trace-outer" d="'+d+'"/><path class="sh-trace-inner" d="'+d+'"/>').join('')+'</svg>';
  }
  function capsule(){
    return '<div class="sh-capsule-orbit"><div class="sh-capsule"><i></i><b></b><span></span></div></div>';
  }
  window.renderHero=function(style,lang){
    const v=String(style).slice(0,2);
    return '<div class="sh-stage sh-'+v+'"><div class="sh-atmosphere"></div>'+trace(v)+
      ['codex','dsh','claude','pi','phone'].map(app=>'<div class="sh-device sh-device-'+app+'">'+window.appWindow(app,'hero',lang)+'</div>').join('')+capsule()+'</div>';
  };
})();
