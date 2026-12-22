import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createConnector } from "../../src/connectors/index.js";
import jira, { screenFields, siteUrl, withoutOrder } from "../../src/connectors/jira.js";
import type { Connector } from "../../src/connectors/kit.js";
import { connectorContract } from "./contract.js";
import { ctxWith, fakeFetch } from "../helpers.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/jira/${name}.json`, import.meta.url), "utf8"));
const env = { JIRA_BASE_URL: "https://acme.atlassian.net/", JIRA_EMAIL: "crew@acme.com", JIRA_API_TOKEN: "test-token" };

const inProgress = { status: { id: "3", name: "In Progress", statusCategory: { key: "indeterminate" } }, resolution: null as { name: string } | null };

function make(extraEnv: Record<string, string> = {}, transitionsJson?: unknown, current = inProgress) {
  const f = fakeFetch([
    { match: (u) => u.endsWith("/rest/api/3/myself"), json: { accountId: "acc-crew", displayName: "Crew Bot" } },
    { match: (u, i) => u.endsWith("/rest/api/3/search/jql") && i.method === "POST", json: fixture("search") },
    { match: (u) => u.includes("/issue/ENG-142/changelog"), json: fixture("changelog") },
    { match: (u, i) => u.endsWith("/issue/ENG-142/transitions") && i.method === "POST", status: 204 },
    { match: (u) => u.endsWith("/issue/ENG-142/transitions?expand=transitions.fields"), json: transitionsJson ?? fixture("transitions") },
    { match: (u) => u.endsWith("/issue/ENG-142?fields=status,resolution"), json: { fields: current } },
    { match: (u) => u.includes(`/issue/${fixture("search").issues[0].id}?fields=summary,`), json: fixture("search").issues[0] },
  ]);
  const { connector, problems } = createConnector(jira, { ...env, ...extraEnv }, ctxWith(f.fetch));
  assert.deepEqual(problems, []);
  return { c: connector as Connector, calls: f.calls };
}

connectorContract("jira", () => make().c);

test("jira: explains missing settings", () => {
  const { problems } = createConnector(jira, { JIRA_BASE_URL: "acme" }, ctxWith(fetch));
  assert.equal(problems.length, 3);
  assert.match(problems.join("\n"), /JIRA_API_TOKEN is missing/);
});

test("jira: maps issues to tasks", async () => {
  const { c, calls } = make();
  const [a, b] = await c.fetchAssigned({});
  assert.deepEqual(a, {
    id: "10042",
    key: "ENG-142",
    title: "[BE] Checkout 504 on slow 3G",
    url: "https://acme.atlassian.net/browse/ENG-142",
    description: "Checkout times out on slow 3G. Repro below.",
    status: "open",
    assignee: { id: "acc-mehul", name: "Mehul A", email: "mehul@example.com", avatarUrl: "https://avatar-management.example/mehul-48.png", isBot: false },
    dueAt: "2026-12-11",
    priority: "urgent",
    project: "Engineering",
    updatedAt: "2026-12-10T09:58:00.000Z",
  });
  assert.equal(b!.status, "canceled"); // done category, but resolved as a duplicate
  assert.equal(b!.assignee!.email, undefined);
  const body = calls.at(-1)!.body as { jql: string; fields: string[] };
  assert.equal(body.jql, "assignee is not EMPTY AND statusCategory != Done ORDER BY updated DESC");
  assert.ok(body.fields.includes("summary"));
});

test("jira: later syncs ask for recent changes, in any status", async () => {
  const { c, calls } = make({ JIRA_JQL: "project = ENG" });
  await c.fetchAssigned({ since: new Date(Date.now() - 5 * 60_000) });
  assert.match((calls.at(-1)!.body as { jql: string }).jql, /^updated >= "-[67]m" AND \(project = ENG\) ORDER BY updated DESC$/);
});

test("jira: who assigned it is the author of the latest change to the current assignee", async () => {
  const { c } = make();
  const [t] = await c.fetchAssigned({});
  const who = await c.whoAssigned!(t!);
  assert.equal(who?.name, "Priya Shah");
  assert.equal(who?.avatarUrl, "https://avatar-management.example/priya-48.png");
});

test("jira: Done picks the Done transition (not Won't do), and Undo goes back", async () => {
  const { c, calls } = make();
  const [t] = await c.fetchAssigned({});
  const token = await c.markDone(t!);
  const posts = calls.filter((x) => x.method === "POST" && x.url.includes("/transitions"));
  assert.deepEqual(posts.at(-1)!.body, { transition: { id: "41" } });
  await c.undoDone!(t!, token);
  assert.deepEqual(calls.filter((x) => x.method === "POST" && x.url.includes("/transitions")).at(-1)!.body, { transition: { id: "21" } });
});

test("jira: JIRA_DONE_STATUS picks a specific status", async () => {
  const { c, calls } = make({ JIRA_DONE_STATUS: "won't do" });
  const [t] = await c.fetchAssigned({});
  await c.markDone(t!);
  assert.deepEqual(calls.filter((x) => x.method === "POST" && x.url.includes("/transitions")).at(-1)!.body, { transition: { id: "31" } });
});

test("jira: Done fills in a required Resolution on the transition screen", async () => {
  const withScreen = {
    transitions: [
      {
        id: "41", name: "Done", to: { id: "10001", name: "Done", statusCategory: { key: "done" } },
        fields: {
          resolution: {
            required: true, name: "Resolution",
            allowedValues: [{ id: "10002", name: "Won't Do" }, { id: "10000", name: "Done" }, { id: "10003", name: "Duplicate" }],
          },
          comment: { required: false, name: "Comment" },
        },
      },
    ],
  };
  const { c, calls } = make({}, withScreen);
  const [t] = await c.fetchAssigned({});
  await c.markDone(t!);
  const post = calls.filter((x) => x.method === "POST" && x.url.includes("/transitions")).at(-1)!;
  assert.deepEqual(post.body, { transition: { id: "41" }, fields: { resolution: { id: "10000" } } });
});

test("jira: a required field Crew can't fill is explained, not guessed", () => {
  const t = {
    id: "5", name: "Close", to: { id: "6", name: "Closed" },
    fields: { customfield_1: { required: true, name: "Root cause" }, assignee: { required: true, hasDefaultValue: true, name: "Assignee" } },
  };
  assert.throws(() => screenFields("ENG-1", t), /Jira needs Root cause to move ENG-1 to "Closed"/);
  assert.deepEqual(screenFields("ENG-1", { id: "1", name: "Done", to: { id: "2", name: "Done" } }), {});
});

test("jira: Done on a ticket that's already done in Jira just works, and Undo still reopens it", async () => {
  const onlyReopen = { transitions: [{ id: "51", name: "Reopen", to: { id: "3", name: "In Progress", statusCategory: { key: "indeterminate" } } }] };
  const { c, calls } = make({}, onlyReopen, { status: { id: "10001", name: "Done", statusCategory: { key: "done" } }, resolution: { name: "Done" } });
  const [t] = await c.fetchAssigned({});
  const moves = () => calls.filter((x) => x.method === "POST" && x.url.includes("/transitions"));
  const token = await c.markDone(t!);
  assert.equal(moves().length, 0);
  await c.undoDone!(t!, token);
  assert.deepEqual(moves().at(-1)!.body, { transition: { id: "51" } });
});

test("jira: Done on a ticket that was closed as Won't Do says so", async () => {
  const { c } = make({}, undefined, { status: { id: "6", name: "Closed", statusCategory: { key: "done" } }, resolution: { name: "Won't Do" } });
  const [t] = await c.fetchAssigned({});
  await assert.rejects(c.markDone(t!), /ENG-142 was already closed in Jira as "Won't Do"/);
});

test("jira: fetchTask says when a ticket is gone, and passes other errors on", async () => {
  const answering = (status: number) =>
    createConnector(jira, env, ctxWith((async (u: string) => new Response("{}", { status: u.endsWith("/myself") ? 200 : status })) as typeof fetch)).connector!;
  const t = (await make().c.fetchAssigned({}))[0]!;
  assert.equal(await answering(404).fetchTask!(t), undefined);
  await assert.rejects(answering(500).fetchTask!(t), /HTTP 500/);
});

test("jira: a pasted link works as the address", async () => {
  for (const pasted of ["https://acme.atlassian.net/jira/software/projects/ENG/boards/1?view=list", "https://acme.atlassian.net/browse/ENG-1", " https://acme.atlassian.net/ "]) {
    assert.equal(siteUrl(pasted), "https://acme.atlassian.net");
  }
  assert.equal(siteUrl("https://api.atlassian.com/ex/jira/1234-abcd/"), "https://api.atlassian.com/ex/jira/1234-abcd");
  const { c } = make({ JIRA_BASE_URL: "https://acme.atlassian.net/jira/your-work" });
  assert.equal(await c.check(), "Crew Bot");
  assert.equal((await c.fetchAssigned({}))[0]!.url, "https://acme.atlassian.net/browse/ENG-142");
});

test("jira: a filter pasted with its ORDER BY works", async () => {
  assert.equal(withoutOrder("project = ENG ORDER BY created DESC"), "project = ENG");
  assert.equal(withoutOrder("project = ENG\n  order  by rank"), "project = ENG");
  assert.equal(withoutOrder(`summary ~ "order by phone" AND project = ENG ORDER BY rank`), `summary ~ "order by phone" AND project = ENG`);
  assert.equal(withoutOrder(`summary ~ 'say "order by"'`), `summary ~ 'say "order by"'`);
  assert.equal(withoutOrder("ORDER BY created"), "");
  assert.equal(withoutOrder(`"Border by" = x`), `"Border by" = x`);

  const { c, calls } = make({ JIRA_JQL: "project = ENG ORDER BY created DESC" });
  await c.fetchAssigned({});
  const jql = (calls.at(-1)!.body as { jql: string }).jql;
  assert.match(jql, /AND \(project = ENG\) ORDER BY updated DESC$/);
});

test("jira: an expired token is an error, not \"no tickets\" or \"that ticket is gone\"", async () => {
  // What Jira really answers to a token it doesn't know: the search is fine but empty, issues aren't found.
  const f = fakeFetch([
    { match: (u) => u.endsWith("/myself"), status: 401 },
    { match: (u) => u.endsWith("/search/jql"), json: { issues: [], isLast: true } },
  ]);
  const c = createConnector(jira, env, ctxWith(f.fetch)).connector!;
  const t = (await make().c.fetchAssigned({}))[0]!;
  await assert.rejects(c.fetchAssigned({}), /HTTP 401.*may have expired/);
  await assert.rejects(c.fetchAssigned({ since: new Date() }), /HTTP 401/);
  await assert.rejects(c.fetchTask!(t), /HTTP 401/);
});

/** The status Crew sees for a ticket that looks like this in Jira. */
async function readAs(name: string, category: string, resolution: string | null, JIRA_DONE_STATUS = "") {
  const issue = structuredClone(fixture("search").issues[0]);
  Object.assign(issue.fields, { status: { id: "7", name, statusCategory: { key: category } }, resolution: resolution && { name: resolution } });
  const f = fakeFetch([{ match: (u) => u.includes("/issue/"), json: issue }]);
  const { connector } = createConnector(jira, { ...env, JIRA_DONE_STATUS }, ctxWith(f.fetch));
  return (await connector!.fetchTask!(issue))!.status;
}

test("jira: JIRA_DONE_STATUS counts as done even if Jira files it under In Progress", async () => {
  assert.equal(await readAs("Ready for QA", "indeterminate", null), "open");
  assert.equal(await readAs("Ready for QA", "indeterminate", null, "ready for qa"), "done");
  assert.equal(await readAs("In Progress", "indeterminate", null, "ready for qa"), "open");
  assert.equal(await readAs("Released", "done", "Done", "ready for qa"), "done");
  assert.equal(await readAs("Closed", "done", "Won't Do", "closed"), "canceled");

  const toQa = { transitions: [{ id: "61", name: "Hand over", to: { id: "7", name: "Ready for QA", statusCategory: { key: "indeterminate" } } }] };
  const moved = make({ JIRA_DONE_STATUS: "Ready for QA" }, toQa);
  const [t] = await moved.c.fetchAssigned({});
  await moved.c.markDone(t!);
  assert.deepEqual(moved.calls.at(-1)!.body, { transition: { id: "61" } });
  // The button's name would move it too, but the next sync couldn't tell that it's done.
  await assert.rejects(make({ JIRA_DONE_STATUS: "Hand over" }, toQa).c.markDone(t!), /should be the status "Ready for QA", not "Hand over"/);
});

test("jira: other ways to say won't do", async () => {
  for (const name of ["Won’t Do", "Wont fix", "Not planned", "Abandoned", "Cancelled"]) {
    assert.equal(await readAs("Closed", "done", name), "canceled", name);
    assert.equal(await readAs(name, "done", null), "canceled", name);
  }
  assert.equal(await readAs("Closed", "done", "Fixed"), "done");
});
