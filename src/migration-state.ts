import type {Harness, Json, RecordValue} from './types.ts';

export const MIGRATION_STATE_TYPE = 'agent-go/migration-state/v1';
export interface MigrationTodo {content: string; status: 'pending' | 'in_progress' | 'completed'}
export interface MigrationState {version: 1; todos: MigrationTodo[] | null}

function todoList(value: Json): MigrationTodo[] {
  if (!Array.isArray(value)) throw new Error('Migration todo state must be an array');
  const seen = new Set<string>();
  return value.map(item => {
    const todo = item as RecordValue;
    if (!todo || typeof todo !== 'object' || typeof todo.content !== 'string' || !todo.content.trim()
      || !['pending','in_progress','completed'].includes(String(todo.status)) || seen.has(todo.content)) {
      throw new Error('Invalid migration todo state');
    }
    seen.add(todo.content);
    return {content:todo.content, status:todo.status as MigrationTodo['status']};
  });
}

/** The selected prompt view already excludes abandoned Claude branches. Commit
 * a legacy TodoWrite snapshot only after its matching successful result. */
export function claudeTodoState(messages: Iterable<RecordValue>): MigrationState {
  const state: MigrationState = {version:1,todos:null};
  const pending = new Map<string,Json>();
  for (const message of messages) {
    if (message.role==='assistant' && Array.isArray(message.content)) {
      for (const block of message.content as RecordValue[]) {
        if (block.type==='toolCall' && block.name==='TodoWrite' && typeof block.id==='string') {
          pending.set(block.id,(block.arguments as RecordValue).todos);
        }
      }
    } else if (message.role==='toolResult' && typeof message.toolCallId==='string' && pending.has(message.toolCallId)) {
      if (!message.isError) state.todos=todoList(pending.get(message.toolCallId)!);
      pending.delete(message.toolCallId);
    }
  }
  return state;
}

/** Keep only current state bodies. Branch traversal retains identifier metadata. */
export function foldMigrationState(rows: () => Iterable<RecordValue>, harness: Harness, leafId?: string): MigrationState {
  const state: MigrationState = {version:1, todos:null};
  if (harness === 'codex') return state;
  if (harness === 'dsh') {
    for (const row of rows()) {
      if (row.type === 'turn/start') state.todos = null;
      if (row.type === 'todo/write') state.todos = todoList((row.data as RecordValue).todos);
    }
    return state;
  }
  const parents = new Map<string,string|null>();
  let last: string | undefined;
  for (const row of rows()) if (typeof row.id === 'string' && row.type !== 'session') {
    parents.set(row.id, typeof row.parentId === 'string' ? row.parentId : null);
    last = row.id;
  }
  const selected = new Set<string>();
  let current = leafId ?? last;
  while (current) {
    if (selected.has(current)) throw new Error('Migration state branch contains a parent cycle');
    selected.add(current);
    current = parents.get(current) ?? undefined;
  }
  for (const row of rows()) if (row.type === 'custom' && row.customType === MIGRATION_STATE_TYPE && selected.has(String(row.id))) {
    const value = row.data as RecordValue;
    if (value?.version !== 1) throw new Error('Unsupported migration state version');
    state.todos = value.todos === null ? null : todoList(value.todos);
  }
  return state;
}
