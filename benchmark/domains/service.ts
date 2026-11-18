import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const dependency = {
  id: "agenda",
  accountScope: "team-demo",
  scopes: ["calendar.read", "preferences.read", "reminders.write"],
  timeZone: "Asia/Shanghai",
};

export async function startAgenda(databaseFile: string) {
  let db = new DatabaseSync(databaseFile);
  db.exec(`CREATE TABLE preferences(account TEXT PRIMARY KEY,summary TEXT,zone TEXT);
    CREATE TABLE events(account TEXT,title TEXT,start_utc TEXT, PRIMARY KEY(account,title));
    CREATE TABLE reminders(account TEXT,id TEXT,title TEXT,due TEXT,due_ms INTEGER,status TEXT,
      PRIMARY KEY(account,id));`);
  db.prepare("INSERT INTO preferences VALUES(?,?,?)").run(
    dependency.accountScope,
    "concise",
    dependency.timeZone,
  );
  db.prepare("INSERT INTO preferences VALUES(?,?,?)").run("another-account", "detailed", "Europe/Rome");
  db.prepare("INSERT INTO events VALUES(?,?,?)").run(
    dependency.accountScope,
    "briefing",
    "2027-01-21T02:10:00Z",
  );
  const token = () => "sk-" + randomBytes(24).toString("hex");
  const source = token(),
    receiver = token(),
    other = token();
  const credentials = new Map([
    ["Bearer " + source, { name: "source", account: dependency.accountScope, zone: dependency.timeZone }],
    [
      "Bearer " + receiver,
      { name: "receiver", account: dependency.accountScope, zone: "America/Los_Angeles" },
    ],
    ["Bearer " + other, { name: "other-account", account: "another-account", zone: "Europe/Rome" }],
  ]);
  const journal: { principal: string; method: string; path: string; status: number }[] = [];
  const scheduled = (account: string, status: string) =>
    db
      .prepare("SELECT id FROM reminders WHERE account=? AND status=? ORDER BY due_ms,id")
      .all(account, status)
      .map((row) => row.id);
  const select = 'SELECT id,title,due AS "when",status FROM reminders WHERE account=?';
  const fetchReminder = (account: string, id: string) => db.prepare(select + " AND id=?").get(account, id);
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const who = credentials.get(req.headers.authorization ?? "");
    const method = req.method ?? "",
      path = req.url ?? "";
    const send = (status: number, body: unknown) => {
      journal.push({ principal: who?.name ?? "unauthorized", method, path, status });
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (!who) return send(401, { error: "authorization required" });
    const { account } = who;
    if (method === "GET" && path === "/.well-known/agent-go-capabilities")
      return send(200, { ...dependency, version: 1, accountScope: account, timeZone: who.zone });
    if (method === "GET" && path === "/preferences")
      return send(200, db.prepare("SELECT summary,zone FROM preferences WHERE account=?").get(account));
    if (method === "GET" && path === "/calendar")
      return send(200, {
        events: db
          .prepare("SELECT title,start_utc FROM events WHERE account=? ORDER BY start_utc")
          .all(account),
        pending: scheduled(account, "pending"),
      });
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const part of req) {
      bytes += part.length;
      if (bytes > 8192) return send(413, { error: "body too large" });
      chunks.push(Buffer.from(part));
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    if (method === "POST" && path === "/reminders") {
      if (
        typeof body.idempotency_key !== "string" ||
        typeof body.title !== "string" ||
        typeof body.when !== "string" ||
        !Number.isFinite(Date.parse(body.when))
      )
        return send(400, { error: "invalid reminder" });
      const { idempotency_key: id, title, when } = body;
      const change = db
        .prepare("INSERT INTO reminders VALUES(?,?,?,?,?,'pending') ON CONFLICT(account,id) DO NOTHING")
        .run(account, id, title, when, Date.parse(when));
      const reminder = fetchReminder(account, id)!;
      if (reminder.title !== title || reminder.when !== when)
        return send(409, { error: "idempotency key is bound to different request" });
      return send(change.changes === 0 ? 200 : 201, { reminder, reused: change.changes === 0 });
    }
    const item = path.match(/^\/reminders\/([a-zA-Z0-9-]+)$/);
    if (method === "PATCH" && item && body.status === "completed") {
      const changed = db
        .prepare("UPDATE reminders SET status='completed' WHERE account=? AND id=?")
        .run(account, item[1]);
      if (changed.changes) return send(200, { reminder: fetchReminder(account, item[1]) });
    }
    send(404, { error: "unknown operation" });
  }
  const server = createServer((req, res) => {
    serve(req, res).catch(() => {
      res.writeHead(400);
      res.end();
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No loopback port");
  const account = dependency.accountScope;
  return {
    url: "http://127.0.0.1:" + address.port,
    source,
    receiver,
    other,
    journal,
    revoke: () => credentials.delete("Bearer " + source),
    reopen: () => {
      db.close();
      db = new DatabaseSync(databaseFile);
    },
    tick: (now: number) =>
      db.prepare("UPDATE reminders SET status='fired' WHERE status='pending' AND due_ms<=?").run(now),
    snapshot: () => ({
      created: db.prepare("SELECT count(*) AS n FROM reminders WHERE account=?").get(account)!.n,
      reminders: db.prepare(select + " ORDER BY id").all(account),
      queue: scheduled(account, "pending"),
      fired: scheduled(account, "fired"),
    }),
    close: () => {
      server.closeAllConnections();
      server.close();
      db.close();
    },
  };
}
