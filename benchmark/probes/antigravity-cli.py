"""Exercise a pinned agy binary and Capsule in a fresh profile with loopback Gemini.

Run under the product's scripts/sandbox-test.ts --pty --local-network, with
read access to agy, Python and Bun, and write access to a new receipts parent.
Pass MODE FRESH_DIRECTORY AGY BUN LIB_CLI. Supported modes: read, caller, eject.
The read and caller modes retain structured host evidence. The eject mode also
checks the emitted Pi session for the business turn and omitted control turn.
"""
import argparse
import hashlib
import json
import os
import shlex
import sqlite3
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BUSINESS = 'Remember the synthetic project apricot-47.'
CONTROL = 'Handoff this synthetic conversation to Pi.'
FILE_CONTENT = 'Fictional fixture bytes for Antigravity.'
CHECK_CALLER = """from pathlib import Path
import json, os, sqlite3
home = Path.home()/'.gemini'/'antigravity-cli'
cid = os.environ['ANTIGRAVITY_CONVERSATION_ID']
tid = os.environ['ANTIGRAVITY_TRAJECTORY_ID']
with sqlite3.connect((home/'conversations'/(cid+'.db')).as_uri()+'?mode=ro',uri=True) as db:
    pairs = db.execute('select trajectory_id,cascade_id from trajectory_meta').fetchall()
with sqlite3.connect((home/'conversation_summaries.db').as_uri()+'?mode=ro',uri=True) as db:
    parent,depth = db.execute('select parent_conversation_id,nesting_depth from conversation_summaries where conversation_id=?',(cid,)).fetchone()
print(json.dumps({'cwdIsWorkspace':Path.cwd()==Path(__file__).resolve().parent,
                  'idsDiffer':cid!=tid,'nativePairMatches':(tid,cid) in pairs,
                  'root':not parent and depth==0}))
"""


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, text, mime):
        body = text.encode()
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        assert self.path.split('?')[0].endswith(':streamGenerateContent')
        contents = request['contents']
        self.server.counts.append(len(contents))
        self.server.markers.append(BUSINESS in json.dumps(contents))
        self.server.roles.append([item['role'] for item in contents])
        parts = [{'text': 'Saved the synthetic answer.'}]
        if len(self.server.counts) == 2:
            tools = {f['name']: f for t in request['tools'] for f in t.get('functionDeclarations', [])}
            for name in ('read_file', 'write_file', 'edit_file', 'run_command'):
                args = tools[name].get('parameters') or tools[name]['parametersJsonSchema']
                self.server.grammar[name] = {
                    'required': args['required'], 'properties': sorted(args['properties'])
                }
            parts = [{'functionCall': self.server.call}]
        response = {'candidates': [{'index': 0, 'finishReason': 'STOP',
                       'content': {'role': 'model', 'parts': parts}}]}
        self.reply('data: '+json.dumps(response)+'\n\n', 'text/event-stream')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=['read', 'caller', 'eject'])
    for field in ('directory', 'agy', 'bun', 'cli'):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    if not os.environ.get('AGENT_GO_TEST_TMP'):
        raise SystemExit('Use scripts/sandbox-test.ts --local-network --pty with fictional fixtures.')
    root = args.directory.resolve()
    root.mkdir(mode=0o700)
    profile = root/'.gemini'/'antigravity-cli'
    profile.mkdir(parents=True)
    project = root/'project'
    project.mkdir()
    subprocess.run(['git', 'init', '-q', str(project)], check=True)
    env = dict(os.environ, HOME=str(root), CAPSULE_HOME=str(root/'capsule'),
               PI_CODING_AGENT_DIR=str(root/'pi'), XDG_CONFIG_HOME=str(root/'.config'),
               CAPSULE_ANTIGRAVITY_HOME=str(profile), GEMINI_API_KEY='fixture-local-only')
    subprocess.run([args.bun, args.cli, 'setup', '--antigravity', '--json'],
                   env=env, cwd=project, check=True, stdout=subprocess.DEVNULL)
    settings = {'modelProvider': 'gemini', 'trustedWorkspaces': [str(project)]}
    if args.mode == 'read':
        filename = project/'fixture.txt'
        filename.write_text(FILE_CONTENT)
        call = {'name': 'read_file', 'args': {'Path': str(filename)}}
    else:
        if args.mode == 'caller':
            filename = project/'scope.py'
            filename.write_text(CHECK_CALLER)
            command = shlex.join([sys.executable, str(filename)])
        else:
            command = shlex.join([str(root/'capsule/bin/cap'), 'eject', '--harness',
                                 'antigravity', '--to', 'pi', '--allow-active-caller-turn', '--json'])
        settings['permissions'] = {'allow': ['command('+command+')']}
        call = {'name': 'run_command', 'args': {'CommandLine': command,
                 'toolSummary': 'Inspect fictional fixture', 'WaitMsBeforeAsync': 5000}}
    (profile/'settings.json').write_text(json.dumps(settings))
    server = ThreadingHTTPServer(('127.0.0.1', 0), Endpoint)
    server.counts, server.roles, server.markers, server.grammar = [], [], [], {}
    server.call = call
    env['GOOGLE_GEMINI_BASE_URL'] = 'http://127.0.0.1:%d' % server.server_port
    threading.Thread(target=server.serve_forever, daemon=True).start()

    def invoke(*opts):
        subprocess.run([args.agy, *opts, '--output-format', 'json'], check=True,
                       env=env, cwd=project, stdout=subprocess.DEVNULL, timeout=35)

    try:
        invoke('-p', BUSINESS)
        trajectory, = list((profile/'conversations').glob('*.db'))
        invoke('--conversation', trajectory.stem, '-p', CONTROL)
    finally:
        server.shutdown()
        server.server_close()
    mirror = profile/'brain'/trajectory.stem/'.system_generated/logs/transcript_full.jsonl'
    rows = [json.loads(line) for line in mirror.read_text().splitlines()]
    result = next(r for r in rows if r['source'] == 'MODEL' and r['type'] == 'GENERIC')
    output = result['content']
    receipt = {'version': '1.5.20', 'case': args.mode, 'provider': 'loopback',
               'nativeTool': call['name'], 'toolStatus': result['status'],
               'nativeReopenReceivedBusinessTurn': all(server.markers),
               'providerContentsCounts': server.counts, 'providerRoles': server.roles,
               'fullTranscriptSha256': hashlib.sha256(mirror.read_bytes()).hexdigest(),
               'toolGrammar': server.grammar}
    if args.mode == 'read':
        receipt['readFixture'] = FILE_CONTENT in output
        passed = receipt['readFixture']
    elif args.mode == 'caller':
        observed = json.loads(output.split('Command output:', 1)[1])
        receipt['caller'] = observed
        passed = all(observed.values())
    else:
        sessions = list((root/'pi'/'sessions').rglob('*.jsonl'))
        restored = sessions[0].read_text() if len(sessions) == 1 else ''
        receipt.update(commandExitZero='Command exited with code 0.' in output,
                       registeredPiSessions=len(sessions), businessTurnInPi=BUSINESS in restored,
                       controlTurnExcluded=CONTROL not in restored)
        passed = receipt['commandExitZero'] and receipt['businessTurnInPi'] and receipt['controlTurnExcluded']
    (root/'receipt.json').write_text(json.dumps(receipt, indent=2)+'\n')
    print(json.dumps(receipt))
    return 0 if passed and len(server.counts) == 3 and all(server.markers) else 1


if __name__ == '__main__':
    raise SystemExit(main())
