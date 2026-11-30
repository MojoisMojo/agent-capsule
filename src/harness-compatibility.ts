// The application version identifies a candidate reader. Structural validation
// of each native record still decides whether a particular log is admissible.
import type {Harness} from './types.ts';

export const verifiedVersions = {pi:'1.5.2', dsh:'0.2.2-rc.3', codex:'0.135.0', claude:'2.1.332'} as const;

export function versionTier(harness:Harness, version:unknown) {
  if(!Object.hasOwn(verifiedVersions,harness))return 'unsupported';
  const baseline=verifiedVersions[harness as keyof typeof verifiedVersions];
  if (version===baseline) return 'verified-exact';
  if (typeof version!=='string') return 'unsupported';
  // The producer version is a label, not the on-disk schema version.
  // Every candidate still passes the host's format and lifecycle validators.
  const identifier = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
  return version.length <= 128 && identifier.test(version) ? 'compatible-structural' : 'unsupported';
}

export const nativeExtensions=['message-metadata','tool-annotations','telemetry-event','ignorable-event'] as const;
export type NativeExtension=typeof nativeExtensions[number];

export function recordExtension(target:{nativeExtensions?:NativeExtension[]}, feature:NativeExtension) {
  const features=target.nativeExtensions ??= [];
  if (!features.includes(feature)) features.push(feature);
}

// Inspect unknown records before dropping them from the portable prompt.
// A nested typed payload can carry history operations even when its outer
// event only advertises UI state.
const semanticFields = new Set((
  'role message messages content text input_text output_text encrypted_content thinking reasoning ' +
  'call_id tool_call_id tool_use_id arguments input output result results tool_calls tool_use tool_result ' +
  'replacement_history history history_base items item num_turns operations delta ops patch ' +
  'parent_id parent_uuid logical_parent_uuid request_ref api_block_index is_compact_summary compact_metadata ' +
  'schema_version rollout_version command commands prompt tool tool_name tools calls args invocation ' +
  'payload_bytes ciphertext frame surface_op body user_body agent_body blob binary encoded bytes ' +
  'cmd argv shell script executable code stdin stdout stderr instruction instructions turns conversation'
).split(' '));

function normalized(value:string):string {
  return value.replace(/([a-z0-9])([A-Z])/g,'$1_$2').replace(/[-.]/g,'_').toLowerCase();
}
function semanticKind(value:string):boolean {
  return /(?:^|[^a-z0-9])(?:user|assistant|developer|invocation|mutation|surface|prompt|message|messages|reasoning|history|compaction|compact|compacted|checkpoint|barrier|rollback|rolled_back|rewind|truncate|replace|replacement|delete|reset|call|result|output|turn|step|task|tool_use|tool_call|session_meta)(?:[^a-z0-9]|$)/.test(normalized(value));
}

// Accept categorical fields and counters. Unlabelled strings can be chat
// text, opaque encoded content or a positional tool command.
const labels=new Set(('type kind subtype event operation action op status state level theme label peer server source effort ' +
  'created_at updated_at timestamp unit category color channel mode version').split(' '));

export function peripheralMetadata(kind:unknown,fields:Record<string,unknown>):boolean {
  if(typeof kind!=='string' || !/^[a-zA-Z][a-zA-Z0-9_.:-]{0,127}$/.test(kind) || semanticKind(kind))return false;
  function inspect(value:unknown,depth:number,key?:string):boolean {
    if(typeof value==='string')return !!key && labels.has(key) && /^[a-zA-Z0-9_.:+-]{1,128}$/.test(value);
    if(!value || typeof value!=='object')return true;
    if(depth>32)return false;
    if(Array.isArray(value))return value.every(v=>inspect(v,depth+1));
    return Object.entries(value).every(([key,child])=>{
      const field=normalized(key);
      if(semanticFields.has(field))return false;
      if(['type','kind','subtype','event','operation','action','op'].includes(field) && typeof child==='string' && semanticKind(child))return false;
      return inspect(child,depth+1,field);
    });
  }
  return inspect(fields,0);
}

export class PeripheralEventLog {
  private count=0;
  private kinds=new Set<string>();
  record(kind:string) {
    this.count++;
    if(this.kinds.size<8)this.kinds.add(kind);
  }
  get present():boolean { return this.count>0; }
  notes():string[] {
    return this.count ? [`Retained ${this.count} peripheral record(s) in the native archive. Prompt view omits metadata such as ${[...this.kinds].join(', ')}.`] : [];
  }
}
