// Source grammar comes from Google's Antigravity hooks reference. Translate only
// forms whose recorded operation survives a host change. Native tool results
// retain the original bytes and status; no history here is executed.
import type {RecordValue} from '../../types.ts';

export const antigravityPathFields = {
  read_file:'Path',write_file:'Path',edit_file:'Path',
  view_file:'AbsolutePath', write_to_file:'TargetFile', replace_file_content:'TargetFile',
  multi_replace_file_content:'TargetFile', list_dir:'DirectoryPath', find_by_name:'SearchDirectory',
  grep_search:'SearchPath', run_command:'Cwd',
} as const satisfies Record<string,string>;

export const antigravityTools = Object.keys(antigravityPathFields);
type Operation={name:string;args:RecordValue;audit:string}|{reason:string};
const historical=(reason:string):Operation=>({reason});
function text(value:unknown):value is string{return typeof value==='string' && !!value.trim();}

export function normalizeAntigravityTool(name:string,args:RecordValue):Operation {
  const only=(...names:string[])=>Object.keys(args).every(key=>names.includes(key));
  const semantic=(name:string,args:RecordValue,audit:string):Operation=>({name,args,audit});
  switch(name){
    case 'read_file':
      if(only('Path') && text(args.Path))
        return semantic('read',{file_path:args.Path},'Projected a CLI file read. The captured result retains the original view and clipping.');
      return historical('The source CLI line window or byte offset requires a target-native read.');
    case 'write_file':
      if(only('Path','Content','Overwrite','Append') && text(args.Path) && typeof args.Content==='string'
        && args.Overwrite===true && (args.Append===undefined || args.Append===false))
        return semantic('write',{file_path:args.Path,content:args.Content},'Projected the CLI overwrite request. Stored workspace bytes and the original receipt describe the result.');
      return historical('Create-only, append and artifact writes retain their CLI preconditions.');
    case 'edit_file':
      if(only('Path','Target','Replacement') && text(args.Path) && typeof args.Target==='string' && args.Target.length>0
        && typeof args.Replacement==='string' && args.Target!==args.Replacement)
        return semantic('edit',{file_path:args.Path,old_string:args.Target,new_string:args.Replacement,replace_all:true},
          'Projected the CLI exact-string replacement of every occurrence.');
      return historical('The CLI edit has artifact metadata or lacks a representable exact replacement.');
    case 'view_file':
      if(only('AbsolutePath','IsSkillFile') && text(args.AbsolutePath) && (args.IsSkillFile===undefined || args.IsSkillFile===false))
        return semantic('read',{file_path:args.AbsolutePath},'Projected a full file read. Source formatting and clipping remain in the captured result.');
      return historical('Antigravity line windows and Skill resource reads retain their original result; use a fresh native read for target offsets.');
    case 'write_to_file':
      if(only('TargetFile','Overwrite','CodeContent','Description','IsArtifact') && text(args.TargetFile) &&
        typeof args.CodeContent==='string' && args.Overwrite===true && (args.IsArtifact===undefined || args.IsArtifact===false))
        return semantic('write',{file_path:args.TargetFile,content:args.CodeContent},'Projected a complete overwrite. The native record retains the source description.');
      return historical('Create-only, artifact or extended writes retain their source preconditions.');
    case 'run_command':
      if(only('CommandLine','toolSummary','WaitMsBeforeAsync','IsDaemon') && text(args.CommandLine) && text(args.toolSummary)
        && typeof args.WaitMsBeforeAsync==='number' && Number.isInteger(args.WaitMsBeforeAsync)
        && args.WaitMsBeforeAsync>=500 && args.WaitMsBeforeAsync<=10000 && (args.IsDaemon===undefined || args.IsDaemon===false))
        return semantic('bash',{command:args.CommandLine,description:args.toolSummary},
          'Projected the CLI shell command without an explicit cwd. Its original result and wait interval remain archived.');
      if(only('CommandLine','Cwd','WaitMsBeforeAsync','RunPersistent','RequestedTerminalID') &&
        text(args.CommandLine) && text(args.Cwd) && (args.RunPersistent===undefined || args.RunPersistent===false) &&
        args.RequestedTerminalID===undefined && (args.WaitMsBeforeAsync===undefined ||
          typeof args.WaitMsBeforeAsync==='number' && Number.isSafeInteger(args.WaitMsBeforeAsync) && args.WaitMsBeforeAsync>=0))
        return semantic('bash',{command:args.CommandLine,workdir:args.Cwd,description:'Imported Antigravity command'},
          'Projected the recorded shell command and working directory. The original wait interval and any process handles belong to the source host.');
      return historical('Terminal IDs and persistent processes stay with the originating Antigravity instance.');
    case 'grep_search':
      if(only('SearchPath','Query','IsRegex','CaseInsensitive') && text(args.SearchPath) && text(args.Query) &&
        typeof args.IsRegex==='boolean' && typeof args.CaseInsensitive==='boolean'){
        const pattern=args.IsRegex?args.Query:args.Query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        return semantic('grep',{path:args.SearchPath,pattern:args.CaseInsensitive?'(?i:'+pattern+')':pattern},
          'Retained the source search pattern and case mode. Result ordering and clipping remain source facts.');
      }
      return historical('Source search defaults, filters or result mode need a fresh target search.');
    case 'find_by_name':
      if(only('SearchDirectory','Pattern') && text(args.SearchDirectory) && text(args.Pattern))
        return semantic('glob',{path:args.SearchDirectory,pattern:args.Pattern},'Projected basic glob search. Source ordering, type and clipping remain in the result.');
      return historical('Scoped Antigravity discovery uses source-specific depth, path or type filters.');
    case 'list_dir':
      return only('DirectoryPath') && text(args.DirectoryPath)
        ? semantic('listing',{path:args.DirectoryPath},'Projected directory enumeration as a native shell listing. Source ordering and metadata remain in the result.')
        : historical('Extended directory queries retain their original result.');
    case 'replace_file_content':
    case 'multi_replace_file_content':
      return historical('Line-bounded replacements, multi-edit chunks and lint/artifact side effects retain their source constraints.');
    default:
      return historical('This Antigravity tool has no verified receiver equivalent. Its completed call remains archived.');
  }
}
