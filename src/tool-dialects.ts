import {t3Provider} from './harnesses/t3code/target.ts';
import {harnessDialects} from './harnesses/tool-catalog.ts';
import {requireReceiver} from './harnesses/catalog.ts';
import {codexShellTrace} from './harnesses/codex/shell-trace.ts';
import {omittedShellBody} from './process-status.ts';
import {relocateBuiltinPaths,type ToolPathBindings} from './migration/tools/paths.ts';
import {CODEX_PATCH_PROGRAM,parseCodexPatch} from './harnesses/codex/patch.ts';
import {isAbsolute, resolve} from 'node:path';
import {scrubJson} from './paths.ts';
import {PI_EDIT_PROGRAM} from './tool-dialects-edit.ts';
import {DSH_EDIT_PROGRAM} from './tool-dialects-dsh-edit.ts';
import {DSH_BUILTIN_SIGNATURES} from './tool-dialects-catalog.ts';
import type {Harness, Json, RecordValue} from './types.ts';

export type BuiltinCategory = 'semantic' | 'stateful' | 'unmappable' | 'custom';
export interface BuiltinCallMapping {
  source: Harness;
  target: Harness;
  sourceName: string;
  operation: string;
  category: BuiltinCategory;
  calls: {name: string; args: RecordValue}[];
  audit: string[];
  visibleText?: string;
  result: {kind: string; path?: string; offset?: number; limit?: number};
}
export interface BuiltinOptions extends ToolPathBindings {
  cwd?: string;
  availableTargetTools?: readonly string[];
}
export interface BuiltinResultMetadata {details?: Json; meta?: Json}
export interface BuiltinResultTranslation {content: Json[]; audit: string[]; isError?: boolean}

export const BUILTIN_TOOL_MAP = [
  {pi: 'read', dsh: 'read', contract: 'path ↔ file_path; 1-based offset and positive line limit'},
  {pi: 'write', dsh: 'write', contract: 'path ↔ file_path; complete UTF-8 content'},
  {pi: 'edit', dsh: 'bash', contract: 'Pi simultaneous/fuzzy edits use a portable Node transaction'},
  {pi: 'bash', dsh: 'edit', contract: 'DSH literal/replace-all edits use a portable Node transaction'},
  {pi: 'bash', dsh: 'bash', contract: 'seconds ↔ milliseconds; explicit cwd becomes quoted cd'},
  {pi: 'grep', dsh: 'grep', contract: 'glob ↔ include; source result and clipping facts remain visible'},
  {pi: 'find', dsh: 'glob', contract: 'glob discovery; ignore, ordering and cap policies are audited'},
  {pi: 'bash', dsh: 'todo_write', contract: 'task state folds into target-visible context'},
] as const;

export function defaultBuiltinTools(harness:Harness):readonly string[]{return harnessDialects[harness].defaults;}
export function builtinSourceNames(harness:Harness):readonly string[]{return harnessDialects[harness].names;}

/** Schema structure, excluding descriptions and value-specific display constraints. */
function builtinFieldShape(input:unknown):unknown {
  if(!object(input))return input;
  const output:Record<string,unknown>={};
  for(const key of ['type','properties','items','required','oneOf','anyOf','allOf','additionalProperties','$ref','$defs','definitions','prefixItems'].sort()){
    if(!Object.hasOwn(input,key))continue;
    let value:unknown=input[key];
    if(['properties','$defs','definitions'].includes(key)&&object(value)){
      value=Object.fromEntries(Object.keys(value).sort().map(name=>[name,builtinFieldShape((value as RecordValue)[name])]));
    }else if((key==='required'||key==='type')&&Array.isArray(value))value=[...value].sort();
    else if(['oneOf','anyOf','allOf'].includes(key)&&Array.isArray(value))value=value.map(builtinFieldShape).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b),'en'));
    else if(['items','prefixItems'].includes(key))value=Array.isArray(value)?value.map(builtinFieldShape):builtinFieldShape(value);
    else if(key==='additionalProperties'&&object(value))value=builtinFieldShape(value);
    output[key]=value;
  }
  return output;
}

/** Structural fallback for old images, after explicit runtime provenance has priority. */
export function isBuiltinDeclaration(harness: Harness, declaration: {name?: unknown; parameters?: unknown; inputSchema?: unknown}): boolean {
  if(typeof declaration.name!=='string'||!builtinSourceNames(harness).includes(declaration.name))return false;
  const schema=declaration.parameters??declaration.inputSchema;
  if(!object(schema))return false;
  const properties=object(schema.properties)?schema.properties:schema;
  if(harness==='dsh'){
    if(Array.isArray(schema.oneOf)){
      const {oneOf:variants,...base}=schema;
      return variants.length>0&&variants.every(variant=>object(variant)
        &&isBuiltinDeclaration(harness,{name:declaration.name,parameters:{...base,...variant}}));
    }
    const variants=DSH_BUILTIN_SIGNATURES.filter(signature=>signature.name===declaration.name
      ||declaration.name==='subagent_fork'&&signature.name==='subagent');
    const kind=(field:RecordValue):string=>{
      if(typeof field.type==='string')return field.type;
      if(Array.isArray(field.type))return [...field.type].sort().join('|');
      const union=field.oneOf??field.anyOf;
      if(Array.isArray(union)&&union.every(object))return [...new Set(union.map(kind))].sort().join('|');
      return '*';
    };
    return variants.some(signature=>{
      const fields={...signature.fields};
      if(['write','edit','apply_patch'].includes(signature.name)
        ||['bash','pwsh'].includes(signature.name)&&signature.required.includes('description')){
        fields.sandbox_permissions='string';fields.justification='string';
      }
      if(['subagent','subagent_fork'].includes(declaration.name as string)){
        Object.assign(fields,{agent_preset:'string',provider:'string',model:'string',reasoning_effort:'string'});
      }
      if(signature.name==='ask_user_question')fields.timeout='integer';
      if(!signature.required.every(key=>object(properties[key])&&kind(properties[key])===fields[key]))return false;
      if(!Object.entries(properties).every(([key,value])=>Object.hasOwn(fields,key)&&object(value)&&kind(value)===fields[key]))return false;
      if(!Object.entries(properties).every(([key,value])=>!Object.hasOwn(signature.shapes,key)
        ||JSON.stringify(builtinFieldShape(value))===JSON.stringify(signature.shapes[key])))return false;
      if(schema.required!==undefined&&(!Array.isArray(schema.required)||schema.required.length!==signature.required.length
        ||!signature.required.every(key=>(schema.required as Json[]).includes(key))))return false;
      return !Object.entries(properties).some(([key,value])=>object(value)&&value.required===true&&!signature.required.includes(key));
    });
  }
  const names:Record<string,string[]>={read:['path'],write:['path','content'],edit:['path','edits'],
    bash:['command'],powershell:['command'],grep:['pattern'],find:['pattern'],ls:[]};
  const expected=names[declaration.name];
  if(!expected)return false;
  const optional:Record<string,Record<string,string>>={read:{offset:'number',limit:'number'},write:{},edit:{},
    bash:{timeout:'number'},powershell:{timeout:'number'},
    grep:{path:'string',glob:'string',ignoreCase:'boolean',literal:'boolean',context:'number',limit:'number'},
    find:{path:'string',limit:'number'},ls:{path:'string',limit:'number'}};
  const fieldType=(key:string)=>['edits','todos','questions','queries','files'].includes(key)?'array':key==='meta'?'object':key==='revision'?'number':'string';
  const permitted:Record<string,string>={...Object.fromEntries(expected.map(key=>[key,fieldType(key)])),...optional[declaration.name]};
  if(!expected.every(key=>object(properties[key])&&properties[key].type===fieldType(key)))return false;
  if(!Object.entries(properties).every(([key,value])=>Object.hasOwn(permitted,key)&&object(value)&&value.type===permitted[key]))return false;
  // Older native headers sometimes omit required metadata. When supplied,
  // require the pinned required set rather than accepting a custom superset.
  if(schema.required!==undefined&&(!Array.isArray(schema.required)
    ||schema.required.length!==expected.length||!expected.every(key=>(schema.required as Json[]).includes(key))))return false;
  if(Object.entries(properties).some(([key,value])=>object(value)&&value.required===true&&!expected.includes(key)))return false;
  if(declaration.name==='edit'&&harness==='pi'){
    const edits=properties.edits as RecordValue;
    if(edits.items!==undefined){
      const item=edits.items;
      if(!object(item)||!object(item.properties)||Object.keys(item.properties).sort().join(',')!=='newText,oldText')return false;
      const itemProperties=item.properties;
      if(!['oldText','newText'].every(key=>object(itemProperties[key])&&itemProperties[key].type==='string'))return false;
      if(item.required!==undefined&&(!Array.isArray(item.required)||item.required.length!==2||!item.required.includes('oldText')||!item.required.includes('newText')))return false;
    }
  }
  return true;
}

function object(value: unknown): value is RecordValue {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function jsonValue(value: unknown): value is Json {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(jsonValue);
  return object(value) && Object.values(value).every(jsonValue);
}
function argumentsObject(value: unknown): RecordValue {
  let parsed = value;
  if (typeof value === 'string') {
    try {parsed = JSON.parse(value);} catch {throw new Error('Malformed historical tool argument JSON');}
  }
  if (!object(parsed) || !jsonValue(parsed)) throw new Error('Historical tool arguments must be a JSON object');
  return parsed;
}
function string(args: RecordValue, key: string, allowEmpty = false): string {
  const value = args[key];
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function matchingText(args:RecordValue,key:string):string {
  const value=string(args,key,true);
  if(value.length===0)throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function optionalString(args: RecordValue, key: string): string | undefined {
  return args[key] === undefined ? undefined : string(args,key);
}
function optionalNumber(args: RecordValue, key: string): number | undefined {
  const value = args[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new Error(`Invalid historical tool field ${key}`);
  return value;
}
function optionalBoolean(args: RecordValue, key: string): boolean | undefined {
  const value = args[key];
  if (value !== undefined && typeof value !== 'boolean') throw new Error(`Invalid historical tool field ${key}`);
  return value as boolean | undefined;
}
function keys(args: RecordValue, permitted: readonly string[]): void {
  if (Object.keys(args).some(key => !permitted.includes(key))) throw new Error('Unknown historical built-in argument field');
}
export function quoteToolShellArgument(value: string): string {
  if (value.includes('\0')) throw new Error('Shell arguments cannot contain NUL');
  return `'${value.replaceAll("'", "'\\''")}'`;
}
function argvCommand(argv: string[]): string {return argv.map(quoteToolShellArgument).join(' ');}

function piEdits(args: RecordValue): RecordValue[] {
  // The pinned Pi accepts these historical argument spellings before schema validation.
  let edits: unknown = args.edits;
  if (typeof edits === 'string') {
    try {edits = JSON.parse(edits);} catch {throw new Error('Malformed historical Pi edits JSON');}
  }
  if (object(edits)) edits = [edits];
  if (args.oldText !== undefined || args.newText !== undefined) {
    edits = [...(Array.isArray(edits) ? edits : []), {oldText:string(args,'oldText',true),newText:string(args,'newText',true)}];
  }
  if (!Array.isArray(edits) || !edits.length) throw new Error('Historical Pi edits must contain a replacement');
  return edits.map(edit => {
    if (!object(edit)) throw new Error('Historical Pi edit must be an object');
    keys(edit,['oldText','newText']);
    return {oldText:matchingText(edit,'oldText'),newText:string(edit,'newText',true)};
  });
}

function unavailable(mapping: BuiltinCallMapping, reason: string): BuiltinCallMapping {
  return {...mapping,category:'unmappable',calls:[],audit:[...mapping.audit,reason]};
}

/** Translate one invocation without reading or executing workspace content. */
export function translateBuiltinCall(source: Harness, target: Harness, name: string, input: unknown, options: BuiltinOptions = {}): BuiltinCallMapping {
  if(target==='t3code')target=t3Provider(source);
  requireReceiver(target);
  const args = argumentsObject(input);
  const mapping: BuiltinCallMapping = {source,target,sourceName:name,operation:name,category:'semantic',calls:[],audit:[],result:{kind:'passthrough'}};
  const available = options.availableTargetTools ?? defaultBuiltinTools(target);
  const builtin = builtinSourceNames(source).includes(name);
  if (source === target) return {...mapping,calls:[{name,args}]};
  if (!builtin) {
    if(harnessDialects[source].normalize)return unavailable(mapping,'Unverified source tools remain in the historical tool lane.');
    if (available.includes(name)) return {...mapping,category:'custom',calls:[{name,args}]};
    if (target==='claude' || source==='claude' || options.availableTargetTools || /delete|destroy|erase|wipe|sudo|deploy|permission/i.test(name)) {
      return unavailable(mapping,'The historical host tool is unavailable in the target registry. Use the current native tools and inspect external state before continuing.');
    }
    return {...mapping,category:'custom',calls:[{name,args}]};
  }
  const emit = (tool: string, parameters: RecordValue, kind = name): BuiltinCallMapping => {
    if (!available.includes(tool)) return unavailable(mapping,`Target tool ${tool} is inactive. Inspect the current tool catalog before continuing.`);
    const accepted=tool==='bash'&&target==='dsh'&&parameters.description===undefined
      ? {description:'Continue imported native operation',...parameters}:parameters;
    mapping.calls = [{name:tool,args:accepted}];
    mapping.result.kind = kind;
    mapping.audit.push(`Mapped ${source}.${name} to ${target}.${tool}.`);
    return mapping;
  };
  const normalize=harnessDialects[source].normalize;
  if(normalize){
    const normalized=normalize(name,args);
    if('reason' in normalized)return unavailable(mapping,normalized.reason);
    let operation=normalized.name;
    let fields=normalized.args;
    if(operation==='listing'){
      operation='bash';
      fields={command:argvCommand(['ls','-a','--',String(fields.path)]),description:'List imported directory'};
    }
    // Lower through the existing native dispatch. Even an identity bridge must
    // honor the actual target roster (e.g. a chat with grep disabled).
    const lowered=target==='dsh' ? emit(operation,fields) : translateBuiltinCall('dsh',target,operation,fields,options);
    return {...lowered,source,sourceName:name,operation,result:{kind:'source-history'},
      audit:[...lowered.audit,normalized.audit]};
  }
  if(source==='codex' && ['exec','js','js_repl'].includes(name)){
    const archive=()=>unavailable(mapping,'Desktop script retained as a completed source-host operation.');
    const trace=codexShellTrace(args.input??args.code);
    if(!trace)return archive();
    for(const command of trace.calls){
      const paths=relocateBuiltinPaths(source,'exec_command',command,options.cwd??'.',options);
      if(paths.unavailable)return archive();
      // An opaque JS bridge may legally call a newer exec_command schema. Its
      // outer call was successful even when the child returned a schema error.
      let inner:BuiltinCallMapping;
      try{inner=translateBuiltinCall(source,target,'exec_command',paths.args,options);}
      catch{return archive();}
      if(inner.category!=='semantic')return archive();
      mapping.calls.push(...inner.calls);
      mapping.audit.push(...paths.audit,...inner.audit);
    }
    mapping.result.kind=trace.stdoutOnly?'codex-desktop-stdout':'codex-desktop-shell';
    mapping.audit.push('Projected literal Desktop shell calls in recorded output order.');
    return mapping;
  }
  if(source==='codex' && name==='view_image'){
    const path=string(args,'path');
    return target==='dsh'?emit('read_image',{file_path:path}):
      target==='claude'?emit('Read',{file_path:resolve(options.cwd??'.',path)}):emit('read',{path});
  }
  if(source==='codex' && name==='update_plan' && target==='dsh'){
    if(!Array.isArray(args.plan))throw new Error('Invalid Codex plan');
    const todos=args.plan.map(entry=>{
      if(!object(entry)||!['pending','in_progress','completed'].includes(String(entry.status)))throw new Error('Invalid Codex plan item');
      return {content:string(entry,'step'),status:entry.status};
    });
    return emit('todo_write',{todos});
  }
  if(source==='dsh'&&target==='codex'&&name==='read_image')return emit('view_image',{path:string(args,'file_path')});
  if(source==='dsh'&&target==='codex'&&name==='todo_write'){
    if(!Array.isArray(args.todos))throw new Error('Invalid historical todo list');
    return emit('update_plan',{plan:args.todos.map(entry=>{
      if(!object(entry)||!['pending','in_progress','completed'].includes(String(entry.status)))throw new Error('Invalid historical todo');
      return {step:string(entry,'content'),status:entry.status};
    })});
  }
  if(source==='claude' || target==='claude'){
    const describe='Historical source tool retained in the archive. Inspect the receiver tool declarations before continuing.';
    if(source==='claude'){
      const historyShell=(command:string,reason:string)=>{
        mapping.audit.push(reason);
        return target==='codex'?emit('exec_command',{cmd:command},'claude-history'):
          emit('bash',{command,...(target==='dsh'?{description:'Imported Claude operation'}:{})},'claude-history');
      };
      if(name==='MultiEdit'){
        keys(args,['file_path','edits']);
        const path=string(args,'file_path');
        if(!Array.isArray(args.edits)||!args.edits.length)throw new Error('Invalid historical MultiEdit.edits');
        const edits=args.edits.map(change=>{
          if(!object(change))throw new Error('Invalid historical MultiEdit replacement');
          keys(change,['old_string','new_string','replace_all']);
          return {old_string:matchingText(change,'old_string'),new_string:string(change,'new_string',true),
            replace_all:optionalBoolean(change,'replace_all')??false};
        });
        return historyShell(argvCommand(['node','-e',DSH_EDIT_PROGRAM,'--',JSON.stringify({path,edits})]),
          'Ordered literal edits share one historical result. All matches must succeed before publishing a replacement.');
      }
      if(name==='LS'){
        keys(args,['path','ignore']);
        if(args.ignore!==undefined && (!Array.isArray(args.ignore)||args.ignore.length))
          return unavailable(mapping,'Source-specific directory exclusion patterns require a new target listing.');
        return historyShell(argvCommand(['ls','-A','--',string(args,'path')]),'Basic directory listing uses native foreground shell. Original output is retained.');
      }
      if(name==='Grep'){
        if(Object.keys(args).some(k=>!['pattern','path','glob','type','output_mode','-n','-i','multiline'].includes(k)))
          return unavailable(mapping,'Source-specific context or output clipping requires a native re-read.');
        const mode=args.output_mode??'files_with_matches';
        if(!['content','count','files_with_matches'].includes(String(mode)))throw new Error('Invalid Claude Grep.output_mode');
        const flags=mode==='count'?['--count']:mode==='files_with_matches'?['--files-with-matches']:[];
        if(optionalBoolean(args,'-n') || (mode==='content' && args['-n']===undefined))flags.push('--line-number');
        if(optionalBoolean(args,'-i'))flags.push('--ignore-case');
        if(optionalBoolean(args,'multiline'))flags.push('--multiline','--multiline-dotall');
        if(args.glob!==undefined)flags.push('--glob',string(args,'glob'));
        if(args.type!==undefined)flags.push('--type',string(args,'type'));
        return historyShell(argvCommand(['rg',...flags,'-e',string(args,'pattern'),'--',optionalString(args,'path')??'.']),
          'Preserved the Claude Grep output mode in a historical ripgrep invocation. Original clipping and result remain visible.');
      }
      if(name==='TodoWrite'){
        if(!Array.isArray(args.todos)) throw new Error('Invalid Claude todo list');
        return {...unavailable(mapping,'Task progress follows as captured history.'),category:'stateful',
          visibleText:'Imported Claude task-list snapshot\n'+JSON.stringify(scrubJson(args.todos).value)};
      }
      if(!['Read','Write','Edit','Bash','Glob','Grep'].includes(name)) return unavailable(mapping,describe);
      if(name==='Read' && (args.pages || args.allow_large) || name==='Bash' && (args.run_in_background || args.dangerouslyDisableSandbox))
        return unavailable(mapping,'This historical operation used a host-specific resource or execution permission.');
      const lower=name.toLowerCase();
      const normalized={...args};
      if (name==='Read') {
        keys(args,['file_path','offset','limit','pages','allow_large']);
        delete normalized.pages;delete normalized.allow_large;
        if(normalized.offset===0) normalized.offset=1;
        for (const key of ['offset','limit']) {
          const n=optionalNumber(normalized,key);
          if(n!==undefined && !Number.isSafeInteger(n)) throw new Error('Invalid Claude read window');
        }
      }
      if(name==='Bash'){
        keys(args,['command','description','timeout','run_in_background','dangerouslyDisableSandbox']);
        delete normalized.run_in_background;delete normalized.dangerouslyDisableSandbox;delete normalized.timeout;
        // Claude permits a foreground command without a label. The DSH
        // intermediate dialect uses a description to distinguish foreground bash.
        normalized.description ??= 'Imported Claude shell command';
        if (args.timeout!==undefined) normalized.timeoutMs=optionalNumber(args,'timeout')!;
      }
      if(name==='Edit')keys(args,['file_path','old_string','new_string','replace_all']);
      if(name==='Write')keys(args,['file_path','content']);
      if(name==='Glob')keys(args,['pattern','path']);
      if(name==='Read'||name==='Write'||name==='Edit')string(args,'file_path');
      if(name==='Bash')string(args,'command');
      if(name==='Edit'){matchingText(args,'old_string');string(args,'new_string',true);optionalBoolean(args,'replace_all');}
      if(name==='Glob'||name==='Grep'){string(args,'pattern');optionalString(args,'path');}
      if(name==='Write')string(args,'content',true);
      if(target==='dsh' && name==='Read' && Number(normalized.limit)>2000) {
        normalized.limit=2000;
        mapping.audit.push('Target Read has a 2000-line cap. Source result remains available.');
      }
      const translated=target==='dsh' ? emit(lower,normalized,'claude-history') :
        translateBuiltinCall('dsh',target,lower,normalized,options);
      return {...translated,source,sourceName:name,
        result:name==='Read'?{kind:'claude-read',path:String(args.file_path),offset:Number(normalized.offset??1)}:{kind:'claude-history'},
        audit:[...translated.audit,'Historical result originates in Claude Code.']};
    }
    if(source==='dsh' && name==='edit'){
      const path=string(args,'file_path'),old=matchingText(args,'old_string'),replacement=string(args,'new_string',true);
      return emit('Edit',{file_path:path,old_string:old,new_string:replacement,...(args.replace_all!==undefined?{replace_all:optionalBoolean(args,'replace_all')!}:{})},'claude-history');
    }
    if((source==='pi'||source==='dsh') && (name==='write'||name==='read')) {
      const file_path=string(args,source==='pi'?'path':'file_path');
      if(name==='write')return emit('Write',{file_path,content:string(args,'content',true)},'claude-history');
      const offset=optionalNumber(args,'offset'),limit=optionalNumber(args,'limit');
      if([offset,limit].some(n=>n!==undefined && !Number.isSafeInteger(n)))return unavailable(mapping,'Fractional source window requires a native re-read.');
      mapping.result={kind:'claude-read',offset:offset??1,path:file_path,...(limit===undefined?{}:{limit})};
      return emit('Read',{file_path,...(offset===undefined?{}:{offset}),...(limit===undefined?{}:{limit})},'claude-read');
    }
    // Reuse the existing POSIX historical command projection for exact Pi
    // edits, compound Codex patches, searching and directory bindings.
    const intermediate=source==='dsh'?'pi':'dsh';
    const bridge=translateBuiltinCall(source,intermediate,name,args,{...options,availableTargetTools:['bash','write']});
    if(bridge.category!=='semantic')return {...bridge,target};
    if(bridge.calls.length!==1)return unavailable(mapping,describe);
    const call=bridge.calls[0];
    mapping.audit.push(...bridge.audit);
    if(call.name==='write')return emit('Write',{file_path:resolve(options.cwd??'.',string(call.args,intermediate==='pi'?'path':'file_path')),content:string(call.args,'content',true)},'claude-history');
    if(call.name!=='bash')return unavailable(mapping,describe);
    const shell=call.args;
    const cmd=string(shell,'command'),dir=optionalString(shell,'workdir');
    const timeout=intermediate==='pi' && shell.timeout!==undefined?1000*Number(shell.timeout):shell.timeoutMs;
    return emit('Bash',{command:dir?'cd -- '+quoteToolShellArgument(dir)+' || exit 1\n'+cmd:cmd,...(timeout===undefined?{}:{timeout}),
      ...(typeof shell.description==='string'?{description:shell.description}:{})},'claude-history');
  }
  if (source!=='codex' && (args.sandbox_permissions !== undefined || args.justification !== undefined)) {
    optionalString(args,'sandbox_permissions');optionalString(args,'justification');
    mapping.audit.push('Historical escalation fields remain source history and do not grant target authorization.');
  }
  if (source==='codex') {
    if(name==='exec_command'||name==='shell_command'||name==='shell'){
      const command=name==='exec_command'?string(args,'cmd'):name==='shell_command'?string(args,'command'):
        Array.isArray(args.command)&&args.command.every(value=>typeof value==='string')?argvCommand(args.command as string[]):undefined;
      if(!command)throw new Error('Invalid Codex shell invocation');
      // The Rust Option fields accept null; empty justification is a legal string.
      const present=Object.fromEntries(Object.entries(args).filter(([,value])=>value!==null));
      const workdir=present.workdir===undefined?undefined:string(present,'workdir',true)||undefined;
      const shell=present.shell===undefined?undefined:string(present,'shell',true)||undefined;
      const login=optionalBoolean(present,'login');
      if(optionalBoolean(present,'tty'))return unavailable(mapping,'Interactive terminal handles remain on the source host.');
      for(const field of ['justification','sandbox_permissions'])if(present[field]!==undefined)string(present,field,true);
      if(present.prefix_rule!==undefined&&(!Array.isArray(present.prefix_rule)||!present.prefix_rule.every(arg=>typeof arg==='string')))throw new Error('Invalid Codex prefix_rule');
      for(const field of ['max_output_tokens','yield_time_ms'])if(present[field]!==undefined&&
        (typeof present[field]!=='number'||!Number.isSafeInteger(present[field])||Number(present[field])<0))throw new Error('Invalid Codex '+field);
      if(shell&&!/^(?:(?:\/usr)?\/bin\/)?(?:sh|bash|zsh|dash|ksh)$/.test(shell))
        return unavailable(mapping,'The explicitly selected source shell requires its own target-native installation.');
      let script=command;
      if(shell)script=argvCommand([shell,login===false?'-c':'-lc',command]);
      else if(login!==undefined)mapping.audit.push('Codex selected the source user shell. Target-native bash supplies its own initialization environment.');
      const translated=target==='dsh'?{command:script,description:'Imported Codex command',...(workdir?{workdir}:{})}
        :{command:workdir?'cd -- '+quoteToolShellArgument(workdir)+' || exit 1\n'+script:script};
      mapping.audit.push('Source output quota, wait interval and permissions belong to the recorded invocation.');
      return emit('bash',translated,'codex-exec');
    }
    if(name==='apply_patch') {
      const {files,environmentId}=parseCodexPatch(string(args,'input'));
      if(environmentId)return unavailable(mapping,'This patch binds a Codex host environment ID. Its result stays historical until that workspace is explicitly rebound.');
      const only=files.length===1?files[0]:undefined;
      if(only?.kind==='Add')return emit('write',{[target==='pi'?'path':'file_path']:only.path,content:only.content},'codex-patch');
      const command=argvCommand(['node','-e',CODEX_PATCH_PROGRAM,'--',JSON.stringify(files)]);
      mapping.audit.push('Codex patch kept one call ID and one original group result. Apply file operations in source order. A group failure may follow writes; per-file completion is unknown.');
      return emit('bash',{command,...(target==='dsh'?{description:'Apply imported Codex patch'}:{})},'codex-patch');
    }
    return unavailable(mapping,'This Codex tool relies on its source host state. Use the receiving tool catalog.');
  }
  if(target==='codex'){
    const native=(command:string)=>emit('exec_command',{cmd:command},'codex-exec');
    if(name==='read'||name==='write'){
      const path=string(args,source==='pi'?'path':'file_path');
      if(name==='write'){
        const script="const fs=require('node:fs'),p=process.argv[1];fs.mkdirSync(require('node:path').dirname(p),{recursive:true});fs.writeFileSync(p,process.argv[2],'utf8')";
        return native(argvCommand(['node','-e',script,'--',path,string(args,'content',true)]));
      }
      const offset=optionalNumber(args,'offset')??1,limit=optionalNumber(args,'limit');
      if(!Number.isSafeInteger(offset)||limit!==undefined&&!Number.isSafeInteger(limit))throw new Error('Invalid read window');
      return native(argvCommand(['sed','-n',String(offset)+','+(limit===undefined?'$':offset+limit-1)+'p',path]));
    }
    // Reuse the source-specific normalization and normalized shell fallbacks,
    // including simultaneous Pi edits and DSH replace_all semantics.
    const bridge=translateBuiltinCall(source,source==='pi'?'dsh':'pi',name,args,{...options,availableTargetTools:['bash']});
    if(bridge.category!=='semantic')return {...bridge,target};
    if(bridge.calls.length!==1||bridge.calls[0].name!=='bash')return unavailable(mapping,'No Codex equivalent for this operation.');
    const shell=bridge.calls[0].args,workdir=optionalString(shell,'workdir');
    mapping.audit.push(...bridge.audit,'Codex exec_command retains the original command and the source result.');
    return emit('exec_command',{cmd:string(shell,'command'),...(workdir?{workdir}:{})},'codex-exec');
  }
  const escalation = source === 'dsh' ? ['sandbox_permissions','justification'] : [];
  if (name === 'read') {
    keys(args,[source === 'pi' ? 'path':'file_path','offset','limit']);
    const path = string(args,source === 'pi' ? 'path':'file_path');
    const offset = optionalNumber(args,'offset'), limit = optionalNumber(args,'limit');
    if (offset !== undefined && !Number.isInteger(offset) || limit !== undefined && !Number.isInteger(limit)) {
      return unavailable(mapping,'Historical fractional read windows require a fresh target-native read.');
    }
    if (source === 'dsh' && limit !== undefined && limit > 2000) throw new Error('Historical DSH read limit exceeds the pinned default cap');
    mapping.result = {kind:'read',path,offset:offset??1,...limit===undefined?{}:{limit}};
    const parameters: RecordValue = {[target === 'pi'?'path':'file_path']:path,...offset===undefined?{}:{offset},...limit===undefined?{}:{limit:target==='dsh'?Math.min(limit,2000):limit}};
    if (target === 'dsh' && limit !== undefined && limit > 2000) mapping.audit.push('Target read uses its 2000-line cap. The complete captured source result remains visible.');
    return emit('read',parameters);
  }
  if (name === 'write') {
    keys(args,[source==='pi'?'path':'file_path','content',...escalation]);
    const path = string(args,source==='pi'?'path':'file_path');
    mapping.result = {kind:'write',path};
    return emit('write',{[target==='pi'?'path':'file_path']:path,content:string(args,'content',true)});
  }
  if (name === 'edit') {
    const path = string(args,source==='pi'?'path':'file_path');
    mapping.result = {kind:'edit',path};
    if (source === 'pi') {
      keys(args,['path','edits','oldText','newText']);
      const edits = piEdits(args);
      mapping.audit.push('Pi simultaneous, fuzzy, BOM and line-ending edit semantics use a portable Node transaction through native bash. Node.js must be available to the target shell.');
      return emit('bash',{description:'Apply imported Pi file replacements',command:argvCommand(['node','-e',PI_EDIT_PROGRAM,'--',JSON.stringify({path,edits})])},'pi-edit-transaction');
    }
    keys(args,['file_path','old_string','new_string','replace_all',...escalation]);
    const oldText=matchingText(args,'old_string'),newText=string(args,'new_string',true);
    if (oldText===newText) throw new Error('Historical DSH edit must change its replacement');
    const replaceAll=optionalBoolean(args,'replace_all')??false;
    mapping.audit.push('DSH literal, replace-all, fatal UTF-8, BOM and line-ending semantics use a portable Node transaction through native bash. Node.js must be available to the target shell.');
    return emit('bash',{command:argvCommand(['node','-e',DSH_EDIT_PROGRAM,'--',JSON.stringify({path,old_string:oldText,new_string:newText,replace_all:replaceAll})])},'dsh-edit-transaction');
  }
  if (name === 'bash') {
    keys(args,source==='pi'?['command','timeout']:['description','command','timeoutMs','workdir','run_in_background',...escalation]);
    const command=string(args,'command');
    if (source==='pi') {
      const timeout=optionalNumber(args,'timeout');
      if (timeout!==undefined&&timeout*1000>2147483647) throw new Error('Historical Pi shell timeout exceeds its supported range');
      return emit('bash',{description:'Continue imported shell command',command,...timeout===undefined?{}:{timeoutMs:timeout*1000}});
    }
    if(args.description===undefined&&Object.keys(args).every(key=>key==='command')){
      return unavailable(mapping,'Persistent source-shell state belongs to its host. Its historical command is readable; start a fresh foreground command through the target native shell.');
    }
    string(args,'description');
    const timeout=optionalNumber(args,'timeoutMs');
    const workdir=optionalString(args,'workdir');
    if (optionalBoolean(args,'run_in_background')) return unavailable(mapping,'Background job ownership belongs to the source host. Inspect the process or rerun a foreground command through target bash.');
    const directory=workdir===undefined?undefined:isAbsolute(workdir)||!options.cwd?workdir:resolve(options.cwd,workdir);
    mapping.audit.push('DSH shell stdout/stderr and job-timeout policy remain historical facts. Pi foreground calls use their own cancellation policy.');
    return emit('bash',{command:directory===undefined?command:`cd -- ${quoteToolShellArgument(directory)} || exit "$?"\n${command}`,...timeout===undefined?{}:{timeout:timeout/1000}});
  }
  if (name === 'grep') {
    keys(args,source==='pi'?['pattern','path','glob','ignoreCase','literal','context','limit']:['pattern','path','include']);
    let pattern=string(args,'pattern',true);
    if (!pattern.length) throw new Error('Historical grep pattern must be non-empty');
    const path=optionalString(args,'path');
    const include=source==='dsh'&&args.include===''?undefined:optionalString(args,source==='pi'?'glob':'include');
    const ignoreCase=source==='pi'?optionalBoolean(args,'ignoreCase'):undefined;
    const literal=source==='pi'?optionalBoolean(args,'literal'):undefined;
    const context=source==='pi'&&args.context!==0?optionalNumber(args,'context'):undefined;
    const limit=source==='pi'?optionalNumber(args,'limit'):undefined;
    if (literal) pattern=pattern.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if (ignoreCase) pattern=`(?i:${pattern})`;
    mapping.result = {kind:'grep',...path===undefined?{}:{path}};
    if (context!==undefined||limit!==undefined) mapping.audit.push('Source grep context and result limits remain in the captured output. The target uses its advertised search limits.');
    if (!available.includes('grep')) {
      const argv=['rg','--no-config','--line-number','--color=never','--hidden',...include===undefined?[]:[`--glob=${include}`],`--regexp=${pattern}`,...path===undefined?[]:['--',path]];
      mapping.audit.push('Search is represented by native bash because the target coding roster has no grep tool. Ripgrep must be available to the target shell.');
      return emit('bash',{command:argvCommand(argv)},'search-shell');
    }
    return emit('grep',{pattern,...path===undefined?{}:{path},...include===undefined?{}:{[target==='pi'?'glob':'include']:include}});
  }
  if (name === 'find' || name === 'glob') {
    keys(args,source==='pi'?['pattern','path','limit']:['pattern','path']);
    const pattern=string(args,'pattern'),path=optionalString(args,'path');
    if (source==='pi') optionalNumber(args,'limit');
    mapping.result = {kind:'glob',...path===undefined?{}:{path}};
    mapping.audit.push('Discovery results retain source order and clipping facts. DSH glob includes ignored files and sorts by mtime, while Pi find respects ignore rules and its own result cap.');
    const tool=target==='pi'?'find':'glob';
    if (!available.includes(tool)) {
      const exclusions=['.git','.svn','.hg','.bzr','.jj','.sl'].flatMap(name=>[`--glob=!**/${name}`,`--glob=!**/${name}/**`]);
      return emit('bash',{command:argvCommand(['rg','--files','--sort=modified','--no-ignore','--hidden',`--glob=${pattern}`,...exclusions,...path===undefined?[]:['--',path]])},'search-shell');
    }
    return emit(tool,{pattern,...path===undefined?{}:{path}});
  }
  if (name === 'ls') {
    keys(args,['path','limit']);
    const path=optionalString(args,'path')??'.';
    optionalNumber(args,'limit');
    mapping.audit.push('Pi directory listing is retained as a native foreground shell listing. Target bash controls output limits.');
    return emit('bash',{description:'List imported directory',command:argvCommand(['ls','-a','--',path])},'search-shell');
  }
  if (name === 'todo_write') {
    keys(args,['todos']);
    if (!Array.isArray(args.todos)) throw new Error('Historical todos must be an array');
    const seen=new Set<string>();
    for(const todo of args.todos){
      if(!object(todo))throw new Error('Historical todo must be an object');
      keys(todo,['content','status']);
      const content=string(todo,'content').trim();
      const status=string(todo,'status');
      if(seen.has(content)||!['pending','in_progress','completed'].includes(status))throw new Error('Invalid historical todo state');
      seen.add(content);
    }
    return {...mapping,category:'stateful',calls:[],audit:['DSH todo/write snapshots fold into target-visible task state. A subsequent source turn/start clears the active projection.'],visibleText:`Imported task-list snapshot\n${JSON.stringify(scrubJson(args.todos).value)}`};
  }
  return unavailable(mapping,'This source-host capability has no target-native equivalent. Its completed history is retained as readable context. Continue with the target tool catalog and inspect external state before using a replacement.');
}

function textBlock(text: string): Json {return {type:'text',text};}
function dshReadToPi(text: string): {text: string; parsed: boolean} {
  const match=/^<path>[^\n]*<\/path>\n<type>file<\/type>\n<content>\n([\s\S]*)\n<\/content>$/.exec(text);
  if(!match)return{text,parsed:false};
  const body=match[1];
  const footer=/(?:^|\n\n)\((End of file - total \d+ lines|Showing lines \d+-\d+ of \d+\. Use offset=\d+ to continue\.|Output capped\. Showing lines \d+-\d+\. Use offset=\d+ to continue\.)\)$/.exec(body);
  const raw=footer?body.slice(0,footer.index):body;
  const lines=raw?raw.split('\n'):[];
  if(lines.some(line=>!/^\d+: /.test(line)))return{text,parsed:false};
  const content=lines.map(line=>line.replace(/^\d+: /,'')).join('\n');
  const note=footer&&!footer[1].startsWith('End of file')?`\n\n[Imported source read window. ${footer[1]}]`:'';
  return{text:content+note,parsed:true};
}
function piReadToDsh(text: string, mapping: BuiltinCallMapping, metadata?: BuiltinResultMetadata): string {
  const offset=mapping.result.offset??1;
  const details=object(metadata?.details)?metadata.details:undefined;
  const truncated=object(details?.truncation)?details.truncation:undefined;
  const count=typeof truncated?.outputLines==='number'?truncated.outputLines:undefined;
  let lines=text.split('\n');
  let suffix='';
  // Metadata provides a non-ambiguous boundary between returned file lines and a source notice.
  if(count!==undefined&&Number.isSafeInteger(count)&&count>=0&&count<=lines.length){
    suffix=lines.slice(count).join('\n');lines=lines.slice(0,count);
  }else{
    const notice=/\n\n\[(\d+) more lines in file\. Use offset=\d+ to continue\.\]$/.exec(text);
    const body=notice?text.slice(0,notice.index):undefined;
    if(body!==undefined&&mapping.result.limit!==undefined&&body.split('\n').length===mapping.result.limit){
      lines=body.split('\n');suffix=notice![0].trim();
    }else if(lines.at(-1)==='')lines.pop();
  }
  const numbered=lines.map((line,index)=>`${offset+index}: ${line}`).join('\n');
  const note=suffix?`\n\n[Imported source read notice]\n${suffix}`:'\n\n[Imported source read window. Captured bytes are preserved. Re-read with target read before editing.]';
  return `<path>${mapping.result.path??''}</path>\n<type>file</type>\n<content>\n${numbered}${note}\n</content>`;
}

/** Normalize the visible result while preserving source failures and unknown envelopes. */
export function translateBuiltinResult(mapping: BuiltinCallMapping, content: Json[], isError = false, metadata?: BuiltinResultMetadata): BuiltinResultTranslation {
  if(mapping.category!=='semantic'||mapping.source===mapping.target)return{content,audit:[]};
  if(mapping.result.kind==='codex-patch')return {content,audit:isError?
    ['Recorded the original Codex patch failure without assigning outcomes to individual files. Inspect the restored workspace for any changes.']:[]};
  const audit:string[]=[];
  let targetError=isError;
  const transformed=content.map(block=>{
    if(!object(block)||block.type!=='text'||typeof block.text!=='string')return block;
    const text=block.text;
    if(mapping.result.kind==='bash'){
      if(mapping.source==='dsh'){
        const exited=/\[exit code: (-?\d+)\]\s*$/.exec(text);
        if(exited&&Number(exited[1])!==0){
          targetError=true;
          audit.push('Historical non-zero DSH foreground exit is represented by Pi tool error status.');
        }
      }else if(isError){
        const exited=/Command exited with code (-?\d+)\s*$/.exec(text);
        if(exited){
          targetError=false;
          audit.push('Historical non-zero Pi foreground exit uses DSH exit-marker status.');
          return textBlock(`[Imported Pi foreground shell result]\n${text.slice(0,exited.index)}[exit code: ${exited[1]}]`);
        }
      }
      return textBlock(`[Imported ${mapping.source} foreground shell result]\n${text}`);
    }
    // Keep the first failure label visible to clients that omit error
    // flags, without adding another copy on every calls-only handoff.
    if(isError&&text!=='[omitted]'&&omittedShellBody(text))return block;
    if(isError)return textBlock(`[Imported ${mapping.source} ${mapping.sourceName} failure]\n${text}`);
    if(mapping.result.kind==='claude-read'){
      if(mapping.source==='claude'){
        const lines=text.split('\n').map(line=>/^\s*(\d+)\t(.*)$/.exec(line));
        if(lines.some((m,i)=>!m || Number(m[1])!==(mapping.result.offset??1)+i)){
          audit.push('Unrecognized or clipped Claude read window retained with its native line labels.');
          return textBlock(text);
        }
        const body=lines.map(m=>m![2]).join('\n');
        return textBlock(mapping.target==='dsh'?piReadToDsh(body,mapping):body);
      }
      const plain=mapping.source==='dsh'?dshReadToPi(text):{text,parsed:true};
      if(!plain.parsed||plain.text.includes('[Imported source read window.')||metadata?.details||/\[\d+ more lines in file\./.test(plain.text)){
        audit.push('Source window metadata retained. A fresh target read supplies authoritative line positions.');
        return textBlock(text);
      }
      return textBlock(plain.text.split('\n').map((line,i)=>String((mapping.result.offset??1)+i)+'\t'+line).join('\n'));
    }
    if(mapping.result.kind==='read'){
      if(mapping.source==='pi')return textBlock(piReadToDsh(text,mapping,metadata));
      const parsed=dshReadToPi(text);
      if(!parsed.parsed)audit.push('The historical read envelope was not recognized. Its original text remains visible.');
      return textBlock(parsed.text);
    }
    if(mapping.result.kind==='write')return textBlock(`[Imported successful file write to ${mapping.result.path??''}]\n${text}`);
    if(['edit','pi-edit-transaction','dsh-edit-transaction'].includes(mapping.result.kind))return textBlock(`[Imported successful file replacement in ${mapping.result.path??''}]\n${text}`);
    if(mapping.result.kind==='grep'&&mapping.source==='dsh'){
      const body=text.replace(/^Found \d+(?: of \d+)? matches?\n\n/,'');
      return textBlock(body.split('\n\n').map(group=>{
        const [path,...lines]=group.split('\n');
        const matches=lines.map(line=>/^Line (\d+): ([\s\S]*)$/.exec(line));
        if(lines.length&&matches.every(Boolean))return matches.map(match=>`${path}:${match![1]}: ${match![2]}`).join('\n');
        return group.startsWith('(')?`[Imported source search notice] ${group}`:group;
      }).join('\n\n'));
    }
    if(mapping.result.kind==='grep'&&mapping.source==='pi')return textBlock(`[Imported source search results, path:line coordinates preserved]\n${text}`);
    return block;
  });
  return{content:transformed,audit,...targetError===isError?{}:{isError:targetError}};
}
