import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureSessionSpool } from '../src/adapter.ts';
import { convertSessionRows } from '../src/convert-stream.ts';

for (const harness of ['pi', 'dsh'] as const) {
  test(`standalone ${harness} capture restores model-visible content without a source checkout`, () => {
    const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'projector-'));
    try {
      const session = join(root, 'session.jsonl');
      const rows = [...convertSessionRows(
        { effectiveSystem: 'Preserve terminology.' },
        [{ role: 'user', content: 'Keep the schema stable.', timestamp: 0 }, {
          role: 'assistant', content: [{ type: 'text', text: 'Schema preserved.' }],
          api: 'openai-completions', provider: 'fixture', model: 'fixture', stopReason: 'stop', timestamp: 1,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        }], {}, harness, root, 'standalone', [],
      )];
      const bytes = rows.map(row => JSON.stringify(row) + '\n').join('');
      writeFileSync(session, bytes);
      const spool = captureSessionSpool(harness, undefined, session);
      try {
        expect(spool.harnessVersion).toBe(harness === 'pi' ? '1.5.2' : '0.2.2-rc.3');
        expect(readFileSync(spool.nativePath, 'utf8')).toBe(bytes);
        const messages = readFileSync(spool.messagesPath, 'utf8').trimEnd().split('\n').map(line => JSON.parse(line));
        expect(messages.at(-1).content).toEqual([{ type: 'text', text: 'Schema preserved.' }]);
        expect(messages.some(message => message.role === 'user' && JSON.stringify(message.content).includes('Keep the schema stable.'))).toBe(true);
      } finally {
        rmSync(spool.directory, { recursive: true, force: true });
      }
      if (harness === 'pi') rows.pop();
      else rows[0].cwd = 'relative-directory';
      writeFileSync(session, rows.map(row => JSON.stringify(row) + '\n').join(''));
      expect(() => captureSessionSpool(harness, undefined, session)).toThrow();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
