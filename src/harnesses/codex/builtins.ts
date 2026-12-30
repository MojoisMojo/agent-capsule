// Reserved rollout tool names. Desktop serializes both unqualified names and
// qualified tool namespaces. MCP registrations keep their full identity.
export const codexBuiltinNames = [
  'exec_command','shell','shell_command','apply_patch','exec','write_stdin','view_image',
  'update_plan','get_goal','create_goal','update_goal','request_user_input','request_user_input_async',
  'tool_search','web_search','js','js_repl','js_reset','list_agents','spawn_agent','followup_task','send_message','wait','wait_agent','sleep',
];
const builtins=new Set(codexBuiltinNames);

export function codexBuiltinName(name:string):string|undefined {
  if(builtins.has(name))return name;
  const match=/^(functions|collaboration|clock|mcp__node_repl|mcp__cua_repl)\.([a-z_]+)$/.exec(name);
  return match && builtins.has(match[2]) ? match[2] : undefined;
}
