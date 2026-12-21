import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createConnector } from "../../src/connectors/index.js";
import jira, { screenFields } from "../../src/connectors/jira.js";
import type { Connector } from "../../src/connectors/kit.js";
import { connectorContract } from "./contract.js";
import { ctxWith, fakeFetch } from "../helpers.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/jira/${name}.json`, import.meta.url), "utf8"));
const env = { JIRA_BASE_URL: "https://acme.atlassian.net/", JIRA_EMAIL: "crew@acme.com", JIRA_API_TOKEN: "test-token" };

function make(extraEnv: Record<string, string> = {}, transitionsJson?: unknown) {
  const f = fakeFetch([
    { match: (u) => u.endsWith("/rest/api/3/myself"), json: { accountId: "acc-crew", displayName: "Crew Bot" } },
    { match: (u, i) => u.endsWith("/rest/api/3/search/jql") && i.method === "POST", json: fixture("search") },
    { match: (u) => u.includes("/issue/ENG-142/changelog"), json: fixture("changelog") },
    { match: (u, i) => u.endsWith("/issue/ENG-142/transitions") && i.method === "POST", status: 204 },
    { match: (u) => u.endsWith("/issue/ENG-142/transitions?expand=transitions.fields"), json: transitionsJson ?? fixture("transitions") },
    { match: (u) => u.endsWith("/issue/ENG-142?fields=status"), json: { fields: { status: { id: "3", name: "In Progress" } } } },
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
  const body = calls[0]!.body as { jql: string; fields: string[] };
  assert.equal(body.jql, "assignee is not EMPTY AND statusCategory != Done ORDER BY updated DESC");
  assert.ok(body.fields.includes("summary"));
});

test("jira: later syncs ask for recent changes, in any status", async () => {
  const { c, calls } = make({ JIRA_JQL: "project = ENG" });
  await c.fetchAssigned({ since: new Date(Date.now() - 5 * 60_000) });
  assert.match((calls[0]!.body as { jql: string }).jql, /^updated >= "-[67]m" AND \(project = ENG\) ORDER BY updated DESC$/);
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
