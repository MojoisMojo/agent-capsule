import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store, saveCapture, type Capture, type RecordValue } from '../src/index.ts';

test('effective view preserves semantic prompt-section and schema property order', () => {
  const root = mkdtempSync(join(tmpdir(), 'agenti-view-'));
  try {
    const workspace = join(root, 'workspace');
    mkdirSync(workspace);
    const capture: Capture = { harness: 'pi', harnessVersion: '1.5.2',
      native: `${JSON.stringify({ type: 'session', version: 3, id: 'fixture', cwd: workspace })}\n`,
      context: { messages: [{ role: 'system', content: '', sections: { zeta: 'First instruction', alpha: 'Second instruction' } }] },
      model: {}, notes: [] };
    const store = new Store(join(root, 'images'));
    const result = saveCapture(store, capture, { workspace, session: join(root, 'unused') });
    const image = store.image(result.image);
    const message = store.json<RecordValue>(image.view.messages[0]);
    expect(Object.keys(message.sections as RecordValue)).toEqual(['zeta', 'alpha']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
