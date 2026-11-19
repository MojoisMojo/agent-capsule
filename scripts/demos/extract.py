"""Produce portable, allow-listed footage from the unabridged recorder files.

python3 scripts/demos/extract.py RELAY_DIR DEVICE_DIR MENTOR_DIR
Raw receipts remain on the recording machines. Physical paths and auth never enter the output.
"""
import hashlib
import json
import pathlib
import sys

ASSETS = pathlib.Path(__file__).resolve().parents[2] / 'docs/assets/demos'
def read(folder, name):
    return json.loads((folder / name).read_bytes())

def verify_receipt(folder, label, src):
    raw=(folder/(label+'.stdout')).read_bytes()
    assert src['stdoutSha256']==hashlib.sha256(raw).hexdigest(), label
    assert json.loads(raw)==src['output'], label
    assert read(folder,label+'.command.json')=={k:src[k] for k in ('command','elapsedMs','stdoutSha256')}, label

def receipt(src, fields):
    return {k: src[k] for k in ('command','elapsedMs','stdoutSha256')} | {
        'fields': {k: src['output'][k] for k in fields}
    }

def fields(record, *names):
    return ['"' + k + '": ' + json.dumps(record['fields'][k],ensure_ascii=False) for k in names]

def scene(tag, title, actor, commands, output, metric, detail, compact=None):
    return dict(tag=tag,title=title,actor=actor,commands=commands,output=output,
                metric=metric,detail=detail,compact=compact or output)

def emit(r,m,d=None):
    h=read(r,'hero-recording.json')
    legs=h['legs']; hops=[receipt(x,['transferredBytes','transferredObjects','reachableObjects']) for x in h['hops']]
    for name,hop in zip(('pi','dsh'),h['hops']):verify_receipt(r,'migrate-'+name,hop)
    for leg in legs:
        raw=(r/leg['harness']/'runtime-result.json').read_bytes()
        assert hashlib.sha256(raw).hexdigest()==leg['receipt']
    co,pi,ds=legs
    call=lambda leg,name:next(x for x in leg['calls'] if x['name']==name)['args']
    result=lambda leg,name:next(x['content'][0]['text'] for x in leg['results'] if x['id']==next(c['id'] for c in leg['calls'] if c['name']==name))
    patch=call(co,'apply_patch')['input'].splitlines()
    edit=result(pi,'edit').strip(); write=result(pi,'write').strip()
    summary=[s for s in result(ds,'bash').splitlines() if s.strip() in ['4 pass','0 fail'] or s.startswith('Ran 4 tests')]
    assert len(summary)==3 and all(hop['migrationModelCalls']==0 for hop in h['hops'])
    def hop_frame(index,tag,title):
        q=hops[index]
        return scene(tag,title,'shell',[q['command']],fields(q,'transferredBytes','transferredObjects'),
            f"{q['elapsedMs']} ms", 'wall clock · 0 migration LLM tokens')
    hero={'file':'demo-hero-relay.svg','anchor':'cross-harness-relay','name':'Cross-harness relay','os':'macOS · native replay',
          'caption':'One slug fix, three native harnesses. A scripted provider drives the real tools. Both CLI migrations ran with model access closed.',
          'receipts':{'migrations':hops,'nativeSha256':[l['receipt'] for l in legs],'migrationModelCalls':[x['migrationModelCalls'] for x in h['hops']]},
          'scenes':[
            scene('CODEX CLI','Patch the first module','native · apply_patch',[call(co,'exec_command')['cmd']],
                  patch[1:2]+patch[3:5], '1 hunk', 'Codex native patch · src/slug/core.mjs',patch[3:5]),
            hop_frame(0,'CODEX → PI','Carry the checkpoint into Pi'),
            scene('PI','Finish the edit and add coverage','native · edit / write',[],[edit,write],
                  '2 files','Pi native edit + regression test', [call(pi,'edit')['path'],call(pi,'write')['path']]),
            hop_frame(1,'PI → DSH','Hand the test suite to DSH'),
            scene('DEEPSEEK HARNESS','Run the tests and check Git','native · bash',[call(ds,'bash')['command']],summary,
                  '4 pass','DSH native shell · 0 fail',summary[:2])
          ]}
    v=read(m,'mentor-recording.json')
    for key,label in [('distill','distill'),('audit','audit'),('load','attach')]:
        verify_receipt(m,label,v[key])
    distilled=receipt(v['distill'],['sourceTurns','selectedTurns','foldedToolResults'])
    audit=receipt(v['audit'],['passed','scannedObjects','scannedFiles','findings'])
    attach=receipt(v['load'],['harness','activatedResources'])
    assert audit['fields']['passed'] and not audit['fields']['findings'] and v['draftAbsent'] and v['skillActivated']
    mentor={'file':'demo-mentor-distill.svg','anchor':'mentor-distillation','name':'Mentor distillation','os':'macOS · installed Pi extension',
        'caption':'Two teaching turns survive. The private draft and the third turn are excluded. A second native Pi attach verifies the skill and both rules in its next request.',
        'receipts':{'distill':distilled,'audit':audit,'attach':attach,
                    **{k:v[k] for k in ('migrationModelCalls','studentSha256','studentBytes','requestSha256','skillActivated','draftAbsent')}},
        'scenes':[
            scene('MENTOR / PI','Save the writing session','Pi slash command',[v['pluginCommand']],[],
                  '3 turns','two teaching turns + one private note'),
            scene('DISTILL','Keep the two teaching turns','shell',[distilled['command']],fields(distilled,'sourceTurns','selectedTurns'),
                  '2 of 3 turns','skeleton workspace · private draft excluded'),
            scene('AUDIT','Scan the template before sharing','shell',[audit['command']],fields(audit,'passed','scannedObjects','findings'),
                  '0 findings','built-in checks + private-draft deny term'),
            scene('ATTACH','Attach to an existing manuscript','shell',[attach['command']],
                  fields(attach,'harness')+['AGENTS.md','.agents/skills/citations'],
                  '22 B preserved','student_paper.tex · identical SHA-256',
                  ['AGENTS.md','.agents/skills/citations'])
        ]}
    docs=[hero]
    if d:
        src=read(d,'source-recording.json'); dst=read(d,'receiver-recording.json')
        for snapshot in src['snapshots']:
            verify_receipt(d,'push-'+snapshot['name'],snapshot['pushed'])
        verify_receipt(d,'push-repeat',src['repeat'])
        for key,label in [('base','pull-base'),('head','pull-head'),('repeat','pull-repeat'),('load','load')]:
            verify_receipt(d/'receiver-raw',label,dst[key])
        metric=['transferredBytes','transferredObjects','reachableObjects']
        pb,ph=[receipt(s['pushed'],metric) for s in src['snapshots']]
        repeat=receipt(src['repeat'],metric)
        pulls=[receipt(dst[k],['transferredBytes','transferredObjects']) for k in ('base','head','repeat')]
        load=receipt(dst['load'],['harness'])
        head=src['snapshots'][1]
        assert head['pushed']['output']['transferredBytes']==pulls[1]['fields']['transferredBytes'] and dst['os']=='linux'
        assert src['largeChunks']==src['reusedChunks'] and dst['retainedTurns']==258
        assert dst['results'][0]['isError']==False
        code=dst['results'][0]['content'][0]['text'].strip()
        device={'file':'demo-cross-device-sync.svg','anchor':'cross-device-sync','name':'Cross-device sync','os':'macOS → Linux · HTTP over SSH',
            'caption':('One GiB of deterministic high-entropy data, one edited source line, and 256 → 258 synthetic Pi turns. The macOS push used a loopback registry. Linux pulled its objects over an SSH-forwarded HTTP connection and executed native Pi read. '
                       f"The delta push sent {head['counters']['uploadedObjectBytes']:,} object bytes and {head['counters']['requestControlBytes']:,} control bytes ({head['counters']['uploadedObjectBytes']+head['counters']['requestControlBytes']:,} HTTP request-body bytes)."),
            'receipts':{'sourcePush':[pb,ph,repeat],'receiverPull':pulls,'receiverLoad':load,
                  'serverDelta':head['counters'],'largeFileBytes':src['assetBytes'],'gearChunks':src['largeChunks'],
                  'largeFileChunksReused':src['reusedChunks'],'platform':[dst['os'],dst['arch']],
                  'retainedTurns':dst['retainedTurns'],'receiverNativeTool':dst['calls'][0]['name'],'receiverResult':code},
            'scenes':[
              scene('MACOS / BASE','Push the first 256 turns','shell',[pb['command']],fields(pb,'transferredBytes','transferredObjects'),
                    '1 GiB dataset','macOS loopback HTTP registry · initial push'),
              scene('MACOS / DELTA','Change one line and add two turns','shell',[ph['command']],fields(ph,'transferredBytes','transferredObjects'),
                    f"{ph['elapsedMs']:,} ms", f"macOS push · {src['reusedChunks']}/{src['largeChunks']} large-file chunks reused"),
              scene('REPEAT PUSH','Push the same head again','shell',[repeat['command']],fields(repeat,'transferredBytes','transferredObjects'),
                    '0 object bytes','idempotent repeat · HTTP control traffic remains'),
              scene('LINUX / DELTA','Pull the two-turn update','shell',[pulls[1]['command']],fields(pulls[1],'transferredBytes','transferredObjects'),
                    f"{pulls[1]['fields']['transferredBytes']:,} B",'CAS object bodies · SSH-forwarded HTTP'),
              scene('LINUX / PI','Resume in the restored worktree','shell → Pi native read',[load['command']],['"path": "'+dst['calls'][0]['args']['path']+'"',code],
                    '258 turns','Pi native read · restored source file')
            ]}
        docs.append(device)
    docs.append(mentor)
    repo=ASSETS.parents[2]
    def digest(file):
        return hashlib.sha256(file.read_bytes()).hexdigest()
    captures=[
        (hero, [r/'hero-recording.json'], ['scripts/demos/capture-relay.ts','benchmark/relay/provider.ts','benchmark/native-coding/runtime.ts']),
        (mentor, [m/'mentor-recording.json'], ['scripts/demos/capture-mentor.ts','benchmark/probes/distribution-host.ts','lib/pi.js'])]
    if d:
        captures.append((device,[d/'source-recording.json',d/'receiver-recording.json'],
                         ['scripts/demos/device-source.ts','scripts/demos/device-receiver.ts','src/registry.ts']))
    for demo,inputs,code in captures:
        demo['provenance']={'recordingsSha256':{p.name:digest(p) for p in inputs},
            'sourceSha256':{f:digest(repo/f) for f in sorted(['src/cli.ts','scripts/demos/record.ts',*code])}}
    return docs

if __name__=='__main__':
    dirs=[pathlib.Path(p) for p in sys.argv[1:]]
    if len(dirs)!=3:raise SystemExit('Usage: extract.py RELAY_DIR DEVICE_DIR MENTOR_DIR')
    data=emit(dirs[0],dirs[2],dirs[1])
    (ASSETS/'recordings.json').write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
