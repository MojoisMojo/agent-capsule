const form = document.querySelector('.hub-command');
const command = document.querySelector('#clone-command');
const status = form.querySelector('output');
const button = form.querySelector('button');
const controls = form.elements;
function shellWord(value) {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}
function update() {
  const url = new URL('hub/' + controls.starter.value,
    location.protocol === 'file:' ? 'http://127.0.0.1:8000/' : location.href);
  const project = controls.project.value.trim();
  button.disabled = !project;
  command.textContent = project ? 'agent-go clone ' + shellWord(url.href) + ' --attach ' + shellWord(project) + ' --target ' + controls.target.value : '';
  status.textContent = '';
  for (const card of document.querySelectorAll('[data-starter]')) {
    card.classList.toggle('selected', card.dataset.starter === controls.starter.value);
  }
}
form.addEventListener('input', update);
form.addEventListener('submit', event => event.preventDefault());
button.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(command.textContent);
    status.textContent = 'Command copied.';
  } catch {
    const selection = window.getSelection();
    selection.selectAllChildren(command);
    status.textContent = 'Command selected. Use your system copy shortcut.';
  }
});
update();
