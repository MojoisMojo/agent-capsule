import {defaultAttachDestination,type ConflictAction} from '../src/attach.ts';
import {contentFlags,saveSettings} from '../src/save-options.ts';
import {withBundle} from '../src/bundle-view.ts';
import {existsSync} from 'node:fs';
import {inspectImage,diffImages} from '../src/inspect.ts';
import {auditShare,readDenyTerms} from '../src/share-audit.ts';
import {collectStore} from '../src/gc.ts';
import type {Store} from '../src/store.ts';
import {workspaceFilter} from '../src/workspace-mode.ts';

export const workflowHelp=[
  '/cap save [1|id|1,3|1-5|-n N|-rn N|--from <image>] [--share] [-t <name>] [-o <file.capsule>]',
  '  -c, --chat text|calls|full    -w, --workspace none|used|git|all',
  '  -s, --skills none|local|auto  -p, --paths keep|remap|mask',
  '  --turns 1,3-5 · -I, --include <path> · -X, --exclude <path> · --dir <dir>',
  '  Defaults are full / git or used / local / keep. --share starts with text / none / auto / remap.',
  '  Override any dimension. Use -w none -I <file> to add individual files.',
  '/cap load <name|file|url> --attach <dir> [--into <new-dir>] [--on-conflict fail|backup|skip-workspace]',
  '/cap inspect <name|file> | /cap diff <left> <right> | /cap audit <name|file> [--deny-terms <file>]',
  '  With -X, -s none or path rewriting, Git restores require the saved HEAD.',
  '/cap store gc [--prune-incoming] [--dry-run]',
].join('\n');

export const workflowFlags={
  'include-ephemeral':{type:'boolean'}, 'strict-symlinks':{type:'boolean'}, 'verify-all':{type:'boolean'}, 'no-stat-cache':{type:'boolean'},
  ...contentFlags, include:{type:'string',multiple:true,short:'I'}, exclude:{type:'string',multiple:true,short:'X'},
  leaf:{type:'string'},
  attach:{type:'string'},into:{type:'string',short:'d'},'on-conflict':{type:'string'},
  'deny-terms':{type:'string'},'prune-incoming':{type:'boolean'},'dry-run':{type:'boolean'},
} as const;
type Values=Partial<{
  'include-ephemeral':boolean;'strict-symlinks':boolean;'verify-all':boolean;'no-stat-cache':boolean;
  workspace:string;chat:string;skills:string;paths:string;share:boolean;include:string[];exclude:string[];leaf:string;turns:string;attach:string;into:string;
  'on-conflict':string;'deny-terms':string;'prune-incoming':boolean;'dry-run':boolean;
}>;

export function workflowSettings(command:string,values:Values,path:(text:string)=>string) {
  const rules:Record<keyof Values,string[]>={
    'include-ephemeral':['save','fork','plan','move'], 'strict-symlinks':['save','fork','plan','move'],
    'verify-all':['save','fork','move','plan'],'no-stat-cache':['save','fork','move','plan'],
    workspace:['save','plan','move'],include:['save','plan','move'],exclude:['save','plan','move'],
    chat:['save'],skills:['save'],paths:['save'],share:['save'],leaf:['save'],turns:['save'],
    attach:['load'],into:['load','move'],'on-conflict':['load'],'deny-terms':['audit'],'prune-incoming':['store'],'dry-run':['store'],
  };
  for(const [key,allowed] of Object.entries(rules))if(values[key as keyof Values]!==undefined&&!allowed.includes(command))throw new Error('--'+key+' requires '+allowed.join(' or '));
  const settings=saveSettings(values);
  workspaceFilter(settings.workspaceMode??'used',values.include,values.exclude);
  const save={workspaceMode:settings.workspaceMode,content:command==='save'||command==='plan'&&settings.workspaceMode?settings.content:undefined,leaf:values.leaf,includeEphemeral:!!values['include-ephemeral'],strictSymlinks:!!values['strict-symlinks'],
    include:values.include,exclude:values.exclude,statCache:!(values['verify-all']||values['no-stat-cache'])};
  const onConflict=values['on-conflict'] as ConflictAction|undefined;
  if(onConflict&&!['fail','backup','skip-workspace'].includes(onConflict))throw new Error('Invalid --on-conflict choice');
  if(onConflict&&!values.attach)throw new Error('--on-conflict requires --attach in /cap load');
  const attach=values.attach?path(values.attach):undefined;
  const destination=attach?(values.into?path(values.into):defaultAttachDestination(attach)):undefined;
  return {save,attach,onConflict,destination};
}

type WorkflowValues=Values & {ref?:string;output?:string;out?:string;base?:string;store?:string};
export async function runWorkflowCommand(store:Store,command:string,args:string[],values:WorkflowValues,path:(text:string)=>string) {
  const count=(n:number)=>{if(args.length!==n)throw new Error(workflowHelp);};
  let result:unknown;
  switch(command){
    case 'inspect':case 'audit':{
      count(1);
      const denyTerms=values['deny-terms']?readDenyTerms(path(values['deny-terms'])):undefined;
      const inspect=(view:Store,image:string)=>command==='inspect'?inspectImage(view,image):auditShare(view,image,{denyTerms});
      const file=path(args[0]);
      result=/\.(?:capsule|agb)$/i.test(file)&&existsSync(file)
        ? await withBundle(file,values.store?store:undefined,inspect) : inspect(store,args[0]);
      break;
    }
    case 'diff':count(2);result=diffImages(store,args[0],args[1]);break;
    case 'store':count(1);if(args[0]!=='gc')throw new Error(workflowHelp);
      result=collectStore(store,{pruneIncoming:values['prune-incoming'],dryRun:values['dry-run']});break;
    default:return undefined;
  }
  return JSON.stringify(result,null,2);
}
