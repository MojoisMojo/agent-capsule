import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten';

// Input is data on stdin. The caller starts this worker inside srt with no model credentials.
const { records, script } = await Bun.stdin.json();
const engine = await getQuickJS();
const source = `const records = JSON.parse(${JSON.stringify(JSON.stringify(records))}); JSON.stringify((${script}))`;
const result = engine.evalCode(source, {
  shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 2000), memoryLimitBytes: 64 * 1024 * 1024,
});
process.stdout.write(result === undefined ? 'null' : result as string);
