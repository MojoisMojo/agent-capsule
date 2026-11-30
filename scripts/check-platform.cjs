// npm's Windows shims cannot start the POSIX launcher. Surface the remedy
// during installation as well as on direct invocation of the JavaScript CLI.
if (process.platform === 'win32') {
  console.error('Agent Capsule runs inside WSL2 on Windows. Open a WSL2 Linux terminal and install it there. Windows 用户请在 WSL2 的 Linux 终端中安装并运行 Capsule。');
  process.exit(1);
}
