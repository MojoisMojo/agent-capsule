import {harnessSummary} from './cli-images.ts';
import {byteSize} from './cli-progress.ts';
import {shellWord} from './cli-paths.ts';
import {displayText,pairs,table,theme,wrap,type Display,type Pair} from './cli-ui.ts';
import {harnessCatalog} from './harnesses/catalog.ts';
import {hostIntegrations} from './harnesses/install-registry.ts';
import type {doctor} from './doctor.ts';
import type {inspectImage,diffImages} from './inspect.ts';
import type {planWorkspace} from './plan.ts';
import type {auditShare} from './share-audit.ts';
import type {collectStore} from './gc.ts';
import type {Store} from './store.ts';
import type {fork} from './image.ts';
import type {transferImage} from './image-transfer.ts';

const short=(digest:string)=>digest.slice(0,12);
const details=(rows:Pair[],view:Display)=>pairs(rows,view.columns??80,theme(view.color).dim);
const previewLimit=8;

function list(entries:string[],view:Display,total=entries.length){
  const lines=entries.slice(0,previewLimit).flatMap(entry=>wrap(displayText(entry),view.columns??80,'  ','    '));
  const remaining=total-Math.min(entries.length,previewLimit);
  if(remaining>0)lines.push(theme(view.color).dim('  … '+remaining+' more · see --json'));
  return lines;
}

export function storeText(report:ReturnType<Store['fsck']> & {path?:string;initialized?:boolean},view:Display){
  const t=theme(view.color);
  const title=report.initialized===false?t.dim('Store not initialized (empty)'):
    report.valid?t.status('✓ Store healthy'):t.status('✗ Store integrity check failed');
  const rows:Pair[]=[
    ['Objects',`${report.objects} verified · ${report.unreferenced} unreferenced`],
    ['Refs',`${Object.keys(report.refs).length} named · ${report.temporaryRefs.length} temporary · ${report.locks.length} locks`],
  ];
  if(report.path)rows.push(['Path',displayText(report.path)]);
  return [title,...details(rows,view),...list(report.errors,view).map(t.status)].join('\n');
}

export function doctorText(report:ReturnType<typeof doctor>,view:Display){
  const t=theme(view.color);
  const {runtime,platform,codecs,integrations,store,sandbox}=report;
  const dshIssue=integrations.dshIssues?.[integrations.dshProfile];
  const configured=(name:keyof typeof hostIntegrations)=>name==='dsh'?integrations.dshPlugin:
    name==='pi-roam'?integrations.piRoamPlugin && integrations.piRoamSkill:
    integrations[hostIntegrations[name].healthField];
  let ready=0,missing=0,unavailable=0;
  const clients=report.harnesses.map(item=>{
    const {name,installed,compatibility,version}=item;
    if(name==='t3code'){
      if(compatibility==='compatible')ready++;
      else if(installed)unavailable++;
      return [harnessCatalog[name].displayName,'—',compatibility,installed?'receive via Claude or Codex':'· not detected'];
    }
    const active=configured(name);
    if(installed){
      if(active)ready++;
      else missing++;
    }
    const state=name==='dsh' && dshIssue?'! check plugin':
      !installed?'· not detected':active?'✓ installed':
      name==='pi-roam' && integrations.piRoamSkill?'! skill only':
      name==='pi-roam' && integrations.piRoamPlugin?'! plugin only':'! needs setup';
    return [harnessCatalog[name].displayName+(name==='dsh'?' ('+integrations.dshProfile+')':''),displayText(version??'—'),compatibility,state];
  });
  const tools=Object.entries(sandbox.tools).map(([name,path])=>name+(path?' found':' missing'));
  const lines=[t.heading('Environment'),...details([
    ['Runtime',`${runtime.name} ${runtime.version} · ${platform.os} ${platform.arch}`],
    ['Codecs',`SQLite ${codecs.sqlite} · Zstd ${codecs.zstd}`],
    ['Launcher',integrations.launcherPath?'ready':'not detected'],
  ],view),'',t.heading('Harnesses'),...table([
    {label:'HARNESS'},
    {label:'VERSION',max:20},{label:'COMPATIBILITY'},
    {label:'INTEGRATION',style:value=>value.startsWith('·')?t.dim(value):t.status(value)},
  ],clients,view),
    '',...wrap(`${ready} configured · ${missing} need${missing===1?'s':''} setup · ${clients.length-ready-missing-unavailable} not detected${unavailable?` · ${unavailable} unavailable`:''}`,view.columns??80)];
  for(const client of report.harnesses)if(client.name==='t3code'&&'reason' in client&&client.reason)
    lines.push(...wrap(displayText(client.reason),view.columns??80));
  if(missing>(dshIssue?1:0)){
    lines.push(t.status('→ cap setup'));
    const needs=(id:keyof typeof hostIntegrations)=>!configured(id)&&report.harnesses.some(item=>item.name===id&&item.installed);
    if(needs('pi-roam'))lines.push(t.status('→ For Pi Roam, run "cap setup --pi-roam" and apply or restart the selected Pi.'));
    if(!dshIssue && needs('dsh'))lines.push(t.status('→ For DeepSeek Harness Desktop, quit Desktop once and run "cap setup --dsh-desktop" (or add agent-capsule via Plugins → Add Plugin); for Web, run "cap setup --dsh-profile web".'));
    if(needs('pi'))lines.push(t.status('→ For Pi, run "cap setup --pi" (or "pi install npm:agent-capsule").'));
  }
  for(const [profile,reason] of Object.entries(integrations.dshIssues??{}))
    lines.push(...wrap('DSH '+(profile==='web'?'Web':'Desktop')+' — '+reason,view.columns??80));
  lines.push('',storeText(store,view),'',t.heading('Sandbox'),
    ...details([
      ['Runtime',sandbox.runtimeInstalled?'installed':'not installed'],
      ['Tools',tools.join(' · ')||'none checked'],
      ['Boundary',sandbox.boundaryTested?'tested':'not tested'],
    ],view));
  return lines.join('\n');
}

export function planText(plan:ReturnType<typeof planWorkspace>,view:Display){
  const t=theme(view.color);
  const rows:Pair[]=[];
  const warnings:string[]=[];
  for(const [name,part] of Object.entries(plan.summary)){
    if(!part)continue;
    const label=name==='projectSkills'?'Project skills':name==='resources'?'Resources':'Workspace';
    rows.push([label,`${part.files} files · ${byteSize(part.selectedBytes)} logical · ${part.excludedPaths} excluded paths`]);
    if(part.largeFiles.length){
      warnings.push(t.status('! '+label+' · '+part.largeFiles.length+' large files'),
        ...list(part.largeFiles.slice(0,previewLimit).map(file=>byteSize(file.bytes)+'  '+file.path),view,part.largeFiles.length));
    }
  }
  const cas=plan.estimatedAdditionalCAS;
  if(cas.bytes!==null)rows.push(['Extra storage',`${byteSize(cas.bytes)} · ${cas.objects} new objects (workspace and resources only)`]);
  const lines=[t.heading('Workspace preview · '+plan.workspaceMode),...details(rows,view),...warnings];
  if(cas.bytes===null)lines.push(...wrap('→ Add --estimate-cas to estimate extra storage.',view.columns??80).map(t.status));
  return lines.join('\n');
}

export function inspectText(report:ReturnType<typeof inspectImage>,view:Display){
  const t=theme(view.color);
  const labels=Object.entries(report.tools).sort(([,a],[,b])=>b-a).map(([tool,count])=>count+' × '+tool);
  const collection=report.kind==='collection';
  const lines=[t.heading((collection?'Collection ':'Image ')+short(report.id)),...details([
    ['Source',collection?report.sessionCount+' sessions · '+harnessSummary(report.harnesses):
      harnessCatalog[report.harness].displayName+' · '+displayText(report.harnessVersion)],
    ['Project',displayText(report.cwd)],
    ['Scope',`${report.workspaceMode??'full'} · ${report.workspaceFiles} files`],
    ['History',`${report.turns} turns · ${report.objects} objects`],
  ],view)];
  if(collection)lines.push('',t.heading('Sessions'),...list(report.members.map((member,i)=>
    (i+1)+'  '+member.harness+' · '+member.title+' · '+member.turns+' turns'),view));
  if(labels.length)lines.push('',t.heading('Tool calls'),...list(labels,view));
  if(report.skills.length)lines.push('',t.heading('Skill files'),...list(report.skills,view));
  return lines.join('\n');
}

export function diffText(report:ReturnType<typeof diffImages>,view:Display){
  const t=theme(view.color);
  const {from,to,lineage,turns,tools}=report;
  const changed=(value:boolean)=>value?'changed':'unchanged';
  const lines=[t.heading(short(from)+' → '+short(to)),...details([
    ['Common ancestor',lineage.commonAncestor?short(lineage.commonAncestor):'none'],
    ['Turns',`${turns.before} → ${turns.after} (+${turns.added} / -${turns.removed})`],
    ['System prompt',changed(report.systemPromptChanged)],
    ['Context header',changed(report.contextHeaderChanged)],
  ],view)];
  const changes:string[]=[];
  for(const name of new Set([...Object.keys(tools.before),...Object.keys(tools.after)])){
    const before=tools.before[name]??0,after=tools.after[name]??0;
    if(before!==after)changes.push(`${name}  ${before} → ${after}`);
  }
  if(changes.length)lines.push('',t.heading('Tool calls'),...list(changes,view));
  for(const [label,files] of [['Workspace files',report.workspace],['Skill files',report.skills]] as const){
    const {added,removed,modified}=files;
    const counts=`+${added.length} / -${removed.length} / ~${modified.length}`;
    lines.push('',t.heading(label+'  '+counts));
    for(const [mark,paths,style] of [['+',added,t.ok],['-',removed,t.err],['~',modified,t.warn]] as const){
      lines.push(...list(paths.slice(0,previewLimit).map(path=>mark+' '+path),view,paths.length).map(style));
    }
  }
  return lines.join('\n');
}

export function auditText(report:ReturnType<typeof auditShare>,view:Display){
  const t=theme(view.color);
  // The audit limits the number of stored examples. Counts cover the full scan.
  const total=Object.values(report.counts).reduce((sum,n)=>sum+n,0);
  const lines=[report.passed?t.status('✓ Share audit passed'):t.status('✗ Share audit blocked · '+total+' findings'),
    ...wrap(`${report.scannedFiles} files · ${report.scannedObjects} objects scanned`,view.columns??80)];
  if(!report.passed){
    const rows=report.findings.slice(0,previewLimit).map(item=>[
      item.rule,item.plane,item.path?displayText(item.path):short(item.object),
    ]);
    lines.push('',...table([{label:'RULE',style:t.dim},{label:'SCOPE'},{label:'PATH / OBJECT',max:64}],rows,view));
    if(total>rows.length)lines.push(t.dim(`Showing ${rows.length} of ${total} findings · see --json`));
  }
  return lines.join('\n');
}

export function gcText(report:ReturnType<typeof collectStore>,view:Display){
  const t=theme(view.color);
  const lines=[report.dryRun?t.heading('Store GC · dry run'):t.heading('Store GC'),
    ...details([
      ['Reachable',report.reachableObjects+' objects'],
      [report.dryRun?'Would remove':'Removed',`${report.orphanObjects} orphan objects · ${byteSize(report.orphanBytes)}`],
      ['Graph seal',byteSize(report.sealBytes)],
      ['Expired transfers',String(report.expiredIncoming)],
    ],view)];
  if(report.objectSweepDeferred)lines.push(t.status('! Object sweep deferred · '+report.activeUploads+' active uploads'));
  return lines.join('\n');
}

export function unlockText(report:ReturnType<Store['unlock']>,view:Display){
  const t=theme(view.color);
  const status=report.removed?t.status('✓ Lock removed'):t.dim('No lock removed');
  return status+' · '+displayText(report.name)+' · '+report.state;
}

function loadHint(name:string,store:string|undefined,view:Display){
  const command='cap load '+shellWord(name)+(store?' --store '+shellWord(store):'');
  return displayText(command)===command?[theme(view.color).status('→ '+command)]:[];
}

export function transferText(report:Awaited<ReturnType<typeof transferImage>>,view:Display,
  direction:'push'|'pull',endpoint:string,ref:string,store?:string){
  const t=theme(view.color),push=direction==='push';
  // Never echo URL credentials, signed queries or fragments.
  const address=URL.canParse(endpoint)?new URL(endpoint):undefined;
  const location=address?.host?address.protocol+'//'+address.host+address.pathname:endpoint;
  return [t.status('✓ '+(push?'Pushed ':'Pulled ')+displayText(ref))+t.dim(' · '+short(report.image)),
    ...details([
      [push?'To':'From',displayText(location)],
      ['Transferred',`${byteSize(report.transferredBytes)} · ${report.transferredObjects} objects`],
    ],view),...(push?[]:loadHint(ref,store,view))].join('\n');
}

export function derivedText(report:ReturnType<typeof fork>,view:Display,ref?:string,store?:string){
  const t=theme(view.color);
  const label=ref?displayText(ref)+' · '+short(report.image):short(report.image);
  return [t.status('✓ Forked '+label),...details([['Source',short(report.parent)]],view),
    ...loadHint(ref??report.image,store,view)].join('\n');
}
