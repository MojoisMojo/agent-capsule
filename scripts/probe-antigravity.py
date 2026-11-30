#!/usr/bin/env python3
"""Read-only, bounded Antigravity Desktop shape probe. Outputs no observed strings."""
import argparse
import collections
import json
import os
import re
import signal
import shutil
import tempfile
import sqlite3
from pathlib import Path
from urllib.parse import urlsplit,unquote

UUID = re.compile(r'(?:[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|[0-9a-fA-F]{32})\Z')
SOURCES = ('USER_EXPLICIT','MODEL','SYSTEM')
TYPES = ('USER_INPUT','PLANNER_RESPONSE','GENERIC','VIEW_FILE','CODE_ACTION','RUN_COMMAND','SYSTEM_MESSAGE','ERROR_MESSAGE','CHECKPOINT')
STATUSES = ('DONE','ERROR','RUNNING','PENDING')
FIELDS = 'step_index source type status created_at content model input_tokens cache_read_tokens output_tokens thinking tool_calls media error truncated_fields'.split()
ARGS = {
    'view_file':'AbsolutePath StartLine EndLine IsSkillFile',
    'read_file':'Path StartLine EndLine ByteOffset', 'write_file':'Path Content Append Overwrite ArtifactMetadata',
    'edit_file':'Path Target Replacement ArtifactMetadata',
    'write_to_file':'TargetFile CodeContent Overwrite Description IsArtifact ArtifactMetadata',
    'replace_file_content':'TargetFile Instruction Description AllowMultiple TargetContent ReplacementContent StartLine EndLine TargetLintErrorIds',
    'multi_replace_file_content':'TargetFile Instruction Description ReplacementChunks TargetLintErrorIds ArtifactMetadata',
    'list_dir':'DirectoryPath','grep_search':'SearchPath Query IsRegex CaseInsensitive Includes MatchPerLine',
    'find_by_name':'SearchDirectory Pattern Type Excludes Extensions FullPath MaxDepth',
    'run_command':'CommandLine Cwd WaitMsBeforeAsync RunPersistent RequestedTerminalID toolSummary IsDaemon NotificationTimeoutSeconds',
}
COLUMNS = {
    'conversation_summaries':'conversation_id title preview step_count workspace_uris status source project_id agent_name parent_conversation_id nesting_depth last_modified_time last_user_input_time last_user_input_step_index group_id raw_summary not_fully_idle killed',
    'conversation_parents':'conversation_id parent_id',
    'trajectory_meta':'trajectory_id cascade_id trajectory_type source',
    'trajectory_metadata_blob':'id data',
    'steps':'idx step_type status step_format has_subtrajectory step_payload metadata permissions task_details render_info error_details',
    'gen_metadata':'idx data size','executor_metadata':'idx data','parent_references':'idx data','battle_mode_infos':'idx data',
}
TAGS=('USER_REQUEST','user_request','editor_state','user_information','environment_details','workspace_information','ADDITIONAL_METADATA','environment_context','system-reminder')

def shape(v):
    if isinstance(v,bool):return 'boolean'
    if isinstance(v,dict):return 'object'
    if isinstance(v,list):return 'array'
    if isinstance(v,str):return 'string'
    if isinstance(v,(int,float)):return 'number'
    return 'null'

def safe(root,path):
    return path.is_file() and path.resolve()==root.resolve()/path.relative_to(root)

def sample_db(path, tables, report):
    conn=sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True,timeout=0.1)
    try:
        conn.execute('PRAGMA trusted_schema=OFF')
        for name in tables:
            # Never evaluate host views, virtual tables, export raw DDL or blobs.
            row=conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone()
            if not row or not re.match(r'\s*CREATE\s+TABLE\s',row[0] or '',re.I):continue
            report['tables'][name]=sorted(field[1] for field in conn.execute('PRAGMA table_info('+name+')') if field[1] in COLUMNS[name].split())
            if name=='conversation_summaries' and 'workspace_uris' in report['tables'][name]:
                for (value,) in conn.execute('SELECT CASE WHEN length(workspace_uris)<=65536 THEN workspace_uris END FROM conversation_summaries LIMIT 8'):
                    kind=shape(value)
                    if isinstance(value,bytes):kind='blob'
                    if isinstance(value,str):
                        if value.startswith('file://'):kind='single-file-uri'
                        else:
                            try:parsed=json.loads(value)
                            except ValueError:pass
                            else:
                                if isinstance(parsed,list) and all(isinstance(x,str) and x.startswith('file://') for x in parsed):
                                    kind='one-file-uri-in-json-array' if len(parsed)==1 else 'other-file-uri-array'
                    report['workspaceUriShapes'][kind]+=1
            if name=='steps' and 'step_format' in report['tables'][name]:
                for (fmt,) in conn.execute('SELECT step_format FROM steps LIMIT 32'):
                    report['stepFormats'][str(fmt) if type(fmt) is int and 0<=fmt<32 else 'other']+=1
    finally:conn.close()

def selected_ids(root,index,workspace,report):
    if not safe(root,index):return set()
    desired=workspace.resolve()
    # Copy a stable committed main+WAL generation. SQLite can create SHM only
    # inside this private temporary directory, never inside the live profile.
    with tempfile.TemporaryDirectory(prefix='capsule-probe-') as d:
        target=Path(d)/'index.db'
        paths=[index,Path(str(index)+'-wal')]
        def stamps():
            return [(p.stat().st_ino,p.stat().st_size,p.stat().st_mtime_ns) if safe(root,p) else None for p in paths]
        before=stamps()
        for p,out,st in zip(paths,[target,Path(str(target)+'-wal')],before):
            if st is not None:shutil.copyfile(p,out)
        if before!=stamps():raise RuntimeError()
        conn=sqlite3.connect(target)
        try:
            conn.execute('PRAGMA trusted_schema=OFF')
            conn.execute('PRAGMA query_only=ON')
            report['immutableBaseOnly']=False
            columns={row[1] for row in conn.execute('PRAGMA table_info(conversation_summaries)')}
            report['tables']['conversation_summaries']=sorted(columns.intersection(COLUMNS['conversation_summaries'].split()))
            ids=set()
            for ident,raw in conn.execute("SELECT conversation_id,CASE WHEN typeof(workspace_uris)='text' AND length(workspace_uris)<=65536 THEN workspace_uris END FROM conversation_summaries"):
                if not isinstance(ident,str) or not UUID.fullmatch(ident) or not isinstance(raw,str):continue
                try:
                    uris=[raw] if raw.startswith('file://') else json.loads(raw)
                except ValueError:continue
                if not isinstance(uris,list):continue
                for uri in uris:
                    if not isinstance(uri,str) or not uri.startswith('file://'):continue
                    u=urlsplit(uri)
                    if u.netloc not in ('','localhost') or u.query or u.fragment:continue
                    if Path(unquote(u.path)).resolve()==desired:
                        ids.add(ident)
                        encoding='single-file-uri' if raw.startswith('file://') else 'one-file-uri-in-json-array' if len(uris)==1 else 'other-file-uri-array'
                        report['workspaceUriShapes'][encoding]+=1
                        break
            return ids
        finally:conn.close()

def probe(root,workspace=None,conversation=None):
    report={'version':1,'profilePresent':root.is_dir(),'immutableBaseOnly':True,'indexWalPresent':False,
            'tables':{},'workspaceUriShapes':collections.Counter(),'stepFormats':collections.Counter(),
            'fields':{},'stepShapes':collections.Counter(),'toolShapes':{},'envelopes':[],
            'sampledFullMirrors':0,'rows':0,'boundedOrIncomplete':False}
    if not root.is_dir():return report
    root=root.resolve()
    ix=root/'conversation_summaries.db';report['indexWalPresent']=safe(root,root/'conversation_summaries.db-wal')
    if workspace is not None and conversation is not None:raise ValueError()
    if conversation is not None and not UUID.fullmatch(conversation):raise ValueError()
    selected=({conversation} if conversation else selected_ids(root,ix,workspace,report) if workspace is not None else None)
    report['selection']='conversation' if conversation else 'workspace' if workspace is not None else 'bounded-sample'
    # A scoped probe never samples arbitrary workspace rows from the index.
    if selected is None and safe(root,ix):sample_db(ix,('conversation_summaries','conversation_parents'),report)
    brain=root/'brain'
    if not brain.is_dir() or brain.resolve()!=brain:return report
    tags=set()
    def candidates():
        if selected is not None:
            yield from (brain/id for id in sorted(selected)[:3])
            return
        with os.scandir(str(brain)) as entries:
            for entry in entries:yield Path(entry.path)
    for i,entry in enumerate(candidates()):
        if i>=256 or report['sampledFullMirrors']>=3:report['boundedOrIncomplete']=True; break
        if not UUID.fullmatch(entry.name) or not entry.is_dir() or entry.is_symlink():continue
        db=root/'conversations'/(entry.name+'.db')
        if safe(root,db):sample_db(db,tuple(k for k in COLUMNS if k not in ('conversation_summaries','conversation_parents')),report)
        path=entry/'.system_generated/logs/transcript_full.jsonl'
        if not safe(root,path):continue
        report['sampledFullMirrors']+=1
        with path.open('rb') as f:
            for _ in range(32):
                line=f.readline(256*1024+1)
                if not line:break
                if not line.endswith(b'\n') or len(line)>256*1024:report['boundedOrIncomplete']=True;break
                row=json.loads(line)
                if not isinstance(row,dict):report['boundedOrIncomplete']=True;break
                report['rows']+=1
                key='/'.join(row[k] if isinstance(row.get(k),str) and row[k] in allowed else 'other'
                             for k,allowed in [('source',SOURCES),('type',TYPES),('status',STATUSES)])
                report['stepShapes'][key]+=1
                for k in FIELDS:
                    if k in row:report['fields'].setdefault(k,collections.Counter())[shape(row[k])]+=1
                calls=row.get('tool_calls',[])
                for c in calls[:20] if isinstance(calls,list) else []:
                    if not isinstance(c,dict):continue
                    name=c.get('name')
                    if not isinstance(name,str) or name not in ARGS:name='other'
                    out=report['toolShapes'].setdefault(name,{})
                    args=c.get('args')
                    out['container']=shape(args)
                    if isinstance(args,dict):
                        for k in ARGS.get(name,'').split():
                            if k in args:out[k]=shape(args[k])
                if row.get('source')=='USER_EXPLICIT' and isinstance(row.get('content'),str):
                    for tag in TAGS:
                        if '<'+tag+'>' in row['content']:tags.add(tag)
            else:report['boundedOrIncomplete']=True
    report['envelopes']=sorted(tags)
    return report

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',type=Path,default=Path.home()/'.gemini'/'antigravity')
    group=parser.add_mutually_exclusive_group()
    group.add_argument('--workspace',type=Path,help='Only sample conversations whose indexed local file URI matches this project.')
    group.add_argument('--conversation',help='Select one known brain directory by its UUID or 32 hexadecimal digits.')
    args=parser.parse_args()
    def expired(*_args):raise TimeoutError()
    signal.signal(signal.SIGALRM,expired);signal.alarm(4)
    try:print(json.dumps(probe(args.root,args.workspace,args.conversation),sort_keys=True))
    except (ValueError,OSError,RuntimeError,sqlite3.Error) as error:
        print(json.dumps({'version':1,'diagnostic':type(error).__name__}))
        raise SystemExit(1)
    finally:signal.alarm(0)
