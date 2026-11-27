// Scene order and dialogue are shared by all three art directions.
(() => {
  const lines = {
    bbq: [
      [
        ['friend', '小姚，走去吃烧烤啦？', 'Yao, we’re getting barbecue. Coming?'],
      ],
      [
        ['yao', '你……你……你们要不先去吧！我这个 Pipeline 还没跑完呢！我电脑关不上啊！', 'Y-you guys go ahead! My pipeline’s still running. I can’t close my laptop!'],
      ],
      [
        ['friend', '诶，你可以用 Agent Capsule 让它去服务器或者手机上跑呀！', 'Hey, Agent Capsule can move it to the server. Or you can take it along on your phone!'],
        ['yao', '？', '?', 'aside'],
      ],
      [],
    ],
    rop: [
      [
        ['du', '这个模型也变得太 Defensive 了！', 'This model got way too defensive!', 'thought'],
      ],
      [
        ['yao', '小杜，你怎么还在用 Codex 呀，它变得笨死了！', 'Du, you’re still using Codex? It’s gotten so dense!'],
        ['du', '我也想换成更好用的大肥鲸，但是我的对话都在这里面，我训练它好久的！', 'I’d love to switch to the big blue whale. But all my chats are here. It took ages to teach it how I work!'],
      ],
      [
        ['yao', '用 Agent Capsule 呀！它会带着你所有的对话去任意一个别的 Harness，你花了很多心血的训练都还在呢！', 'Use Agent Capsule! Take your whole conversation to another harness. It remembers everything you’ve worked so hard to teach it.'],
        ['yao', 'Go!', 'Go!', 'call'],
      ],
    ],
    skill: [
      [
        ['zou', '小杜老师，这个管线我还是不会搭，您能不能再讲讲呀？', 'Du, I’m still stuck setting up this pipeline. Could you walk me through it again?'],
      ],
      [
        ['du', '上次不是给你发了 skill 了吗，应该用那个就可以了。', 'Remember the skill I sent you? That should walk you through it.'],
        ['zou', '之前的 skill 好像只写了怎么处理旧的管线任务，新的管线任务还没有，我也不会……', 'I think it only covers the old pipeline. This new job isn’t in there, and I don’t know how to…'],
      ],
      [
        ['du', '要是我的这些对话能够自动变成一个 skill 就好了，但是之前试过几个自动 skill 的工具，总结得都好差啊。', 'I wish I could turn these conversations into a skill. The tools I tried kept summarizing away the good bits.', 'thought'],
      ],
      [
        ['yao', '用 Capsule 打包下这个 agent 给小邹就可以了，它能把历史的 skill 和你的所有新的对话都打包在一起，是个动态版本的 skill 呢！', 'Just pack your agent into a Capsule for Zou! Your original skill goes in with everything you’ve taught it since. It’s a skill that grows with you!'],
      ],
    ],
  };

  function balloons(speech, lang) {
    return speech.map(([person, zh, en, type = 'speech'], i) => {
      const text = lang === 'zh' ? zh : en;
      const weight = text.length > (lang === 'zh' ? 39 : 82) ? ' long' : '';
      return '<p class="cm-balloon ' + type + weight + ' voice-' + person +
        ' speaker-' + i + '"><span>' + text + '</span></p>';
    }).join('');
  }

  const devices = {
    bbq1: ['dsh', 'bbq-running'],
    rop1: ['codex', 'rop-refusal'],
    rop3: ['dsh', 'rop-definition'],
    skill1: ['dsh', 'skill-new'],
    skill3: ['dsh', 'skill-old'],
  };

  function device(app, scene, lang, extra = '') {
    return '<div class="cm-device device-' + app + ' ' + extra + '">' +
      window.appWindow(app, scene, lang, { compact: true }) + '</div>';
  }

  function glass() {
    return '<i class="cm-glass" aria-hidden="true"></i>';
  }

  function transfer(lang) {
    return '<div class="cm-transfer">' +
      '<svg viewBox="0 0 400 240" preserveAspectRatio="none" aria-hidden="true" class="cm-trails">' +
        '<path d="M21 175 C99 160 50 16 217 28"/><path d="M21 175 C113 129 146 210 310 178"/></svg>' +
      '<div class="cm-cloud" aria-hidden="true"></div>' +
      device('server', 'bbq-resume', lang) + device('phone', 'bbq-resume', lang) +
      glass() + '</div>';
  }

  const descriptions = {
    bbq: {
      en: ['Three labmates lean in to invite Yao out while she watches her dataset build.',
        'Yao looks longingly back at them; the pipeline is still going.',
        'A labmate points out a way to take the session along. Yao’s eyes widen.',
        'The same checkpoint appears on the cloud server and Yao’s phone.'],
      zh: ['三个实验室伙伴探身邀请正在构建数据集的小姚。', '小姚回头摆手，望着队友，急得流汗。', '伙伴出主意让小姚把会话带走，小姚睁大眼睛。', '同一任务从电脑接力到云服务器和小姚的手机。'],
    },
    rop: {
      en: ['Du holds his head as Codex declines a question about return-oriented programming.',
        'Yao teases Du; he turns to her with tears in his eyes.',
        'Yao points to the conversation, now open in DeepSeek Harness.'],
      zh: ['Codex 拒答概念问题，小杜抱住了头。', '小姚打趣小杜，小杜含泪回头。', '小姚一指，DSH 接上了先前的历史对话。'],
    },
    skill: {
      en: ['Zou blushes as he asks Du for help with a data collection pipeline.',
        'Du remembers the skill, but Zou explains that the new task is missing.',
        'Du considers the lessons still tucked away in his conversations.',
        'Yao helps Du pass a pearlescent capsule into Zou’s waiting hands.'],
      zh: ['小邹红着脸请小杜指点数据收集管线。', '小杜提到旧技能，小邹解释里面缺少新任务。', '小杜盯着自己的电脑，想到历史对话里的经验。', '小姚帮小杜把技能与对话一起交到小邹手里。'],
    },
  };

  window.renderComic = function renderComic(style, scene, lang) {
    const cast = style === 'v3' ? 'cast/pastel/' : 'cast/';
    const panels = lines[scene].map((speech, i) => {
      const key = scene + (i + 1);
      let ui = devices[key] ? device(...devices[key], lang) : '';
      if (key === 'bbq4') ui = transfer(lang);
      const alternate = descriptions[scene][lang][i];
      const isReaction = line => line[3] === 'aside' || line[3] === 'call';
      return '<article class="cm-cell cm-' + key + (ui ? ' cm-equipped' : '') + '" lang="' + lang + '">' +
        '<div class="cm-dialogue">' + balloons(speech.filter(line => !isReaction(line)), lang) + '</div>' +
        '<div class="cm-moment">' +
          '<img class="cm-art" src="' + cast + key + '.webp" alt="' + alternate + '">' + ui + balloons(speech.filter(isReaction), lang) +
        '</div></article>';
    }).join('');
    return '<section class="cm-strip cm-' + style + ' cm-story-' + scene + ' cm-count-' +
      lines[scene].length + '" lang="' + lang + '">' + panels + '</section>';
  };
})();
