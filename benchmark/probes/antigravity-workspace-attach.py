"""Run under Capsule's scripts/sandbox-test.ts --local-network with a fresh HOME.
Arguments are official agy, Bun, and the product checkout (prebuilt or source CLI).
Only synthetic markers and boolean outcomes leave the isolated test workspace.
"""
import hashlib
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

root = Path(os.environ['AGENT_GO_TEST_TMP'])
agy, bun, product = map(Path, sys.argv[1:4])
sender, receiver, home = [root / name for name in ('sender', 'receiver', 'identity')]
for path in (sender, receiver, home):
    path.mkdir()
subprocess.run(['git', 'init', '-q', str(receiver)], check=True)
env = dict(os.environ, HOME=str(home), TMPDIR=str(root), TMP=str(root), TEMP=str(root), XDG_CONFIG_HOME=str(home/'.config'),
           GEMINI_API_KEY='fictional-loopback-only')
profile = home / '.gemini/antigravity-cli'
profile.mkdir(parents=True)
(profile/'settings.json').write_text(json.dumps({'modelProvider':'gemini','trustedWorkspaces':[str(receiver)]}))
skill = sender/'.pi/skills/review-notes'
skill.mkdir(parents=True)
rule_marker, skill_marker = 'synthetic-orchard-rule-41', 'synthetic-orchard-skill-92'
(sender/'AGENTS.md').write_text('Use the term '+rule_marker+' in examples.')
(skill/'SKILL.md').write_text('---\nname: review-notes\ndescription: Check '+skill_marker+'.\n---\nRead the draft.')
fixture = product/'test/regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/native/pi.jsonl'
session = root/'session.jsonl'
session.write_text(fixture.read_text().replace('/fixture/workspace', str(sender)))

def cap(*args):
    command = [str(bun), str(product/'src/cli.ts'), *map(str,args),'--store', str(root/'cas'),'--json']
    return json.loads(subprocess.check_output(command, cwd=sender, env=env))

bundle = root/'example.capsule'
cap('save','-w','full','--harness','pi','--workspace',sender,'--session',session,'-o',bundle)
attached = cap('load',bundle,'--to','antigravity','--attach',receiver,'--into',root/'receipt')
requests = []
class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        body = json.loads(raw)
        text = json.dumps(body, ensure_ascii=False)
        requests.append({'bodySha256':hashlib.sha256(raw).hexdigest(), 'rule': rule_marker in text, 'skill': skill_marker in text,
                         'excerpt': '示例占位符已保留。' in text})
        reply = {'candidates':[{'index':0, 'finishReason':'STOP', 'content':{'role':'model','parts':[{'text':'Fixture complete.'}]}}]}
        data = ('data: '+json.dumps(reply)+'\n\n').encode()
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

server = ThreadingHTTPServer(('127.0.0.1',0),Endpoint)
threading.Thread(target=server.serve_forever,daemon=True).start()
env['GOOGLE_GEMINI_BASE_URL'] = 'http://127.0.0.1:'+str(server.server_port)
try:
    outcome = subprocess.run([agy,'-p','Continue the review.', '--output-format','json'],
        cwd=receiver, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=35)
finally:
    server.shutdown()
    server.server_close()
print(json.dumps({'host':'agy 1.5.20','binarySha256':hashlib.sha256(agy.read_bytes()).hexdigest(),'surface':'CLI','transport':'loopback',
    'mode':attached['mode'],'nativeExit':outcome.returncode,'requests':requests},indent=2))
sys.exit(int(outcome.returncode!=0 or not requests or not all(r['rule'] and r['skill'] and r['excerpt'] for r in requests)))
