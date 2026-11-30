"""Exercise Capsule from the official SDK's own shell, inside SRT, without an account.

Arguments: fresh writable directory, Bun executable, Capsule lib/cli.js.
Only the Desktop workspace index is supplied by the fixture. The SDK owns
both transcripts, the tool process, its caller identity and the conversation ID.
"""
import asyncio
import json
import os
import shlex
import sqlite3
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.metadata import version
from pathlib import Path

from google.antigravity import Agent, LocalOpenAIAgentConfig
from google.antigravity.hooks import policy

if not os.environ.get('AGENT_GO_TEST_TMP'):
    raise SystemExit('Run this native-shell probe under scripts/sandbox-test.ts --pty --local-network')
sdk_version = version('google-antigravity')
assert sdk_version == '0.1.24'

root, bun, cli = [Path(arg).resolve() for arg in sys.argv[1:]]
for name in ('home', 'app', 'save', 'project'):
    (root / name).mkdir(mode=0o700, parents=True, exist_ok=False)
project = root / 'project'
os.environ.update(HOME=str(root/'home'), CAPSULE_HOME=str(root/'capsule'),
                  CAPSULE_ANTIGRAVITY_HOME=str(root/'app'), PI_CODING_AGENT_DIR=str(root/'pi'))
subprocess.run([bun, cli, 'setup', '--antigravity', '--json'], cwd=project, check=True,
               stdout=subprocess.DEVNULL)
# A real project has its own root even when this experiment runs below a
# maintainer's Git checkout. Use an empty independent repository for that case.
subprocess.run(['git','init','-q',str(project)], check=True)
launcher = root / 'capsule/bin/cap'
command = shlex.join([str(launcher), 'eject', '--harness', 'antigravity', '--to', 'pi',
                      '--allow-active-caller-turn', '--json'])
business, control = 'Remember synthetic project APRICOT-47.', 'Move this synthetic conversation to Pi.'
requests, roles = [], []


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['content-length'])))
        assert self.path == '/v1/chat/completions' and req['stream']
        requests.append(len(req['messages']))
        roles.append(req['messages'][-1]['role'])
        if len(requests) == 2:
            assert 'run_command' in [t['function']['name'] for t in req['tools']]
            args = {'CommandLine': command, 'Cwd': str(project), 'WaitMsBeforeAsync': 4000}
            call = {'id':'synthetic-tool', 'index':0, 'type':'function',
                    'function':{'name':'run_command', 'arguments':json.dumps(args)}}
            message, reason = {'role':'assistant','tool_calls':[call]}, 'tool_calls'
        else:
            message, reason = {'role':'assistant','content':'Recorded.'}, 'stop'
        frames = ''.join('data: '+json.dumps({'id':'fixture','created':1,'model':'fixture',
            'object':'chat.completion.chunk','choices':[{'index':0,'delta':delta,'finish_reason':end}]})+'\n\n'
            for delta, end in [(message,None),({},reason)])
        body = (frames+'data: [DONE]\n\n').encode()
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def matching_command(args):
    return args.get('CommandLine') == command and args.get('Cwd') == str(project)


async def run():
    server = ThreadingHTTPServer(('127.0.0.1',0), Endpoint)
    threading.Thread(target=server.serve_forever,daemon=True).start()

    def config(**options):
        return LocalOpenAIAgentConfig(base_url='http://127.0.0.1:%d/v1' % server.server_port,
            model='fixture', policies=[policy.allow('run_command',when=matching_command),policy.deny_all()],
            workspaces=[str(project)],app_data_dir=str(root/'app'),save_dir=str(root/'save'),**options).lightweight()

    try:
        async with Agent(config()) as sender:
            async for _ in await sender.chat(business):
                pass
            session = sender.conversation_id
        assert session
        native_db = root/'save'/(session+'.db')
        with sqlite3.connect(native_db.as_uri()+'?mode=ro',uri=True) as db:
            ids = db.execute('SELECT trajectory_id, cascade_id FROM trajectory_meta').fetchall()
        assert ids == [(session, session)], 'Expected one native SDK root trajectory for its conversation ID'
        with sqlite3.connect(root/'app/conversation_summaries.db') as db:
            db.execute('CREATE TABLE conversation_summaries(conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, step_count INTEGER, status TEXT, not_fully_idle INTEGER, killed INTEGER)')
            db.execute('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?)',
                       (session,json.dumps([project.as_uri()]),2,'CASCADE_RUN_STATUS_BUSY',1,0))
        async with Agent(config(conversation_id=session)) as resumed:
            async for _ in await resumed.chat(control):
                pass
        files = list((root/'pi/sessions').rglob('*.jsonl'))
        assert len(files) == 1, 'native Pi session was not registered'
        records = [json.loads(line) for line in files[0].read_text().splitlines()]
        assert records[0]['cwd'] == str(project)
        payload = json.dumps(records,ensure_ascii=False)
        assert business in payload and control not in payload and command not in payload
        # Each request belongs to a native user turn or its completed tool receipt.
        assert roles == ['user', 'user', 'tool']
        assert requests == [2, 4, 6]
        print(json.dumps({'host':'google-antigravity','sdk':sdk_version,'target':'pi','index':'fixture','sdkRootIdsEqual':True,
                          'providerRequests':requests,'migrationRequests':len(roles)-3,'targetSessions':len(files),
                          'businessTurnRestored':True,'controlTurnOmitted':True,'workspaceBound':True}))
    finally:
        server.shutdown()


asyncio.run(asyncio.wait_for(run(),60))
