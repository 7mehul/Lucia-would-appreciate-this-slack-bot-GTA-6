import assert from "node:assert/strict";
import { test } from "node:test";
import { doneCardFor } from "../src/core/done.js";
import { closedBlocks, doneBlocks } from "../src/slack/blocks.js";
import { homeView, repLine } from "../src/slack/home.js";

const now = new Date(2026, 11, 20, 12);

test("home: shows your rep, level, jobs and streak", () => {
  assert.equal(repLine({ rep: 650, jobsDone: 4, streakDays: 3, lastDoneDay: "2026-12-20" }, now), "*Your rep:* 650 · level 2 · 4 jobs done · 3-day streak");
  assert.equal(repLine({ rep: 150, jobsDone: 1, streakDays: 1, lastDoneDay: "2026-12-19" }, now), "*Your rep:* 150 · level 1 · 1 job done · 1-day streak");
  assert.match(repLine({ rep: 0, jobsDone: 0, streakDays: 0 }, now), /none yet/);
});

test("home: a streak that lapsed isn't shown", () => {
  assert.equal(repLine({ rep: 150, jobsDone: 1, streakDays: 4, lastDoneDay: "2026-12-10" }, now), "*Your rep:* 150 · level 1 · 1 job done");
});

test("home: the rep line sits under the intro", () => {
  const view = homeView([], [], { rep: 150, jobsDone: 1, streakDays: 1 });
  const texts = view.blocks.map((b) => (b as { text?: { text?: string } }).text?.text ?? "");
  assert.match(texts[2]!, /^\*Your rep:\* 150/);
  assert.equal(homeView([], []).blocks[2]!.type, "divider");
});

// ---------- A reopened ticket's done and closed messages name the ticket ----------


const reopened = {
  objective: "Take another look",
  title: "Fix the checkout bug",
  sender: { name: "Priya" },
  line: "will appreciate this",
  detail: "Fix the checkout bug",
  meta: "ENG-1 · High",
};
const state = { job: reopened, url: "https://example.com/ENG-1", cardFileId: "F1", demo: false };
const textOf = (b: unknown) => (b as { text?: { text?: string } }).text?.text ?? "";

test("reopened: the done card, done line and closed line use the ticket's title", () => {
  const done = doneCardFor(reopened, { rep: 200, level: 1, streakDays: 1 });
  assert.equal(done.objective, "Fix the checkout bug");
  assert.equal("title" in done, false);
  assert.match(textOf(doneBlocks(state, "appreciated this", new Date())[0]), /^:white_check_mark: \*Fix the checkout bug\* is done\./);
  assert.equal(textOf(closedBlocks(state, "Closed.")[0]), "~Fix the checkout bug~");
});

test("a normal card is unchanged", () => {
  const { title: _t, ...job } = reopened;
  assert.equal(doneCardFor({ ...job, objective: "Ship it" }, { rep: 150, level: 1, streakDays: 1 }).objective, "Ship it");
});
