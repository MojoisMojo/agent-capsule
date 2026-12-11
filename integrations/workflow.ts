import {defaultAttachDestination,type ConflictAction} from '../src/attach.ts';
import {distill} from '../src/distill.ts';
import {inspectImage,diffImages} from '../src/inspect.ts';
import {auditShare,readDenyTerms} from '../src/share-audit.ts';
import {collectStore} from '../src/gc.ts';
import type {Store} from '../src/store.ts';
import {workspaceFilter,type WorkspaceMode} from '../src/workspace-mode.ts';

export const workflowHelp=[
  '/cap pack [name] --workspace-mode full|skeleton|none [--include relative/path] [--include-ephemeral] [--strict-symlinks] [--verify-all | --no-stat-cache]',
  '/cap distill <source> <new-name> [--leaf id] [--turns 1,3-5] [--max-tool-output-bytes 16384] [--include relative/path]',
  '/cap load <name> --attach <existing-project> [--into <new-state-dir>] [--on-conflict fail|backup|skip-workspace]',
  '/cap inspect <name> | /cap diff <left> <right> | /cap audit-share <name> [--deny-terms file]',
  '/cap store gc [--prune-incoming] [--dry-run]',
].join('\n');

export const workflowFlags={
  'include-ephemeral':{type:'boolean'}, 'strict-symlinks':{type:'boolean'}, 'verify-all':{type:'boolean'}, 'no-stat-cache':{type:'boolean'},
  'workspace-mode':{type:'string'}, include:{type:'string',multiple:true}, leaf:{type:'string'},turns:{type:'string'},
  'max-tool-output-bytes':{type:'string'},attach:{type:'string'},into:{type:'string'},'on-conflict':{type:'string'},
  'deny-terms':{type:'string'},'prune-incoming':{type:'boolean'},'dry-run':{type:'boolean'},
} as const;
type Values=Partial<{
  'include-ephemeral':boolean;'strict-symlinks':boolean;'verify-all':boolean;'no-stat-cache':boolean;
  'workspace-mode':string;include:string[];leaf:string;turns:string;'max-tool-output-bytes':string;attach:string;into:string;
  'on-conflict':string;'deny-terms':string;'prune-incoming':boolean;'dry-run':boolean;
}>;

export function workflowSettings(command:string,values:Values,path:(text:string)=>string) {
  const rules:Record<keyof Values,string[]>={
    'include-ephemeral':['save','fork','plan','export'], 'strict-symlinks':['save','fork','plan','export'],
    'verify-all':['save','fork','migrate','plan'],'no-stat-cache':['save','fork','migrate','plan'],
    'workspace-mode':['save','distill'],include:['save','distill'],leaf:['distill'],turns:['distill'],'max-tool-output-bytes':['distill'],
    attach:['load'],into:['load'],'on-conflict':['load'],'deny-terms':['audit-share'],'prune-incoming':['store'],'dry-run':['store'],
  };
  for(const [key,allowed] of Object.entries(rules))if(values[key as keyof Values]!==undefined&&!allowed.includes(command))throw new Error('--'+key+' requires '+allowed.join(' or '));
  const workspaceMode=(values['workspace-mode']??(command==='distill'?'skeleton':'full')) as WorkspaceMode;
  workspaceFilter(workspaceMode,values.include);
  const save={workspaceMode,includeEphemeral:!!values['include-ephemeral'],strictSymlinks:!!values['strict-symlinks'],include:values.include,statCache:!(values['verify-all']||values['no-stat-cache'])};
  const onConflict=values['on-conflict'] as ConflictAction|undefined;
  if(onConflict&&!['fail','backup','skip-workspace'].includes(onConflict))throw new Error('Invalid --on-conflict choice');
  if((values.into!==undefined||onConflict)&&!values.attach)throw new Error('--into and --on-conflict require --attach in /cap load');
  const attach=values.attach?path(values.attach):undefined;
  const destination=attach?(values.into?path(values.into):defaultAttachDestination(attach)):undefined;
  return {save,attach,onConflict,destination};
}

export function runWorkflowCommand(store:Store,command:string,args:string[],values:Values,save:{workspaceMode:WorkspaceMode;include?:string[]},path:(text:string)=>string) {
  const count=(n:number)=>{if(args.length!==n)throw new Error(workflowHelp);};
  let result:unknown;
  switch(command){
    case 'inspect':count(1);result=inspectImage(store,args[0]);break;
    case 'diff':count(2);result=diffImages(store,args[0],args[1]);break;
    case 'audit-share':count(1);result=auditShare(store,args[0],{denyTerms:values['deny-terms']?readDenyTerms(path(values['deny-terms'])):undefined});break;
    case 'distill':count(2);result=distill(store,args[0],{...save,ref:args[1],leaf:values.leaf,turns:values.turns,
      maxToolOutputBytes:values['max-tool-output-bytes']!==undefined?Number(values['max-tool-output-bytes']):undefined});break;
    case 'store':count(1);if(args[0]!=='gc')throw new Error(workflowHelp);
      result=collectStore(store,{pruneIncoming:values['prune-incoming'],dryRun:values['dry-run']});break;
    default:return undefined;
  }
  return JSON.stringify(result,null,2);
}
