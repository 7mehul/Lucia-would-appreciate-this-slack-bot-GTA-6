import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createConnector } from "../../src/connectors/index.js";
import type { Connector } from "../../src/connectors/kit.js";
import linear from "../../src/connectors/linear.js";
import { connectorContract } from "./contract.js";
import { ctxWith, fakeFetch } from "../helpers.js";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/linear/${name}.json`, import.meta.url), "utf8"));
const query = (i: RequestInit) => (JSON.parse(String(i.body)) as { query: string }).query;

function make(extraEnv: Record<string, string> = {}) {
  const f = fakeFetch([
    { match: (_u, i) => query(i).includes("viewer"), json: { data: { viewer: { id: "v", name: "Crew Bot" } } } },
    { match: (_u, i) => query(i).includes("issues("), json: fixture("issues") },
    {
      match: (_u, i) => query(i).includes("history("),
      json: {
        data: {
          issue: {
            creator: { id: "lu-sam", name: "Sam Rivera" },
            history: {
              nodes: [
                { toAssigneeId: null, actor: { id: "lu-x", name: "Someone Else" } },
                { toAssigneeId: "lu-mehul", actor: { id: "lu-priya", name: "Priya Shah", email: "priya@example.com", avatarUrl: "https://public.linear.app/priya.png" } },
              ],
            },
          },
        },
      },
    },
    {
      match: (_u, i) => query(i).includes("states"),
      json: {
        data: {
          issue: {
            state: { id: "st-started" },
            team: {
              states: {
                nodes: [
                  { id: "st-todo", name: "Todo", type: "unstarted", position: 1 },
                  { id: "st-released", name: "Released", type: "completed", position: 5 },
                  { id: "st-done", name: "Done", type: "completed", position: 4 },
                ],
              },
            },
          },
        },
      },
    },
    { match: (_u, i) => query(i).includes("issueUpdate"), json: { data: { issueUpdate: { success: true } } } },
  ]);
  const { connector, problems } = createConnector(linear, { LINEAR_API_KEY: "lin_api_test", ...extraEnv }, ctxWith(f.fetch));
  assert.deepEqual(problems, []);
  return { c: connector as Connector, calls: f.calls };
}

connectorContract("linear", () => make().c);

test("linear: maps issues to tasks", async () => {
  const { c, calls } = make({ LINEAR_TEAMS: "DES, eng" }); // Linear only knows them in capitals
  const [a, b] = await c.fetchAssigned({});
  assert.equal(a!.key, "DES-7");
  assert.equal(a!.status, "open");
  assert.equal(a!.priority, "high");
  assert.equal(a!.project, "Design");
  assert.equal(a!.assignee!.email, "mehul@example.com");
  assert.equal(b!.status, "canceled"); // duplicate
  assert.equal(b!.priority, "none");
  const vars = calls[0]!.body as { variables: { filter: Record<string, unknown> } };
  assert.deepEqual(vars.variables.filter, {
    assignee: { null: false },
    team: { key: { in: ["DES", "ENG"] } },
    state: { type: { nin: ["completed", "canceled", "duplicate"] } },
  });
});

test("linear: the API key goes in the header without Bearer", async () => {
  let auth: string | null = null;
  const { connector } = createConnector(
    linear,
    { LINEAR_API_KEY: "lin_api_test" },
    ctxWith((async (_u: string, init: RequestInit) => {
      auth = new Headers(init.headers).get("authorization");
      return new Response(JSON.stringify({ data: { viewer: { id: "v", name: "Crew Bot" } } }));
    }) as typeof fetch),
  );
  assert.equal(await connector!.check(), "Crew Bot");
  assert.equal(auth, "lin_api_test");
});

test("linear: who assigned it comes from the issue history", async () => {
  const { c } = make();
  const [t] = await c.fetchAssigned({});
  assert.equal((await c.whoAssigned!(t!))?.name, "Priya Shah");
});

test("linear: Done moves it to the team's Done state; Undo moves it back", async () => {
  const { c, calls } = make();
  const [t] = await c.fetchAssigned({});
  const token = await c.markDone(t!);
  assert.equal(token, "st-started");
  const update = () => calls.filter((x) => (x.body as { query: string }).query.includes("issueUpdate")).at(-1)!.body as { variables: unknown };
  assert.deepEqual(update().variables, { id: t!.id, stateId: "st-done" });
  await c.undoDone!(t!, token);
  assert.deepEqual(update().variables, { id: t!.id, stateId: "st-started" });
});

test("linear: GraphQL errors become readable errors", async () => {
  const { connector } = createConnector(
    linear,
    { LINEAR_API_KEY: "bad" },
    ctxWith((async () => new Response(JSON.stringify({ errors: [{ message: "Authentication required" }] }))) as unknown as typeof fetch),
  );
  await assert.rejects(connector!.check(), /Linear: sign-in failed: Authentication required/);
});

test("linear: Done on an issue that's already done changes nothing", async () => {
  const calls: string[] = [];
  const answer = (async (_url: string, init: RequestInit) => {
    calls.push(query(init));
    return new Response(JSON.stringify({ data: { issue: { state: { id: "st-done", type: "completed" }, team: { states: { nodes: [{ id: "st-done", name: "Done", type: "completed", position: 1 }] } } } } }));
  }) as unknown as typeof fetch;
  const { connector } = createConnector(linear, { LINEAR_API_KEY: "k" }, ctxWith(answer));
  const t = (await make().c.fetchAssigned({}))[0]!;
  assert.equal(await connector!.markDone(t), undefined);
  assert.equal(calls.length, 1);
  await assert.rejects(connector!.undoDone!(t, undefined), /Reopen it in Linear/);
});

test("linear: fetchTask says when an issue is gone", async () => {
  const empty = (async () => new Response(JSON.stringify({ data: { issues: { nodes: [] } } }))) as unknown as typeof fetch;
  const { connector } = createConnector(linear, { LINEAR_API_KEY: "k" }, ctxWith(empty));
  assert.equal(await connector!.fetchTask!((await make().c.fetchAssigned({}))[0]!), undefined);
});

test("linear: Done on an issue that was closed without being done says so", async () => {
  for (const [type, name] of [["canceled", "Canceled"], ["duplicate", "Duplicate"]]) {
    const f = fakeFetch([
      { match: () => true, json: { data: { issue: { state: { id: "x", name, type }, team: { states: { nodes: [{ id: "st-done", name: "Done", type: "completed", position: 1 }] } } }, issueUpdate: { success: true } } } },
    ]);
    const { connector } = createConnector(linear, { LINEAR_API_KEY: "k" }, ctxWith(f.fetch));
    const t = (await make().c.fetchAssigned({}))[0]!;
    await assert.rejects(connector!.markDone(t), new RegExp(`DES-7 was already closed in Linear as "${name}"`));
    assert.equal(f.calls.length, 1, "nothing was changed");
  }
});
