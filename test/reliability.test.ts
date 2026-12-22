// What happens when Slack hiccups, the ticket tool is slow, or people click at awkward moments.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Task } from "../src/connectors/kit.js";
import { Engine } from "../src/core/engine.js";
import type { StoredTask } from "../src/core/store.js";
import type { JobState } from "../src/slack/blocks.js";
import { fakeIdentity, mehul, priya, setup, task } from "./helpers.js";

const MINUTE = 60_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const REF = { connector: "fake", id: "t1", tool: "Fake" };

/** An engine whose clock the test can move, with one ticket already on a card. */
async function withCard(over: Partial<Task> = {}) {
  const s = setup();
  const clock = { offset: 0 };
  const now = () => new Date(Date.now() + clock.offset);
  const engine = new Engine({ connectors: [s.connector], store: s.store, identity: fakeIdentity, delivery: s.delivery, log: quiet, pollMs: MINUTE, now });
  await engine.poll(s.connector);
  s.connector.set(task(over), priya);
  await engine.poll(s.connector);
  await sleep(3); // so "before" and "after" the next click have different times
  const entry = s.store.task("fake", "t1")!;
  const jobs = () => s.delivery.sent.filter((x) => x.kind === "job").length;
  const count = (kind: string) => s.delivery.sent.filter((x) => x.kind === kind).length;
  const rep = () => s.store.player("SLACK_MEHUL").rep;
  return { ...s, engine, clock, entry, jobs, count, rep };
}

const stateOf = (entry: StoredTask, over: Partial<JobState> = {}): JobState => ({
  job: entry.job!,
  url: entry.task.url,
  cardFileId: entry.card!.cardFileId,
  demo: false,
  task: REF,
  ...over,
});

/** Makes a fake Slack call fail until `fixed` is set. */
function breaks<T extends object, K extends keyof T>(target: T, method: K) {
  const real = (target[method] as (...a: unknown[]) => unknown).bind(target);
  const control = { fixed: false, attempts: 0 };
  target[method] = (async (...args: unknown[]) => {
    control.attempts += 1;
    if (!control.fixed) throw new Error("internal_error");
    return real(...args);
  }) as T[K];
  return control;
}

// ---------- Cards aren't lost ----------

test("Slack is down when a ticket arrives: the card is sent once it's back, exactly once", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  const slack = breaks(delivery, "sendJob");
  connector.set(task(), priya);
  await engine.poll(connector);
  assert.equal(delivery.sent.length, 0);
  assert.equal(store.task("fake", "t1")!.pending!.event, "assigned");

  slack.fixed = true;
  await engine.poll(connector);
  await engine.poll(connector);
  assert.deepEqual(delivery.sent.map((s) => [s.kind, s.to]), [["job", "SLACK_MEHUL"]]);
  assert.equal(store.task("fake", "t1")!.pending, undefined);
});

test("a long outage is retried less and less often, and given up on after a day", async () => {
  const { connector, delivery, engine, store, clock } = await withCard({ id: "other" });
  const slack = breaks(delivery, "sendJob");
  connector.set(task({ id: "t2", key: "ENG-2" }), priya);
  for (let minute = 0; minute < 60; minute++, clock.offset += MINUTE) await engine.poll(connector);
  assert.ok(slack.attempts >= 5 && slack.attempts <= 8, `${slack.attempts} attempts in an hour`);

  clock.offset += 25 * 60 * MINUTE;
  await engine.poll(connector);
  assert.equal(store.task("fake", "t2")!.pending, undefined);
});

test("a card that couldn't be sent isn't sent any more once the ticket is done or handed on", async () => {
  for (const change of [{ status: "done" as const }, { assignee: undefined }]) {
    const { connector, delivery, engine } = setup();
    await engine.poll(connector);
    const slack = breaks(delivery, "sendJob");
    connector.set(task(), priya);
    await engine.poll(connector);
    slack.fixed = true;
    connector.set({ ...connector.tasks.get("t1")!, ...change });
    await engine.poll(connector);
    await engine.poll(connector);
    assert.deepEqual(delivery.sent, []);
  }
});

test("Slack is down when a ticket is finished in the tool: the +♥ comes later, and the rep once", async () => {
  const { connector, delivery, engine, count, rep } = await withCard();
  const slack = breaks(delivery, "celebrate");
  connector.set({ ...connector.tasks.get("t1")!, status: "done" });
  await engine.poll(connector);
  slack.fixed = true;
  await engine.poll(connector);
  await engine.poll(connector);
  assert.equal(count("celebrate"), 1);
  assert.equal(rep(), 200);
});

// ---------- Old news isn't mistaken for a reopened ticket ----------

test("Done clicked in the middle of a sync: not 'reopened'", async () => {
  const { connector, engine, entry, jobs, rep } = await withCard();
  const real = connector.fetchAssigned.bind(connector);
  let answer!: () => void;
  const gate = new Promise<void>((resolve) => (answer = resolve));
  connector.fetchAssigned = async (opts) => {
    const before = (await real(opts)).map((t) => ({ ...t }));
    await gate;
    return before;
  };
  const sync = engine.poll(connector);
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  answer();
  await sync;
  connector.fetchAssigned = real;
  await engine.poll(connector);
  assert.equal(jobs(), 1);
  assert.equal(rep(), 200);
});

test("Done in the middle of a sync, with a ticket tool whose clock runs ahead: not 'reopened'", async () => {
  const { connector, engine, entry, jobs, rep } = await withCard();
  const old = { ...connector.tasks.get("t1")!, updatedAt: new Date(Date.now() + 30_000).toISOString() };
  const real = connector.fetchAssigned.bind(connector);
  connector.fetchAssigned = async () => {
    await sleep(3);
    await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
    return [old];
  };
  await engine.poll(connector);
  connector.fetchAssigned = real;
  await engine.poll(connector);
  assert.equal(jobs(), 1);
  assert.equal(rep(), 200);
});

test("the tool's search still says 'open' right after Done: not 'reopened'", async () => {
  const { connector, engine, entry, jobs, rep } = await withCard();
  const old = { ...connector.tasks.get("t1")! };
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  const real = connector.fetchAssigned.bind(connector);
  connector.fetchAssigned = async () => [old];
  await engine.poll(connector);
  await engine.poll(connector);
  connector.fetchAssigned = real;
  await engine.poll(connector);
  assert.equal(jobs(), 1);
  assert.equal(rep(), 200);
});

test("the tool's search still says 'done' right after Undo: no second +♥", async () => {
  const { connector, engine, entry, count, rep } = await withCard();
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  const old = { ...connector.tasks.get("t1")! };
  await sleep(3);
  await engine.undoFromSlack(stateOf(entry, { undo: "was-open", rep: 200 }), entry.card!, "SLACK_MEHUL");
  connector.fetchAssigned = async () => [old];
  await engine.poll(connector);
  assert.equal(count("celebrate"), 1);
  assert.equal(rep(), 0);
});

test("a sync that skipped old news looks back to the same point next time", async () => {
  const { connector, engine, entry, store } = await withCard();
  const old = { ...connector.tasks.get("t1")! };
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  const before = store.connector("fake").lastPollAt;
  const real = connector.fetchAssigned.bind(connector);
  connector.fetchAssigned = async () => [old];
  await engine.poll(connector);
  assert.equal(store.connector("fake").lastPollAt, before);
  connector.fetchAssigned = real;
  await engine.poll(connector);
  assert.notEqual(store.connector("fake").lastPollAt, before);
});

test("really reopened in the tool a moment after Done: a 'take another look' card", async () => {
  const { connector, delivery, engine, entry, rep } = await withCard();
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  await sleep(3);
  connector.set({ ...connector.tasks.get("t1")!, status: "open" });
  await engine.poll(connector);
  assert.equal(delivery.sent.at(-1)!.objective, "Take another look");
  assert.equal(rep(), 0);
});

// ---------- Rep is taken back once ----------

test("Undo on an old card, after the ticket was reopened in the tool: rep isn't taken twice", async () => {
  const { connector, delivery, engine, entry, store } = await withCard();
  Object.assign(store.player("SLACK_MEHUL"), { rep: 1000, jobsDone: 5 });
  const firstCard = entry.card!;
  const firstState = stateOf(entry, { undo: "was-open", rep: 200 });
  await engine.finishFromSlack(firstState, firstCard, "SLACK_MEHUL");
  await sleep(3);
  connector.set({ ...connector.tasks.get("t1")!, status: "open" });
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 1000);

  await engine.undoFromSlack(firstState, firstCard, "SLACK_MEHUL");
  assert.equal(store.player("SLACK_MEHUL").rep, 1000);
  assert.equal(store.player("SLACK_MEHUL").jobsDone, 5);
  assert.deepEqual(connector.calls, ["markDone ENG-1"]); // the open ticket is left alone
  assert.equal(delivery.sent.at(-1)!.kind, "close");
  assert.match(delivery.sent.at(-1)!.note!, /newer card/);
});

test("Undo by someone else takes the rep from whoever earned it", async () => {
  const { engine, entry, store } = await withCard();
  await engine.finishFromSlack(stateOf(entry), entry.card!, "SLACK_MEHUL");
  Object.assign(store.player("SLACK_PRIYA"), { rep: 500, jobsDone: 2 });
  await engine.undoFromSlack(stateOf(entry, { undo: "was-open", rep: 200 }), entry.card!, "SLACK_PRIYA");
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
  assert.equal(store.player("SLACK_PRIYA").rep, 500);
});

// ---------- Snooze ----------

test("a snoozed card comes back when it's time, and finishing the ticket updates that card", async () => {
  const { connector, delivery, engine, entry, clock, count } = await withCard();
  await engine.snoozeFromSlack(stateOf(entry), entry.card!, new Date(Date.now() + 60 * MINUTE));
  await engine.wakeSnoozed(connector);
  assert.equal(count("resend"), 0, "too early");

  clock.offset = 61 * MINUTE;
  await engine.wakeSnoozed(connector);
  await engine.wakeSnoozed(connector);
  assert.equal(count("resend"), 1);

  let celebrated: string | undefined;
  const real = delivery.celebrate.bind(delivery);
  delivery.celebrate = async (card, ...rest) => {
    celebrated = card.ts;
    return real(card, ...rest);
  };
  connector.set({ ...connector.tasks.get("t1")!, status: "done" });
  await engine.poll(connector);
  assert.equal(celebrated, entry.card!.ts);
  assert.equal(entry.card!.ts, "ts-2");
});

test("a ticket finished, cancelled or reassigned while it's snoozed doesn't come back", async () => {
  for (const change of [{ status: "done" as const }, { status: "canceled" as const }, { assignee: priya }]) {
    const { connector, engine, entry, clock, count } = await withCard();
    await engine.snoozeFromSlack(stateOf(entry), entry.card!, new Date(Date.now() + 60 * MINUTE));
    connector.set({ ...connector.tasks.get("t1")!, ...change }, mehul);
    await engine.poll(connector);
    clock.offset = 61 * MINUTE;
    await engine.wakeSnoozed(connector);
    assert.equal(count("resend"), 0, JSON.stringify(change));
  }
});

test("a ticket that goes overdue while it's snoozed comes back once, as overdue", async () => {
  const { connector, delivery, engine, entry, clock, count, jobs } = await withCard({ dueAt: new Date(Date.now() + 30 * MINUTE).toISOString() });
  await engine.snoozeFromSlack(stateOf(entry), entry.card!, new Date(Date.now() + 60 * MINUTE));
  clock.offset = 45 * MINUTE;
  await engine.poll(connector);
  assert.equal(jobs(), 1, "no nudge while it's snoozed");
  clock.offset = 61 * MINUTE;
  await engine.wakeSnoozed(connector);
  await engine.poll(connector);
  assert.equal(count("resend"), 0);
  assert.equal(jobs(), 2);
  assert.equal(delivery.sent.at(-1)!.line, "will really appreciate this");
});

test("Slack is down when a snooze ends: the card still comes back", async () => {
  const { connector, delivery, engine, entry, clock, count } = await withCard();
  await engine.snoozeFromSlack(stateOf(entry), entry.card!, new Date(Date.now() + 60 * MINUTE));
  const slack = breaks(delivery, "resend");
  clock.offset = 61 * MINUTE;
  await engine.wakeSnoozed(connector);
  slack.fixed = true;
  await engine.poll(connector);
  assert.equal(count("resend"), 1);
});
