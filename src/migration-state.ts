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

/** Join native task receipts to the effective branch by tool ID. A visible
 * successful result is required before native task state can change. */
export function claudeTodoState(messages:Iterable<RecordValue>, native?:()=>Iterable<RecordValue>):MigrationState {
  const state:MigrationState={version:1,todos:null};
  const receipts=new Map<string,RecordValue>();
  if(native)for(const row of native()){
    const result=row.toolUseResult as RecordValue|undefined;
    const msg=row.message as RecordValue|undefined;
    if(row.type!=='user'||row.isSidechain||!result||typeof result!=='object'||(!result.task&&!result.taskId)||!Array.isArray(msg?.content))continue;
    const blocks=msg.content as RecordValue[];
    if(blocks.length===1 && blocks[0].type==='tool_result' && typeof blocks[0].tool_use_id==='string' && !blocks[0].is_error)
      receipts.set(blocks[0].tool_use_id,result);
  }
  const tasks=new Map<string,MigrationTodo>();
  const pending=new Map<string,{name:string;args:RecordValue}>();
  let taskList=false;
  for(const message of messages){
    if(message.role==='assistant' && Array.isArray(message.content)){
      for(const block of message.content as RecordValue[]) {
        if(block.type==='toolCall' && typeof block.id==='string' && typeof block.name==='string' &&
            ['TodoWrite','TaskCreate','TaskUpdate'].includes(block.name))
          pending.set(block.id,{name:block.name,args:block.arguments as RecordValue});
      }
    }else if(message.role==='toolResult' && typeof message.toolCallId==='string'){
      const id=message.toolCallId, call=pending.get(id);
      pending.delete(id);
      if(!call || message.isError)continue;
      const result=receipts.get(id);
      if(call.name==='TodoWrite'){
        state.todos=todoList(call.args.todos);taskList=false;
      }else if(call.name==='TaskCreate'){
        const task=result?.task as RecordValue|undefined;
        if(task && typeof task.id==='string' && typeof task.subject==='string' && task.subject===call.args.subject){
          tasks.set(task.id,{content:task.subject,status:'pending'});taskList=true;
        }
      }else if(result?.success===true && typeof result.taskId==='string' && result.taskId===call.args.taskId){
        const current=tasks.get(result.taskId);
        if(!current || !Array.isArray(result.updatedFields))continue;
        if(result.updatedFields.includes('subject') && typeof call.args.subject==='string')current.content=call.args.subject;
        const change=result.statusChange as RecordValue|undefined;
        if(result.updatedFields.includes('status') && change?.to===call.args.status){
          if(change?.to==='deleted')tasks.delete(result.taskId);
          else if(change && ['pending','in_progress','completed'].includes(String(change.to)))current.status=change.to as MigrationTodo['status'];
        }
        taskList=true;
      }
    }
  }
  if(taskList)state.todos=[...tasks].map(([id,task])=>({content:'#'+id+' '+task.content,status:task.status}));
  return state;
}

/** Keep only current state bodies. Branch traversal retains identifier metadata. */
export function foldMigrationState(rows: () => Iterable<RecordValue>, harness: Harness, leafId?: string): MigrationState {
  const state: MigrationState = {version:1, todos:null};
  if (harness !== 'pi' && harness !== 'dsh') return state;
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
