"""Inspect synthetic imported context through official native APIs, without a turn."""
import json
import queue
import subprocess
import sys
import threading

binary, session_id, cwd = sys.argv[1:]
process = subprocess.Popen(
    [binary, "app-server", "--listen", "stdio://", "--disable", "apps"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
)
answers = queue.Queue()


def read():
    for line in process.stdout:
        answers.put(json.loads(line))
    answers.put(None)


threading.Thread(target=read, daemon=True).start()
sequence = 0


def rpc(method, params):
    global sequence
    sequence += 1
    process.stdin.write(json.dumps(dict(id=sequence, method=method, params=params)) + "\n")
    process.stdin.flush()
    while True:
        reply = answers.get(timeout=15)
        if reply is None:
            raise RuntimeError("Native app-server exited")
        if reply.get("id") == sequence:
            if "error" in reply:
                raise RuntimeError(json.dumps(reply["error"]))
            return reply["result"]


def listed():
    page = rpc("thread/list", dict(
        cwd=cwd, currentAccountOnly=True, includedThreadIds=[session_id], useStateDbOnly=True,
    ))
    return any(row["id"] == session_id for row in page["data"])


try:
    rpc("initialize", dict(
        clientInfo=dict(name="capsule_imported_context_test", version="1"),
        capabilities=dict(experimentalApi=True),
    ))
    before = rpc("thread/read", dict(threadId=session_id, includeTurns=True))["thread"]
    indexed_before = listed()
    resumed = rpc("thread/resume", dict(threadId=session_id, cwd=cwd))["thread"]
    after = rpc("thread/read", dict(threadId=session_id, includeTurns=True))["thread"]
    print(json.dumps(dict(
        indexedBeforeResume=indexed_before, indexedAfterResume=listed(),
        turnsBefore=[turn["status"] for turn in before["turns"]],
        turnsResumed=[turn["status"] for turn in resumed["turns"]],
        turnsAfter=[turn["status"] for turn in after["turns"]],
        modelRequests=0,
    )))
finally:
    process.stdin.close()
    try:
        process.wait(timeout=3)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
