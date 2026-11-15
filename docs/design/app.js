/* Agent Go product concepts. All state belongs to this browser document. */
const search = new URLSearchParams(location.search);
const exportScene = search.get('scene');
const chinese = search.get('lang') === 'zh';
const text = (english, chineseText) => chinese ? chineseText : english;
let nextInputId = 0;

function brand() {
  return '<span class="brand-symbol" aria-hidden="true">↗</span>Agent Go';
}

function phoneFrame(contents) {
  return `<div class="phone" aria-label="Phone product concept">
    <div class="phone-glass app-frame">
      <div class="phone-island" aria-hidden="true"></div>
      <div class="phone-status"><span>9:41</span><small aria-label="Cellular, Wi-Fi, battery">▮▮▮ · ▰</small></div>
      <div class="phone-app">${contents}</div>
      <div class="home-indicator" aria-hidden="true"></div>
    </div>
  </div>`;
}

function phoneHeader(label = 'Agent Go') {
  return `<div class="phone-header"><div class="app-brand">${label === 'Agent Go' ? brand() : label}</div><button class="phone-menu" data-action="phone-library" aria-label="Open session library">≡</button></div>`;
}

function phoneBottom(active = 'Sessions') {
  return `<div class="phone-bottom">${['Sessions', 'Devices', 'Activity'].map(item => `<span class="${item === active ? 'active' : ''}">${item}</span>`).join('')}</div>`;
}

function phoneLibrary() {
  return `${phoneHeader()}
    <div class="phone-eyebrow"><span class="status-dot"></span>${text('Available on this phone', '此手机可用')}</div>
    <h3 class="phone-title">${text('Your agents', '你的 Agent')}</h3>
    <p class="phone-description">${text('Pick up a session from its saved checkpoint.', '从已保存的检查点继续工作。')}</p>
    <div class="phone-card pale">
      <div class="phone-card-title"><span>${text('Paper review', '论文审阅')}</span><small>v14</small></div>
      <p>${text('Revise the evaluation section and preserve the project conventions.', '修改评估章节，并保留项目中的写作约定。')}</p>
      <div class="phone-meta"><span>DSH</span><span>${text('From laptop', '来自笔记本')}</span></div>
      <button class="phone-button" data-action="phone-resume">${text('Continue session', '继续会话')} ↗</button>
    </div>
    <div class="phone-timeline">
      <p><strong>${text('Context restored', '上下文已恢复')}</strong>${text('Conversation, instructions and memory', '历史对话、约定和记忆')}</p>
      <p><strong>${text('Workspace ready', '工作区已就绪')}</strong>${text('Project files and Git state', '项目文件与 Git 状态')}</p>
    </div>
    ${phoneBottom()}`;
}

function phoneConversation(harness = 'DSH') {
  return `${phoneHeader()}
    <div class="phone-eyebrow"><span class="status-dot"></span>${text('Restored on this phone', '已在此手机恢复')} · ${harness}</div>
    <h3 class="phone-title">${text('Paper review', '论文审阅')}</h3>
    <div class="phone-meta"><span>v14</span><span>${text('From laptop · Pi', '来自笔记本 · Pi')}</span></div>
    <div class="conversation">
      <div class="chat-user">${text('Continue revising the evaluation section. Keep the terminology we agreed on.', '继续修改评估章节，沿用我们已经确认的术语。')}</div>
      <div class="chat-agent"><strong>${text('Continuing from your checkpoint.', '从你的检查点继续。')}</strong><br>${text('I have the draft, project instructions and previous edits. I’ll start with the evaluation section.', '草稿、项目约定和之前的修改已经恢复。我先读取评估章节。')}</div>
      <div class="tool-line">✓ read · paper/evaluation.md</div>
      <div class="phone-card"><div class="phone-card-title">${text('Workspace restored', '工作区已恢复')}</div><p>paper/evaluation.md<br>AGENTS.md<br>memory/review-notes.md</p></div>
    </div>
    <div class="composer"><span>${text('Continue the conversation…', '继续对话…')}</span><span class="send-dot" aria-hidden="true">↑</span></div>`;
}

function phoneTransfer() {
  return `${phoneHeader()}
    <div class="phone-eyebrow">${text('Paper review', '论文审阅')} · v14</div>
    <h3 class="phone-title">${text('Move your agent', '迁移你的 Agent')}</h3>
    <p class="phone-description">${text('Choose where this checkpoint continues.', '选择继续使用此检查点的设备。')}</p>
    <div class="phone-card">
      <div class="phone-device-row"><div class="device-glyph" aria-hidden="true">▣</div><div class="device-detail"><strong>${text('This phone', '此手机')}</strong><small>${text('Local workspace', '本地工作区')}</small></div><span class="radio checked" aria-label="Selected"></span></div>
      <div class="phone-device-row"><div class="device-glyph" aria-hidden="true">▱</div><div class="device-detail"><strong>${text('Laptop', '笔记本电脑')}</strong><small>${text('Source checkpoint', '源检查点')}</small></div><span class="radio" aria-label="Not selected"></span></div>
    </div>
    <span class="phone-form-label">${text('Continue with', '目标 Harness')}</span>
    <div class="harness-options"><button class="harness-choice" data-action="select-harness">Pi</button><button class="harness-choice selected" data-action="select-harness">DSH</button></div>
    <p class="phone-small-note">${text('History and workspace travel together. Authentication uses this device’s settings.', '历史和工作区一同迁移，认证使用目标设备的配置。')}</p>
    <button class="phone-button" data-action="phone-load">${text('Load checkpoint', '加载检查点')} ↗</button>`;
}

function phoneCheckpoint() {
  return `${phoneHeader()}
    <div class="phone-eyebrow">${text('Paper review', '论文审阅')} · Pi</div>
    <h3 class="phone-title">${text('Save a checkpoint', '保存检查点')}</h3>
    <p class="phone-description">${text('Capture a completed turn and its workspace.', '捕获已完成的对话轮次及工作区。')}</p>
    <div class="phone-card pale"><div class="phone-card-title">${text('Ready to save', '可以保存')}<small>v14</small></div><p>${text('The session is idle. Persistent state has been flushed.', '会话空闲，持久化状态已写入磁盘。')}</p></div>
    <div class="phone-timeline">
      <p><strong>${text('Conversation', '历史对话')}</strong>${text('Messages and paired tool results', '消息及配对的工具结果')}</p>
      <p><strong>${text('Project resources', '项目资源')}</strong>${text('Instructions, skills and memory', '项目约定、技能和记忆')}</p>
      <p><strong>${text('Workspace', '工作区')}</strong>${text('Files, branch and staged changes', '文件、分支及暂存修改')}</p>
    </div>
    <button class="phone-button" data-action="phone-save">${text('Save checkpoint', '保存检查点')}</button>
    <p class="phone-small-note">${text('Capture runs locally with zero model calls.', '捕获为本地操作，模型调用次数为零。')}</p>`;
}

function sidebar(active = 'library') {
  return `<aside class="app-sidebar">
    <div class="app-brand">${brand()}</div>
    <p class="nav-label">${text('Workspace', '工作区')}</p>
    <button class="side-item ${active === 'library' ? 'selected' : ''}" aria-pressed="${active === 'library'}" data-action="app-library"><span class="side-icon" aria-hidden="true">▦</span>${text('Sessions', '会话')}</button>
    <button class="side-item ${active === 'branch' ? 'selected' : ''}" aria-pressed="${active === 'branch'}" data-action="app-branch"><span class="side-icon" aria-hidden="true">⑂</span>${text('Branches', '分支')}</button>
    <button class="side-item ${active === 'transfer' ? 'selected' : ''}" aria-pressed="${active === 'transfer'}" data-action="app-transfer"><span class="side-icon" aria-hidden="true">⇄</span>${text('Transfers', '迁移')}</button>
    <div class="sidebar-divider"></div>
    <p class="nav-label">${text('Devices', '设备')}</p>
    <div class="side-item"><span class="side-icon" aria-hidden="true">▱</span>${text('This laptop', '此笔记本')}</div>
    <div class="side-item"><span class="side-icon" aria-hidden="true">▯</span>${text('Phone', '手机')}</div>
    <div class="sidebar-bottom"><span class="status-dot"></span>${text('Local image store', '本地镜像库')}</div>
  </aside>`;
}

function libraryContent() {
  const rows = [
    { name: text('Paper review', '论文审阅'), path: 'paper-review', glyph: '▤', harness: 'Pi', checkpoint: 'v14', device: text('This laptop', '此笔记本'), action: true },
    { name: text('Repository cleanup', '仓库整理'), path: 'parser-utils', glyph: '⌘', harness: 'DSH', checkpoint: 'v8', device: text('This laptop', '此笔记本') },
  ];
  return `<div class="app-content">
    <div class="content-heading"><h3>${text('Your agents', '你的 Agent')}</h3><button class="small-btn primary" data-action="app-save">+ ${text('Save checkpoint', '保存检查点')}</button></div>
    <p class="subheading">${text('Continue a session, move it to another device, or start a new branch.', '继续会话，迁移到另一台设备，或派生一个新分支。')}</p>
    <div class="session-tabs"><span class="active">${text('All sessions', '全部会话')}</span><span>${text('On this device', '此设备')}</span><span>${text('Saved images', '已保存镜像')}</span></div>
    <table class="session-table"><thead><tr><th>${text('Session', '会话')}</th><th>Harness</th><th>${text('Checkpoint', '检查点')}</th><th>${text('Device', '设备')}</th><th></th></tr></thead><tbody>${rows.map(row => `<tr class="${row.action ? 'current' : ''}"><td><div class="session-name"><div class="session-glyph" aria-hidden="true">${row.glyph}</div><div><strong>${row.name}</strong><small>${row.path}</small></div></div></td><td><span class="harness-pill">${row.harness}</span></td><td>${row.checkpoint}</td><td class="muted">${row.device}</td><td>${row.action ? `<button class="small-btn" data-action="app-transfer">${text('Migrate', '迁移')} ↗</button>` : '<span class="muted">↗</span>'}</td></tr>`).join('')}</tbody></table>
    <div class="active-checkpoint"><div class="checkpoint-icon" aria-hidden="true">✓</div><div class="checkpoint-copy"><strong>${text('Paper review is ready to continue', '论文审阅已就绪')}</strong><span>${text('History · memory · workspace · Git state', '历史 · 记忆 · 工作区 · Git 状态')}</span></div><button class="small-btn" data-action="app-branch">${text('Open session', '打开会话')}</button></div>
  </div>`;
}

function branchContent() {
  const inputId = `branch-name-${++nextInputId}`;
  return `<div class="detail-layout">
    <div class="detail-conversation"><h3>${text('Paper review', '论文审阅')}</h3><p class="subheading">Pi · paper-review · ${text('Checkpoint', '检查点')} v14</p>
      <div class="detail-chat">${text('Revise the evaluation section using the terminology and conventions from this project.', '使用本项目已确认的术语和约定，修改评估章节。')}</div>
      <div class="detail-response"><strong>${text('The evaluation draft is saved.', '评估章节草稿已保存。')}</strong><br>${text('The comparison table is in', '对比表已写入')} <code>paper/evaluation.md</code>. ${text('The project instructions and review notes are included in this checkpoint.', '本次检查点包含项目约定和审阅笔记。')}</div>
      <div class="tool-line">✓ read · paper/evaluation.md<br>✓ edit · paper/evaluation.md</div>
      <div class="branch-graph"><span class="branch-node">v12</span>—<span class="branch-node">v13</span>—<span class="branch-node current">v14</span><span>↗</span><span class="branch-node">review-alt</span></div>
      <div class="composer"><span>${text('Continue the conversation…', '继续对话…')}</span><span class="send-dot" aria-hidden="true">↑</span></div>
    </div>
    <aside class="detail-inspector"><h4>${text('Checkpoint details', '检查点详情')}</h4><div class="inspector-row">${text('Native session', '原生会话')}<strong>Pi · JSONL v3</strong></div><div class="inspector-row">${text('Resources', '资源')}<strong>AGENTS.md · skills · memory</strong></div><div class="inspector-row">${text('Workspace', '工作区')}<strong>paper-review · Git main</strong></div>
      <div class="fork-panel"><h5>${text('Fork this agent', '派生此 Agent')}</h5><p>${text('Create an independent session from this checkpoint.', '从此检查点创建可独立演进的会话。')}</p><label class="nav-label" for="${inputId}">${text('Branch name', '分支名称')}</label><input class="branch-input" id="${inputId}" value="review-alt"><button class="small-btn primary" data-action="app-fork">${text('Create branch', '创建分支')} ↗</button></div>
    </aside>
  </div>`;
}

function phoneFork() {
  const inputId = `phone-branch-${++nextInputId}`;
  return `${phoneHeader()}
    <div class="phone-eyebrow">${text('Paper review', '论文审阅')} · Pi</div>
    <h3 class="phone-title">${text('Fork this agent', '派生此 Agent')}</h3>
    <p class="phone-description">${text('Try another approach from a saved checkpoint.', '从已保存的检查点尝试另一条思路。')}</p>
    <div class="phone-card pale"><div class="phone-card-title">${text('Source checkpoint', '源检查点')}<small>v14</small></div><p>${text('Conversation, project resources and workspace are included.', '包含历史对话、项目资源和工作区。')}</p></div>
    <label class="phone-form-label" for="${inputId}">${text('Branch name', '分支名称')}</label>
    <input class="branch-input" id="${inputId}" value="review-alt">
    <p class="phone-small-note">${text('The new session has its own identity and can evolve independently.', '新会话拥有独立身份，可以独立演进。')}</p>
    <button class="phone-button" data-action="phone-fork">${text('Create branch', '创建分支')} ↗</button>
    ${phoneBottom()}`;
}

function transferContent() {
  return `<div class="app-content"><div class="content-heading"><h3>${text('Move your agent', '迁移你的 Agent')}</h3><span class="harness-pill">paper-review · v14</span></div><p class="subheading">${text('Choose the destination and resume harness for this checkpoint.', '为此检查点选择目标设备和 Harness。')}</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:24px">
      <div><div class="phone-card"><div class="phone-device-row"><div class="device-glyph" aria-hidden="true">▱</div><div class="device-detail"><strong>${text('This laptop', '此笔记本')}</strong><small>${text('Source · Pi', '来源 · Pi')}</small></div></div><div class="phone-device-row"><div class="device-glyph" aria-hidden="true">▯</div><div class="device-detail"><strong>${text('Phone', '手机')}</strong><small>${text('Destination · local workspace', '目标 · 本地工作区')}</small></div><span class="radio checked"></span></div></div><span class="phone-form-label">${text('Continue with', '目标 Harness')}</span><div class="harness-options"><button class="harness-choice" data-action="select-harness">Pi</button><button class="harness-choice selected" data-action="select-harness">DSH</button></div></div>
      <div class="phone-card pale"><div class="phone-card-title">${text('Checkpoint contents', '检查点内容')}</div><div class="phone-timeline"><p><strong>${text('Conversation and tools', '历史与工具')}</strong>${text('Effective history with tool pairs', '有效历史与配对工具结果')}</p><p><strong>${text('Instructions and memory', '约定与记忆')}</strong>AGENTS.md · skills · memory</p><p><strong>${text('Workspace and Git state', '工作区与 Git 状态')}</strong>paper-review · main</p></div><button class="phone-button" data-action="app-load">${text('Load checkpoint', '加载检查点')} ↗</button></div>
    </div></div>`;
}

function laptopFrame(view = 'library') {
  const content = view === 'branch' ? branchContent() : view === 'transfer' ? transferContent() : libraryContent();
  return `<div class="laptop" aria-label="Laptop product concept"><div class="laptop-lid"><div class="laptop-camera" aria-hidden="true"></div><div class="laptop-screen app-frame"><div class="app">${sidebar(view)}<div class="app-main"><div class="app-topbar"><span class="breadcrumb">Agent Go <strong>/ ${text('Sessions', '会话')}</strong></span><span class="topbar-right"><span class="status-dot"></span>${text('This laptop', '此笔记本')}</span></div><div class="app-view">${content}</div><div class="app-footer"><span>${text('Images stored locally', '镜像保存在本地')}</span><span>${text('0 model calls during migration', '迁移期间模型调用为零')}</span></div></div></div></div><div class="laptop-chin">AGENT GO</div></div><div class="laptop-base" aria-hidden="true"></div></div>`;
}

function hero() {
  return `<section class="concept-section hero" id="overview" data-enter><div class="hero-wrap">
    ${exportScene ? `<div class="export-wordmark"><span class="wordmark">${brand()}</span><span class="concept-label">${text('Product concept', '产品概念设计')}</span></div>` : ''}
    <div class="hero-heading"><h1>${text('Agent migration.<br>From laptop to phone.', 'Agent 迁移。<br>从电脑，到手机。')}</h1><div><p>${text('Save the conversation and workspace.<br>Continue with Pi or DeepSeek Harness.', '保存对话与工作区。<br>使用 Pi 或 DeepSeek Harness 继续工作。')}</p><span class="hero-fact">${text('Local capture · 0 model calls', '本地捕获 · 0 次模型调用')}</span></div></div>
    <div class="device-scene">${laptopFrame()}<div class="transfer-link">Pi <span aria-hidden="true">↗</span> DSH · ${text('Checkpoint v14', '检查点 v14')}</div>${phoneFrame(phoneConversation())}</div>
  </div></section>`;
}

function section(id, title, description, content) {
  return `<section class="concept-section" id="${id}"><div class="section-heading"><h2>${title}</h2><p>${description}</p></div>${content}</section>`;
}

function libraryScene() {
  return section('library', text('A library of working agents', '保存可继续工作的 Agent'), text('Choose a checkpoint, inspect its project state, and move the session to another device.', '选择检查点，查看项目状态，并把会话迁移到另一台设备。'), `<div class="library-stage">${laptopFrame()}</div><div class="mobile-library">${phoneFrame(phoneLibrary())}</div>`);
}

function transferScene() {
  const steps = [
    { title: text('Save checkpoint', '保存检查点'), render: phoneCheckpoint },
    { title: text('Choose destination', '选择目标设备'), render: phoneTransfer },
    { title: text('Continue session', '继续会话'), render: phoneConversation },
  ];
  return section('transfer', text('The same work, another device', '换台设备，接着工作'), text('A completed turn becomes a checkpoint. Choose a device and harness, then continue with the restored workspace.', '将已完成的对话保存为检查点，选择设备与 Harness，在恢复的工作区中继续。'), `<div class="phone-flow">${steps.map((step, index) => `${index ? '<span class="flow-arrow" aria-hidden="true">→</span>' : ''}<div><span class="flow-step">${step.title}</span>${phoneFrame(step.render())}</div>`).join('')}</div>`);
}

function branchScene() {
  return section('branch', text('A new branch from a checkpoint', '从检查点派生新分支'), text('Try another approach with a new session identity. The source checkpoint remains available in the library.', '使用新的会话身份尝试另一条思路，源检查点继续保存在会话库中。'), `<div class="library-stage">${laptopFrame('branch')}</div><div class="mobile-library">${phoneFrame(phoneFork())}</div>`);
}

if (exportScene) {
  document.body.classList.add('export-page');
  document.body.dataset.export = exportScene;
}
if (chinese) document.documentElement.lang = 'zh-CN';
const root = document.getElementById('concepts');
root.innerHTML = exportScene === 'library' ? libraryScene()
  : exportScene === 'transfer' ? transferScene()
    : exportScene === 'branch' ? branchScene()
      : exportScene === 'phone' ? section('phone', text('Continue on your phone', '在手机上继续'), '', `<div class="single-phone">${phoneFrame(phoneConversation())}</div>`)
        : exportScene === 'hero' ? hero()
          : hero() + libraryScene() + transferScene() + branchScene();

document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (!control) return;
  const action = control.dataset.action;
  const app = control.closest('.app');
  const phone = control.closest('.phone-app');
  if (['app-library', 'app-branch', 'app-transfer'].includes(action)) {
    for (const item of app.querySelectorAll('.app-sidebar .side-item[data-action]')) {
      const selected = item.dataset.action === action;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-pressed', String(selected));
    }
  }
  if (action === 'select-harness') {
    for (const sibling of control.parentElement.children) sibling.classList.remove('selected');
    control.classList.add('selected');
  }
  if (action === 'phone-library') phone.innerHTML = phoneLibrary();
  if (action === 'phone-resume') phone.innerHTML = phoneConversation();
  if (action === 'phone-save') phone.innerHTML = phoneTransfer();
  if (action === 'phone-load') {
    const selectedHarness = phone.querySelector('.harness-choice.selected').textContent;
    phone.innerHTML = phoneConversation(selectedHarness);
  }
  if (action === 'app-library') app.querySelector('.app-view').innerHTML = libraryContent();
  if (action === 'app-branch') app.querySelector('.app-view').innerHTML = branchContent();
  if (action === 'app-transfer') app.querySelector('.app-view').innerHTML = transferContent();
  if (action === 'app-load') {
    const selectedHarness = app.querySelector('.harness-choice.selected').textContent;
    app.querySelector('.app-view').innerHTML = `<div class="app-content"><h3>${text('Checkpoint ready on phone', '手机检查点已就绪')}</h3><p class="subheading">${text('Paper review', '论文审阅')} · v14 · ${selectedHarness}</p><div class="active-checkpoint"><div class="checkpoint-icon">✓</div><div class="checkpoint-copy"><strong>${text('Continue from the restored workspace', '从恢复的工作区继续')}</strong><span>paper/evaluation.md · AGENTS.md · memory</span></div><button class="small-btn" data-action="app-library">${text('Open library', '打开会话库')}</button></div></div>`;
  }
  if (action === 'app-save') {
    control.textContent = text('Checkpoint saved ✓', '检查点已保存 ✓');
    control.disabled = true;
  }
  if (action === 'app-fork') {
    const name = app.querySelector('.branch-input').value.trim() || 'review-alt';
    const message = document.createElement('p');
    message.className = 'phone-status-message';
    message.textContent = text(`Branch ${name} created from v14.`, `已从 v14 创建分支 ${name}。`);
    control.closest('.fork-panel').append(message);
    control.disabled = true;
  }
  if (action === 'phone-fork') {
    const name = phone.querySelector('.branch-input').value.trim() || 'review-alt';
    const message = document.createElement('p');
    message.className = 'phone-status-message';
    message.textContent = text(`Branch ${name} created from v14.`, `已从 v14 创建分支 ${name}。`);
    control.insertAdjacentElement('afterend', message);
    control.disabled = true;
  }
});
