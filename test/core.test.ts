import assert from "node:assert/strict";
import { test } from "node:test";
import { diffTask, isOverdue } from "../src/core/diff.js";
import { awardRep, currentStreak } from "../src/core/players.js";
import { Store } from "../src/core/store.js";
import { metaFor, objectiveFor, detailFor } from "../src/core/titles.js";
import { firstName, senderFor } from "../src/core/sender.js";
import { task, priya, mehul, tempDir } from "./helpers.js";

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

test("titles keep words that only look like ticket keys or tags", () => {
  for (const title of ["UTF-8 names break the export", "SHA-256: checksum mismatch", "PAY-7 needs refunds first", "(Re)design the homepage"]) {
    assert.equal(objectiveFor(title, { key: "ENG-142" }), title);
  }
  assert.equal(objectiveFor("ENG-141 fix login", { key: "ENG-142" }), "Fix login"); // its own project
  assert.equal(objectiveFor("PAY-7: fix refunds", { key: "ENG-142" }), "Fix refunds"); // clearly set apart
  assert.equal(objectiveFor("ENG-142", { key: "ENG-142" }), "ENG-142"); // nothing else to show
});

test("detailFor drops formatting and emoji, not snake_case", () => {
  assert.equal(detailFor(task({ description: "## The `user_id` field\n> is **null** 🚀 today." })), "The user_id field is null today.");
});

// ---------- Streaks ----------

const noon = (day: number, month = 11) => new Date(2026, month, day, 12);

test("a streak survives the weekend, but not a missed weekday", () => {
  const s = new Store(tempDir());
  for (const day of [14, 15, 16, 17, 18]) awardRep(s, "U", "low", noon(day)); // Monday to Friday
  const p = s.player("U");
  assert.equal(p.streakDays, 5);
  for (const day of [19, 20, 21]) assert.equal(currentStreak(p, noon(day)), 5); // Saturday, Sunday, Monday
  assert.equal(currentStreak(p, noon(22)), 0); // nothing done on Monday

  assert.equal(awardRep(s, "U", "low", noon(21)).streakDays, 6);
  assert.equal(awardRep(s, "U", "low", noon(21)).streakDays, 6); // twice in a day counts once
  assert.equal(awardRep(s, "U", "low", noon(23)).streakDays, 1); // Tuesday was missed
});

test("working on a weekend adds to the streak", () => {
  const s = new Store(tempDir());
  assert.deepEqual([18, 19, 20, 21].map((day) => awardRep(s, "U", "low", noon(day)).streakDays), [1, 2, 3, 4]);
});

test("a day ends when it ends for them, also when the clocks change", () => {
  const s = new Store(tempDir());
  const zone = "America/New_York";
  awardRep(s, "U", "low", new Date("2026-10-30T16:00:00Z"), zone); // Friday
  awardRep(s, "U", "low", new Date("2026-11-03T04:30:00Z"), zone); // still Monday there; clocks went back on Sunday
  assert.equal(s.player("U").streakDays, 2);
  assert.equal(s.player("U").lastDoneDay, "2026-11-02");
});

test("the same moment can be a different day of someone's streak", () => {
  const s = new Store(tempDir());
  const at = new Date("2026-12-23T01:00:00Z");
  awardRep(s, "U_LA", "low", at, "America/Los_Angeles");
  awardRep(s, "U_AKL", "low", new Date("2026-12-22T12:00:00Z"), "Pacific/Auckland");
  assert.deepEqual([s.player("U_LA").lastDoneDay, s.player("U_AKL").lastDoneDay], ["2026-12-22", "2026-12-23"]);
  // At this moment it's the 23rd in California, but already the 24th in Auckland.
  const later = new Date("2026-12-23T12:00:00Z");
  assert.equal(currentStreak(s.player("U_LA"), later, "America/Los_Angeles"), 1);
  assert.equal(currentStreak(s.player("U_LA"), later, "Pacific/Auckland"), 0); // there, the 23rd was missed
});

test("a streak saved by Crew 1.0 (without leading zeros) carries on", () => {
  const s = new Store(tempDir());
  Object.assign(s.player("U"), { streakDays: 3, lastDoneDay: "2026-12-8" });
  assert.equal(currentStreak(s.player("U"), noon(9)), 3);
  assert.equal(awardRep(s, "U", "low", noon(8)).streakDays, 3);
  assert.equal(awardRep(s, "U", "low", noon(9)).streakDays, 4);
});

// ---------- Due dates ----------

test("a ticket is due until the end of the day where its assignee is", () => {
  const t = task({ dueAt: "2026-12-22" });
  const at = Date.parse("2026-12-23T01:00:00Z"); // 5 pm on the 22nd in California, 2 pm on the 23rd in Auckland
  assert.equal(isOverdue(t, at, "America/Los_Angeles"), false);
  assert.equal(isOverdue(t, at, "Pacific/Auckland"), true);
  assert.equal(metaFor(t, new Date(at), "America/Los_Angeles"), "ENG-1 · due today");
  assert.equal(metaFor(t, new Date(at), "Pacific/Auckland"), "ENG-1 · 1 day overdue");
  // With a time, it's the same moment everywhere, but not always the same day.
  const timed = task({ dueAt: "2026-12-23T03:00:00Z" });
  assert.equal(isOverdue(timed, at, "Pacific/Auckland"), false);
  assert.equal(metaFor(timed, new Date(at), "America/Los_Angeles"), "ENG-1 · due today");
  assert.equal(metaFor(timed, new Date("2026-12-22T06:00:00Z"), "Europe/Paris"), "ENG-1 · due tomorrow");
});

test("first names, also when they come last", () => {
  const names = { "Sam Rivera": "Sam", "Rivera, Sam": "Sam", "van der Berg, Anna Maria": "Anna", "Rivera, Sam (Contractor)": "Sam", "Sam Rivera, PhD": "Sam", "Sam Rivera, III": "Sam", "Rivera, Vi": "Vi", Cher: "Cher" };
  for (const [name, first] of Object.entries(names)) assert.equal(firstName(name), first);
});
