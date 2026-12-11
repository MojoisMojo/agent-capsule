"""Drive the real CLI through a pseudoterminal with synthetic fixtures only."""
import errno
import fcntl
import http.server
import json
import os
import pty
import re
import select
import shutil
import struct
import subprocess
import sys
import termios
import time
import threading

spec = json.loads(sys.stdin.read())
server = None
url = None
http_requests = 0
if spec.get("httpArchive"):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            global http_requests
            http_requests += 1
            with open(spec["httpArchive"], "rb") as file:
                data = file.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = "http://127.0.0.1:" + str(server.server_port) + "/synthetic.capsule"

master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 200, 0, 0))
argv = [part.replace("{{capsule-url}}", url or "") for part in spec["argv"]]
child = subprocess.Popen(argv, cwd=spec["cwd"], env=spec["env"],
                         stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
transcript = bytearray()
deadline = time.monotonic() + 15


def read_output():
    ready, _, _ = select.select([master], [], [], 0.05)
    if not ready:
        return
    try:
        chunk = os.read(master, 65536)
    except OSError as error:
        if error.errno == errno.EIO:
            return
        raise
    transcript.extend(chunk)
    if len(transcript) > 2_000_000:
        raise RuntimeError("The synthetic CLI transcript exceeded its limit")


try:
    offset = 0
    for step in spec.get("steps", []):
        wanted = step["wait"].encode()
        while wanted not in transcript[offset:]:
            if time.monotonic() >= deadline or child.poll() is not None:
                raise RuntimeError("CLI did not reach " + step["wait"] + "\n" + transcript.decode(errors="replace"))
            read_output()
        # A complete render and raw-mode setup precede simulated keyboard input.
        time.sleep(0.03)
        offset = len(transcript)
        for directory in step.get("assertEmptyDirectories", []):
            if any(files for _, _, files in os.walk(directory)):
                raise RuntimeError("Expected no native files before continuing")
        if step.get("copyFile"):
            shutil.copyfile(step["copyFile"]["from"], step["copyFile"]["to"])
        if step.get("replaceDirectory"):
            change = step["replaceDirectory"]
            os.rename(change["path"], change["moveTo"])
            if change.get("target"):
                os.symlink(change["target"], change["path"])
            else:
                os.mkdir(change["path"])
        if step.get("appendPath"):
            with open(step["appendPath"], "a") as file:
                file.write("\n")
        keys = step["keys"].replace("{{capsule-url}}", url or "")
        os.write(master, keys.encode())
    while child.poll() is None:
        if time.monotonic() >= deadline:
            raise RuntimeError("CLI did not exit\n" + transcript.decode(errors="replace"))
        read_output()
    for _ in range(4):
        read_output()
    output = transcript.decode(errors="replace")
    output = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", output).replace("\r", "")
    print(json.dumps({"code": child.returncode, "transcript": output, "httpRequests": http_requests}))
finally:
    if child.poll() is None:
        child.kill()
        child.wait()
    os.close(master)
    if server:
        server.shutdown()
        server.server_close()
