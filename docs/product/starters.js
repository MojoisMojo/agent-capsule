const form = document.querySelector('.hub-command');
const command = document.querySelector('#clone-command');
const status = form.querySelector('output');
const button = form.querySelector('#copy-main');
const controls = form.elements;

function shellWord(value) {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

function buildOpenCommand(starter, project, target) {
  const base = location.protocol === 'file:' ? 'http://127.0.0.1:8000/' : location.href;
  const url = new URL('hub/' + starter + '.capsule', base);
  return 'cap open ' + shellWord(url.href) + ' --attach ' + shellWord(project) + ' --to ' + target;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Command copied to clipboard.';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(command);
    status.textContent = 'Command selected. Use your system copy shortcut.';
  }
}

function update() {
  const project = controls.project.value.trim();
  const target = controls.target.value;
  button.disabled = !project;
  command.textContent = project ? buildOpenCommand(controls.starter.value, project, target) : '';
  status.textContent = '';
  for (const card of document.querySelectorAll('[data-starter]')) {
    const active = card.dataset.starter === controls.starter.value;
    card.classList.toggle('selected', active);
    const cardCode = card.querySelector('.card-cmd');
    if (cardCode && project) {
      cardCode.textContent = 'cap open hub/' + card.dataset.starter + '.capsule --attach ' + shellWord(project) + ' --to ' + target;
    }
  }
}

form.addEventListener('input', update);
form.addEventListener('submit', event => event.preventDefault());
button.addEventListener('click', () => copyText(command.textContent));

for (const card of document.querySelectorAll('[data-starter]')) {
  const copyBtn = card.querySelector('.card-copy');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      controls.starter.value = card.dataset.starter;
      update();
      if (command.textContent) copyText(command.textContent);
    });
  }
}

update();
