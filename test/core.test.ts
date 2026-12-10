import assert from "node:assert/strict";
import { test } from "node:test";
import { diffTask } from "../src/core/diff.js";
import { metaFor, objectiveFor, detailFor } from "../src/core/titles.js";
import { senderFor } from "../src/core/sender.js";
import { task, priya, mehul } from "./helpers.js";

test("diffTask spots each kind of change", () => {
  const open = task();
  assert.deepEqual(diffTask(undefined, open), ["assigned"]);
  assert.deepEqual(diffTask(open, open), []);
  assert.deepEqual(diffTask(open, { ...open, status: "done" }), ["completed"]);
  assert.deepEqual(diffTask(open, { ...open, status: "canceled" }), ["canceled"]);
  assert.deepEqual(diffTask({ ...open, status: "done" }, open), ["reopened"]);
  assert.deepEqual(diffTask(open, { ...open, assignee: priya }), ["assigned"]);
  assert.deepEqual(diffTask(undefined, { ...open, status: "done" }), []);
});

test("objectiveFor tidies ticket titles", () => {
  assert.equal(objectiveFor("[BE] ENG-142: checkout 504 on slow 3G 🔥"), "Checkout 504 on slow 3G");
  assert.equal(objectiveFor("(urgent) fix login"), "Fix login");
  assert.equal(objectiveFor("Migrate the billing service from the legacy cron runner to the new queue"), "Migrate the billing service from the…");
  assert.equal(objectiveFor("   "), "Untitled job");
});

test("detailFor takes the first sentence of the description", () => {
  assert.equal(detailFor(task({ description: "Checkout times out on slow 3G. Repro: throttle to 3G." })), "Checkout times out on slow 3G.");
  assert.equal(detailFor(task({ description: undefined, project: "Payments" })), "High priority · Payments");
});

test("metaFor says when it's due", () => {
  const now = new Date(2026, 11, 10, 9, 0); // Thursday 10 Dec 2026
  assert.equal(metaFor(task({ dueAt: "2026-12-11" }), now), "ENG-1 · due tomorrow");
  assert.equal(metaFor(task({ dueAt: "2026-12-10" }), now), "ENG-1 · due today");
  assert.equal(metaFor(task({ dueAt: "2026-12-08" }), now), "ENG-1 · 2 days overdue");
  assert.equal(metaFor(task({ dueAt: "2026-12-14" }), now), "ENG-1 · due Monday");
  assert.equal(metaFor(task({ project: "Payments" }), now), "ENG-1 · Payments");
});

test("senderFor: teammate, future you, the crew", () => {
  assert.deepEqual(senderFor({ assignee: mehul, assigneeSlack: "S1", assignedBy: priya, assignedBySlack: "S2" }), { name: "Priya", slackUserId: "S2" });
  assert.equal(senderFor({ assignee: mehul, assigneeSlack: "S1", assignedBy: mehul }).name, "Future you");
  assert.equal(senderFor({ assignee: mehul, assigneeSlack: "S1" }).name, "The crew");
  assert.deepEqual(senderFor({ assignee: mehul, assignedBy: { ...priya, avatarUrl: "https://x/p.png" } }), { name: "Priya", photoUrl: "https://x/p.png" });
});
