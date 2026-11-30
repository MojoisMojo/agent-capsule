"""The Desktop app-server is the listing/history oracle. No model or API key."""
import json
import queue
import subprocess
import sys
import threading

binary, session_id, cwd, expected_json = sys.argv[1:]
expected = json.loads(expected_json)
p = subprocess.Popen([binary, "app-server", "--listen", "stdio://"], cwd=cwd,
                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
answers = queue.Queue()
def read():
    try:
        for line in p.stdout:
            answers.put(json.loads(line))
    finally:
        answers.put(None)
threading.Thread(target=read, daemon=True).start()
sequence = 0
def rpc(method, params):
    global sequence
    sequence += 1
    p.stdin.write(json.dumps(dict(id=sequence, method=method, params=params)) + "\n")
    p.stdin.flush()
    while True:
        value = answers.get(timeout=10)
        if value is None:
            raise RuntimeError("Host exited: " + p.stderr.read()[-800:])
        if value.get("id") != sequence:
            continue
        if "error" in value:
            raise ValueError(method + ": " + json.dumps(value["error"]))
        return value["result"]

def contents(turns):
    pairs = {}
    for turn in turns:
        users = [part["text"] for item in turn["items"] if item["type"] == "userMessage"
                 for part in item["content"] if part["type"] == "text"]
        replies = [item["text"] for item in turn["items"] if item["type"] == "agentMessage"]
        assert len(users) == len(replies) == 1, (users, replies)
        pairs[users[0]] = replies[0]
    return pairs

try:
    rpc("initialize", {"clientInfo":{"name":"capsule_regression","version":"1"},
                       "capabilities":{"experimentalApi":True}})
    for params in ({}, {"cwd":cwd}):
        assert session_id in {row["id"] for row in rpc("thread/list", params)["data"]}, "Missing sidebar entry"
    thread = rpc("thread/read", {"threadId":session_id, "includeTurns":True})["thread"]
    assert thread["id"] == session_id and thread["modelProvider"] == "vault-provider", thread.get("modelProvider")
    if thread["turns"]:
        assert contents(thread["turns"]) == dict(expected), "Incomplete native thread/read body"
    # Ask for a single turn per page to exercise receiver hydration across a
    # cursor. A repeated cursor or a duplicated/missing turn fails the case.
    turns, cursors = [], set()
    params = {"threadId":session_id, "limit":1,"itemsView":"full"}
    while True:
        page = rpc("thread/turns/list", params)
        turns.extend(page["data"])
        cursor = page.get("nextCursor")
        if cursor is None:
            assert len(turns) == len(expected) and len(cursors) >= len(expected)-1
            assert contents(turns) == dict(expected)
            break
        assert cursor not in cursors and len(cursors) <= len(expected)
        cursors.add(cursor)
        params["cursor"] = cursor
    assert rpc("thread/resume", {"threadId":session_id})["thread"]["id"] == session_id
    print(json.dumps({"sidebar": True, "turns": len(expected), "pages": len(cursors)+1,
                      "nativeHistory": "turn-pages", "resumed": True}))
finally:
    p.stdin.close()
    try:
        p.wait(timeout=3)
    except subprocess.TimeoutExpired:
        p.kill()
        p.wait()
