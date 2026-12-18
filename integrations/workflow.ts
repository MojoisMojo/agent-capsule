import {defaultAttachDestination,type ConflictAction} from '../src/attach.ts';
import {distill} from '../src/distill.ts';
import {createBundle} from '../src/bundle.ts';
import {withBundle} from '../src/bundle-view.ts';
import {existsSync} from 'node:fs';
import {inspectImage,diffImages} from '../src/inspect.ts';
import {auditShare,readDenyTerms} from '../src/share-audit.ts';
import {collectStore} from '../src/gc.ts';
import type {Store} from '../src/store.ts';
import {workspaceFilter,type WorkspaceMode} from '../src/workspace-mode.ts';

export const workflowHelp=[
  '/cap save [1|id|1,3|1-5|-n N|-rn N] [-t <name>] [-o <file.capsule>] [-w git|used|skills|none|full] [-I <path>] [-X <path>] [--include-ephemeral] [--strict-symlinks] [--verify-all]',
  '/cap distill <source> [new-name] [--leaf <id>] [--turns 1,3-5] [--workspace-mode skeleton|none|full] [--include <path>] [--public -o <file>]',
  '/cap load <name|file|url> --attach <dir> [--into <new-dir>] [--on-conflict fail|backup|skip-workspace]',
  '/cap inspect <name|file> | /cap diff <left> <right> | /cap audit-share <name|file> [--deny-terms <file>]',
  '/cap store gc [--prune-incoming] [--dry-run]',
].join('\n');

export const workflowFlags={
  'include-ephemeral':{type:'boolean'}, 'strict-symlinks':{type:'boolean'}, 'verify-all':{type:'boolean'}, 'no-stat-cache':{type:'boolean'},
  'workspace-mode':{type:'string',short:'w'}, include:{type:'string',multiple:true,short:'I'}, exclude:{type:'string',multiple:true,short:'X'},
  leaf:{type:'string'},turns:{type:'string'},
  'max-tool-output-bytes':{type:'string'},attach:{type:'string'},into:{type:'string',short:'d'},'on-conflict':{type:'string'},
  'deny-terms':{type:'string'},'prune-incoming':{type:'boolean'},'dry-run':{type:'boolean'},
} as const;
type Values=Partial<{
  'include-ephemeral':boolean;'strict-symlinks':boolean;'verify-all':boolean;'no-stat-cache':boolean;
  'workspace-mode':string;include:string[];exclude:string[];leaf:string;turns:string;'max-tool-output-bytes':string;attach:string;into:string;
  'on-conflict':string;'deny-terms':string;'prune-incoming':boolean;'dry-run':boolean;
}>;

export function workflowSettings(command:string,values:Values,path:(text:string)=>string) {
  const rules:Record<keyof Values,string[]>={
    'include-ephemeral':['save','fork','plan','share','move'], 'strict-symlinks':['save','fork','plan','share','move'],
    'verify-all':['save','fork','move','plan'],'no-stat-cache':['save','fork','move','plan'],
    'workspace-mode':['save','distill','plan','move'],include:['save','distill','plan','move'],exclude:['save','plan','move'],
    leaf:['distill'],turns:['distill'],'max-tool-output-bytes':['distill'],
    attach:['load'],into:['load','move'],'on-conflict':['load'],'deny-terms':['audit-share','save','export','push','distill'],'prune-incoming':['store'],'dry-run':['store'],
  };
  for(const [key,allowed] of Object.entries(rules))if(values[key as keyof Values]!==undefined&&!allowed.includes(command))throw new Error('--'+key+' requires '+allowed.join(' or '));
  const workspaceMode=(values['workspace-mode']??(command==='distill'?'skeleton':'full')) as WorkspaceMode;
  workspaceFilter(workspaceMode,values.include,values.exclude);
  const save={workspaceMode,includeEphemeral:!!values['include-ephemeral'],strictSymlinks:!!values['strict-symlinks'],
    include:values.include,exclude:values.exclude,statCache:!(values['verify-all']||values['no-stat-cache'])};
  const onConflict=values['on-conflict'] as ConflictAction|undefined;
  if(onConflict&&!['fail','backup','skip-workspace'].includes(onConflict))throw new Error('Invalid --on-conflict choice');
  if(onConflict&&!values.attach)throw new Error('--on-conflict requires --attach in /cap load');
  const attach=values.attach?path(values.attach):undefined;
  const destination=attach?(values.into?path(values.into):defaultAttachDestination(attach)):undefined;
  return {save,attach,onConflict,destination};
}

type WorkflowValues=Values & {ref?:string;output?:string;out?:string;base?:string;public?:boolean;store?:string};
export async function runWorkflowCommand(store:Store,command:string,args:string[],values:WorkflowValues,save:{workspaceMode:WorkspaceMode;include?:string[]},path:(text:string)=>string) {
  const count=(n:number)=>{if(args.length!==n)throw new Error(workflowHelp);};
  let result:unknown;
  switch(command){
    case 'inspect':case 'audit-share':{
      count(1);
      const denyTerms=values['deny-terms']?readDenyTerms(path(values['deny-terms'])):undefined;
      const inspect=(view:Store,image:string)=>command==='inspect'?inspectImage(view,image):auditShare(view,image,{denyTerms});
      const file=path(args[0]);
      result=/\.(?:capsule|agb)$/i.test(file)&&existsSync(file)
        ? await withBundle(file,values.store?store:undefined,inspect) : inspect(store,args[0]);
      break;
    }
    case 'diff':count(2);result=diffImages(store,args[0],args[1]);break;
    case 'distill':{
      if(args.length<1||args.length>2)throw new Error(workflowHelp);
      if(args[1]&&values.ref&&args[1]!==values.ref)throw new Error('Conflicting distill names');
      const distilled=distill(store,args[0],{...save,ref:values.ref??args[1],leaf:values.leaf,turns:values.turns,
        maxToolOutputBytes:values['max-tool-output-bytes']!==undefined?Number(values['max-tool-output-bytes']):undefined});
      const output=values.output??values.out;
      if(output){
        const archive=path(output);
        const bundle=await createBundle(store,distilled.image,archive,values.base,{
          public:values.public,denyTerms:values['deny-terms']?readDenyTerms(path(values['deny-terms'])):undefined,
        });
        result={...distilled,archive,bundle};
      }else result=distilled;
      break;
    }
    case 'store':count(1);if(args[0]!=='gc')throw new Error(workflowHelp);
      result=collectStore(store,{pruneIncoming:values['prune-incoming'],dryRun:values['dry-run']});break;
    default:return undefined;
  }
  return JSON.stringify(result,null,2);
}
