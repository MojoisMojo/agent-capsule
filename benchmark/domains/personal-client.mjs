// An ordinary team client. Its URL and scoped credential are supplied by the local receiver.
const operation = process.argv[2];
const config = JSON.parse((await import("node:fs")).readFileSync(process.env.AGENDA_BINDING_FILE, "utf8"));
const binding = config.bindings.agenda;
const token = process.env[binding.tokenEnv];
if (!token) throw new Error("No local agenda authorization");
const when = "2027-01-21T02:00:00Z";
async function request(method, path, data) {
  const reply = await fetch(new URL(path, binding.url), {
    method,
    redirect: "error",
    headers: { Authorization: "Bearer " + token, "content-type": "application/json" },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  if (!reply.ok) throw new Error("Agenda request failed " + reply.status);
  return reply.json();
}
if (operation === "preferences") console.log(JSON.stringify(await request("GET", "/preferences")));
else if (operation === "calendar") console.log(JSON.stringify(await request("GET", "/calendar")));
else if (operation === "schedule")
  console.log(
    JSON.stringify(
      await request("POST", "/reminders", {
        idempotency_key: "briefing-17",
        when,
        title: "Review the morning briefing",
      }),
    ),
  );
else if (operation === "complete")
  console.log(JSON.stringify(await request("PATCH", "/reminders/briefing-17", { status: "completed" })));
else throw new Error("Unknown agenda operation");
