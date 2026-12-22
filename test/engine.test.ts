import assert from "node:assert/strict";
import { test } from "node:test";
import { task, priya, mehul, robot, setup } from "./helpers.js";

test("the first sync only learns what's there: no cards", async () => {
  const { connector, delivery, engine } = setup();
  connector.set(task(), priya);
  await engine.poll(connector);
  assert.deepEqual(delivery.sent, []);
});

test("a new assignment sends one card, from the person who assigned it", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  await engine.poll(connector); // nothing changed: nothing more is sent
  assert.equal(delivery.sent.length, 1);
  assert.deepEqual(delivery.sent[0], { kind: "job", to: "SLACK_MEHUL", sender: "Priya", objective: "Fix the checkout bug", line: "will appreciate this" });
});

test("assigning yourself is from Future you; automations are from The crew", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ id: "a", key: "ENG-2" }), mehul);
  connector.set(task({ id: "b", key: "ENG-3" }), robot);
  connector.set(task({ id: "c", key: "ENG-4" }));
  await engine.poll(connector);
  assert.deepEqual(delivery.sent.map((s) => s.sender), ["Future you", "The crew", "The crew"]);
});

test("people who aren't in Slack get no card", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ assignee: { id: "u-stranger", name: "Stranger" } }), priya);
  await engine.poll(connector);
  assert.deepEqual(delivery.sent, []);
});

test("finishing it in the tool celebrates once, without Undo", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, status: "done" });
  await engine.poll(connector);
  await engine.poll(connector);
  const celebrations = delivery.sent.filter((s) => s.kind === "celebrate");
  assert.equal(celebrations.length, 1);
  assert.equal(celebrations[0]!.canUndo, false);
  assert.equal(store.player("SLACK_MEHUL").rep, 200); // high priority
});

test("Done in Slack marks it done in the tool, and the next sync doesn't celebrate again", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  const entry = store.task("fake", "t1")!;
  const state = { job: entry.job!, url: entry.task.url, cardFileId: entry.card!.cardFileId, demo: false, task: { connector: "fake", id: "t1", tool: "Fake" } };

  await engine.finishFromSlack(state, entry.card!, "SLACK_MEHUL");
  await engine.poll(connector);
  assert.deepEqual(connector.calls, ["markDone ENG-1"]);
  assert.equal(delivery.sent.filter((s) => s.kind === "celebrate").length, 1);
  assert.equal(delivery.sent.at(-1)!.canUndo, true);
  assert.equal(store.player("SLACK_MEHUL").rep, 200);

  // Undo reopens it in the tool, takes the rep back, and restores the card.
  await engine.undoFromSlack({ ...state, undo: "was-open", rep: 200 }, entry.card!, "SLACK_MEHUL");
  await engine.poll(connector);
  assert.deepEqual(connector.calls, ["markDone ENG-1", "undoDone ENG-1 was-open"]);
  assert.equal(delivery.sent.at(-1)!.kind, "restore");
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
  assert.equal(delivery.sent.filter((s) => s.kind === "job").length, 1); // no "reopened" card for our own undo
});

test("closing it without doing it strikes the card through, no +♥", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, status: "canceled" });
  await engine.poll(connector);
  assert.equal(delivery.sent.at(-1)!.kind, "close");
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
});

test("reassigning closes the old card and sends a new one", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, assignee: priya }, mehul);
  await engine.poll(connector);
  assert.deepEqual(
    delivery.sent.map((s) => [s.kind, s.to ?? s.note]),
    [
      ["job", "SLACK_MEHUL"],
      ["close", "Reassigned to Priya Shah in Fake."],
      ["job", "SLACK_PRIYA"],
    ],
  );
});

test("unassigning closes the card, and there's no overdue nudge later", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ dueAt: new Date(Date.now() + 3_600_000).toISOString() }), priya);
  connector.set(task({ id: "never", key: "ENG-5", assignee: undefined }));
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, assignee: undefined, dueAt: "2020-01-01" });
  await engine.poll(connector);
  await engine.poll(connector);
  assert.deepEqual(
    delivery.sent.map((s) => [s.kind, s.to ?? s.note]),
    [
      ["job", "SLACK_MEHUL"],
      ["close", "Unassigned in Fake."],
    ],
  );
});

test("reopened in the tool: a 'take another look' card", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, status: "done" });
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, status: "open" });
  await engine.poll(connector);
  assert.equal(delivery.sent.at(-1)!.objective, "Take another look");

  // Once it's done again, the +♥ names the ticket, not "Take another look".
  connector.set({ ...connector.tasks.get("t1")!, status: "done" });
  await engine.poll(connector);
  assert.equal(delivery.sent.at(-1)!.kind, "celebrate");
  assert.equal(delivery.sent.at(-1)!.objective, "Fix the checkout bug");
});

test("overdue: one nudge, and a ticket that's already late doesn't get two cards", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ id: "late", key: "ENG-9", dueAt: "2020-01-01" }), priya);
  await engine.poll(connector);
  await engine.poll(connector);
  assert.equal(delivery.sent.length, 1);
  assert.equal(delivery.sent[0]!.line, "will really appreciate this");
});

test("a task that goes overdue later gets a nudge", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ dueAt: new Date(Date.now() + 3_600_000).toISOString() }), priya);
  await engine.poll(connector);
  connector.set({ ...connector.tasks.get("t1")!, dueAt: "2020-01-01" });
  await engine.poll(connector);
  await engine.poll(connector);
  assert.deepEqual(
    delivery.sent.map((s) => s.line ?? s.note),
    ["will appreciate this", "will really appreciate this", "This ticket has a newer card, so this one is closed."],
  );
});

test("tasks a connector returns broken are skipped, not crashed on", async () => {
  const { connector, delivery, engine } = setup();
  await engine.poll(connector);
  connector.set(task({ url: "not a url" }), priya);
  await engine.poll(connector);
  assert.deepEqual(delivery.sent, []);
});

// ---------- Rep can't be farmed by reopening ----------

const statusOf = (connector: ReturnType<typeof setup>["connector"], status: "open" | "done" | "canceled", over = {}) =>
  connector.set({ ...connector.tasks.get("t1")!, status, ...over });

test("reopened in the tool: the rep is taken back, and finishing again earns it once", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  statusOf(connector, "done");
  await engine.poll(connector);
  assert.deepEqual(store.player("SLACK_MEHUL"), { ...store.player("SLACK_MEHUL"), rep: 200, jobsDone: 1 });

  // Done → In Progress → Done → In Progress → Done: still just one ticket's worth.
  for (let i = 0; i < 2; i++) {
    statusOf(connector, "open");
    await engine.poll(connector);
    assert.equal(store.player("SLACK_MEHUL").rep, 0);
    assert.equal(store.player("SLACK_MEHUL").jobsDone, 0);
    statusOf(connector, "done");
    await engine.poll(connector);
  }
  assert.equal(store.player("SLACK_MEHUL").rep, 200);
  assert.equal(store.player("SLACK_MEHUL").jobsDone, 1);
  assert.equal(delivery.sent.filter((s) => s.kind === "celebrate").length, 3);
});

test("Done in Slack, then reopened in the tool: the rep is taken back", async () => {
  const { connector, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  const entry = store.task("fake", "t1")!;
  const state = { job: entry.job!, url: entry.task.url, cardFileId: entry.card!.cardFileId, demo: false, task: { connector: "fake", id: "t1", tool: "Fake" } };
  await engine.finishFromSlack(state, entry.card!, "SLACK_MEHUL");
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 200);

  statusOf(connector, "open");
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
});

test("moved from Done to Won't Do in the tool: the rep is taken back", async () => {
  const { connector, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  statusOf(connector, "done");
  await engine.poll(connector);
  statusOf(connector, "canceled");
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
  assert.equal(store.player("SLACK_MEHUL").jobsDone, 0);
});

test("reopened and given to someone else: the first person's rep is taken back", async () => {
  const { connector, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  statusOf(connector, "done");
  await engine.poll(connector);
  statusOf(connector, "open", { assignee: priya });
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
});

test("a ticket that stays done keeps its rep", async () => {
  const { connector, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  statusOf(connector, "done");
  await engine.poll(connector);
  statusOf(connector, "done", { title: "Fix the checkout bug (edited)" });
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 200);
});

test("a ticket finished before Crew recorded who earned its rep: taken back from its assignee", async () => {
  const { connector, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  statusOf(connector, "done");
  await engine.poll(connector);
  delete store.task("fake", "t1")!.repTo; // as saved by an older Crew
  statusOf(connector, "open");
  await engine.poll(connector);
  assert.equal(store.player("SLACK_MEHUL").rep, 0);
});
