// Read coordinator options without copying credentials into sandboxed workers.
export function benchmarkOption(name: string): string | undefined {
  return process.env['CAPSULE_' + name] ?? process.env['AGENT_GO_' + name];
}
