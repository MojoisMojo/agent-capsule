"""Query the native CLI's initial index-only picker without repairing rollouts."""
import json
import queue
import subprocess
import sys
import threading

binary, session_id, cwd = sys.argv[1:4]
p = subprocess.Popen([binary, "app-server", "--listen", "stdio://", "--disable", "apps"],
                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
answers = queue.Queue()

def read():
    for line in p.stdout:
        answers.put(json.loads(line))
    answers.put(None)

threading.Thread(target=read, daemon=True).start()
sequence = 0

def rpc(method, params):
    global sequence
    sequence += 1
    p.stdin.write(json.dumps(dict(id=sequence, method=method, params=params)) + "\n")
    p.stdin.flush()
    while True:
        answer = answers.get(timeout=15)
        if answer is None:
            raise RuntimeError("Native app-server exited")
        if answer.get("id") != sequence:
            continue
        if "error" in answer:
            raise RuntimeError(json.dumps(answer["error"]))
        return answer["result"]

try:
    rpc("initialize", {"clientInfo": {"name": "capsule_index_test", "version": "1"},
                       "capabilities": {"experimentalApi": True}})
    if sys.argv[4:] == ["warm"]:
        rpc("thread/list", {"cwd": cwd, "currentAccountOnly": True, "useStateDbOnly": False})
    page = rpc("thread/list", {"cwd": cwd, "currentAccountOnly": True,
                               "includedThreadIds": [session_id], "useStateDbOnly": True})
    thread = next((row for row in page["data"] if row["id"] == session_id), None)
    result = {"indexed": thread is not None}
    if sys.argv[4:] == ["name"] and thread:
        result["name"] = thread.get("name")
    print(json.dumps(result))
finally:
    p.stdin.close()
    try:
        p.wait(timeout=3)
    except subprocess.TimeoutExpired:
        p.kill()
        p.wait()
