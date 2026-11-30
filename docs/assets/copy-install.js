const button = document.getElementById('copy-install');
const prompt = document.getElementById('install-prompt');
const status = document.getElementById('copy-status');

if (button && prompt && status) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt.textContent.trim());
      status.textContent = 'Copied. Paste the prompt into your agent.';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(prompt);
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = 'Prompt selected. Press Ctrl+C or Command+C to copy.';
    }
  });
}
