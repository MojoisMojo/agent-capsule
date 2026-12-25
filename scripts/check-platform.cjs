// npm invokes this before the platform's shims exist.
if (process.platform === 'win32') {
  console.warn('Native Windows supports cap setup --skills, cap sessions, cap recall and cap history with Node 22.13+. For other workflows use WSL2.');
  if (parseInt(process.versions.node,10)<22 || /^22\.(?:\d|1[0-2])\./.test(process.versions.node))process.exitCode=1;
}
