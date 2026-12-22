// The Slack side with a fake Slack: message text, buttons, linking and delivery.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { App } from "@slack/bolt";
import { createConnector } from "../src/connectors/index.js";
import sandbox, { type Sandbox } from "../src/connectors/sandbox.js";
import { dayIn } from "../src/core/days.js";
import { Engine } from "../src/core/engine.js";
import { SlackIdentity } from "../src/core/identity.js";
import type { JobCard, Sender } from "../src/render/model.js";
import { closedBlocks, doneBlocks, errorBlocks, fallbackText, jobBlocks, type JobState } from "../src/slack/blocks.js";
import { registerButtons } from "../src/slack/buttons.js";
import { registerCommands } from "../src/slack/commands.js";
import { SlackDelivery } from "../src/slack/delivery.js";
import type { SlackClient } from "../src/slack/files.js";
import { sendDemoJob } from "../src/slack/demo-jobs.js";
import { homeView } from "../src/slack/home.js";
import { slackPerson, withPhoto } from "../src/slack/people.js";
import { ctxWith, fakeIdentity, FakeDelivery, priya, quiet, setup, task, tempDir } from "./helpers.js";
import { Store } from "../src/core/store.js";

const job = (over: Partial<JobCard> = {}): JobCard => ({ objective: "Fix the checkout bug", sender: { name: "Priya" }, line: "will appreciate this", detail: "Details.", meta: "ENG-1 · due tomorrow", ...over });
const state = (over: Partial<JobState> = {}): JobState => ({ job: job(), url: "https://example.com/ENG-1", cardFileId: "F1", demo: false, ...over });
const slackError = (error: string) => Object.assign(new Error(`An API error occurred: ${error}`), { data: { error } });

type Handler = (args: Record<string, unknown>) => Promise<void>;

function fakeApp() {
  const handlers: Record<string, Handler> = {};
  const add = (id: string | RegExp, fn: Handler) => void (handlers[String(id)] = fn);
  return { app: { action: add, command: add, event: add } as unknown as App, handlers };
}

// ---------- Text from tickets can't do anything in Slack ----------

/** Every piece of text in the blocks that Slack would format. */
function formatted(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(formatted);
  if (!value || typeof value !== "object") return [];
  const o = value as Record<string, unknown>;
  return o.type === "mrkdwn" ? [o.text as string] : Object.values(o).flatMap(formatted);
}

test("titles, names and errors can't mention people or make links", () => {
  const nasty = "<!channel> & <https://evil.example|click> <@U1>";
  const s = state({ job: job({ objective: nasty, sender: { name: nasty } }) });
  const texts = [
    ...formatted(doneBlocks(s, `${nasty} appreciated this`, new Date())),
    ...formatted(closedBlocks(s, `Reassigned to ${nasty}.`)),
    ...formatted(errorBlocks(s, nasty)),
    ...formatted(homeView([{ id: "jira", name: "Jira", error: nasty }, { id: "x", name: "X", connectedAs: nasty }], [])),
    fallbackText(s.job),
  ];
  assert.ok(texts.length >= 7);
  for (const t of texts) assert.doesNotMatch(t, /<(?!!date)/, t);
  assert.ok(texts.some((t) => t.includes("&lt;!channel&gt; &amp; ")));
});

test("*stars*, ~tildes~, _underscores_ and `backticks` in a title don't format anything", () => {
  const s = state({ job: job({ objective: "Fix *all* the ~old~ _odd_ `bits` in snake_case_name" }) });
  const done = formatted(doneBlocks(s, "*Pri* appreciated this", new Date()))[0]!;
  assert.match(done, /^:white_check_mark: \*[^*~`]+\* is done\. [^*~`]+$/);
  assert.match(formatted(closedBlocks(s, "why"))[0]!, /^~[^*~`]+~$/);
  assert.doesNotMatch(done, /(^|\s)_|_(\s|$)/);
  assert.match(done, /snake_case_name/);
});

test("words the card can't draw are written in the message", () => {
  const texts = formatted(jobBlocks(state({ job: job({ objective: "決済のバグを修正する", sender: { name: "田中" } }) })));
  assert.match(texts[0]!, /^\*決済のバグを修正する\*\n田中 will appreciate this\./);
  assert.equal(formatted(jobBlocks(state())).length, 1); // just the usual note
});

// ---------- Snooze ----------

const press = (h: Handler, client: unknown, s: JobState, ts: string) =>
  h({
    ack: async () => undefined,
    client,
    logger: { error() {} },
    body: { type: "block_actions", user: { id: "SLACK_MEHUL" }, channel: { id: "D1" }, message: { ts }, actions: [{ value: JSON.stringify(s) }] },
  });

test("Snooze on a real ticket: Crew keeps the time itself. A double-click counts once", async () => {
  const { connector, delivery, engine, store } = setup();
  await engine.poll(connector);
  connector.set(task(), priya);
  await engine.poll(connector);
  const { app, handlers } = fakeApp();
  registerButtons(app, { engine, delivery, snoozeMinutes: 60 });
  const s = state({ task: { connector: "fake", id: "t1", tool: "Fake" } });
  await Promise.all([press(handlers.job_snooze!, {}, s, "ts-1"), press(handlers.job_snooze!, {}, s, "ts-1")]);
  assert.equal(delivery.sent.filter((x) => x.kind === "snooze").length, 1);
  const minutes = (Date.parse(store.task("fake", "t1")!.snoozedUntil!) - Date.now()) / 60_000;
  assert.ok(minutes > 59 && minutes <= 60);
});

test("Snooze on a demo job: Slack brings it back. A double-click counts once", async () => {
  const { engine } = setup();
  const delivery = new FakeDelivery();
  const { app, handlers } = fakeApp();
  registerButtons(app, { engine, delivery, snoozeMinutes: 60 });
  let scheduled = 0;
  const client = { chat: { scheduleMessage: async () => void (scheduled += 1) } };
  const s = state({ demo: true });
  await Promise.all([press(handlers.job_snooze!, client, s, "1"), press(handlers.job_snooze!, client, s, "1")]);
  assert.equal(scheduled, 1);
});

// ---------- Who gets whose tickets ----------

const slackWith = (lookup: () => Promise<unknown>) => ({ users: { lookupByEmail: lookup } }) as unknown as SlackClient;

test("someone Slack can't find is remembered; a Slack error is passed on, so the card is tried again", async () => {
  const store = new Store(tempDir());
  let calls = 0;
  let answer: () => Promise<unknown> = async () => { throw slackError("internal_error"); };
  const identity = new SlackIdentity(slackWith(() => (calls += 1, answer())), store);
  await assert.rejects(identity.slackUserFor("jira", priya), /internal_error/);

  answer = async () => ({ user: { id: "U1" } });
  assert.equal(await identity.slackUserFor("jira", priya), "U1");

  answer = async () => { throw slackError("users_not_found"); };
  const stranger = { id: "x", name: "X", email: "x@example.com" };
  calls = 0;
  assert.equal(await identity.slackUserFor("jira", stranger), undefined);
  assert.equal(await identity.slackUserFor("jira", stranger), undefined);
  assert.equal(calls, 1);
});

test("an email match beats a link, so an old wrong link can't take someone's tickets", async () => {
  const store = new Store(tempDir());
  store.setLink("jira", priya.id, "U_BOB");
  store.setLink("jira", "hidden", "U_CY");
  const identity = new SlackIdentity(slackWith(async () => ({ user: { id: "U_PRIYA" } })), store);
  assert.equal(await identity.slackUserFor("jira", priya), "U_PRIYA");
  assert.equal(await identity.slackUserFor("jira", { id: "hidden", name: "Cy" }), "U_CY"); // no email: the link counts
});

async function pickLink(byEmail: () => Promise<string | undefined>, email?: string) {
  const { engine, store, delivery } = setup();
  const { app, handlers } = fakeApp();
  registerCommands(app, { engine, store, delivery, identity: { slackUserByEmail: byEmail, timeZone: async () => undefined } });
  let said = "";
  await handlers.link_pick!({
    ack: async () => undefined,
    respond: async (r: { text: string }) => void (said = r.text),
    logger: { error() {}, info() {} },
    body: { type: "block_actions", user: { id: "U_BOB" }, actions: [{ value: JSON.stringify({ c: "fake", id: "u-priya", name: "Priya Shah", email }) }] },
  });
  return { said, linked: store.link("fake", "u-priya") };
}

test("/crew link: you can't claim someone whose email belongs to someone else in Slack", async () => {
  const taken = await pickLink(async () => "U_PRIYA", "priya@example.com");
  assert.equal(taken.linked, undefined);
  assert.match(taken.said, /same email as <@U_PRIYA>/);

  const unsure = await pickLink(async () => { throw slackError("internal_error"); }, "priya@example.com");
  assert.equal(unsure.linked, undefined);
  assert.match(unsure.said, /again in a minute/);
});

test("/crew link still works for your own account, and when the email is unknown", async () => {
  assert.equal((await pickLink(async () => "U_BOB", "bob@example.com")).linked, "U_BOB");
  assert.equal((await pickLink(async () => undefined, "bob@home.example")).linked, "U_BOB");
  assert.equal((await pickLink(async () => assert.fail("nothing to look up"))).linked, "U_BOB");
});

// ---------- Delivery ----------

test("a card that couldn't be posted doesn't leave its picture behind", async () => {
  const deleted: string[] = [];
  const client = {
    files: { uploadV2: async () => ({ files: [{ files: [{ id: "F9" }] }] }), delete: async ({ file }: { file: string }) => void deleted.push(file) },
    chat: { postMessage: async () => { throw slackError("internal_error"); } },
  } as unknown as SlackClient;
  await assert.rejects(new SlackDelivery(client).sendJob("U1", job(), { url: "https://example.com" }), /internal_error/);
  assert.deepEqual(deleted, ["F9"]);
});

test("closing a celebrated card takes the animation off", async () => {
  const updates: Array<Record<string, unknown>> = [];
  const deleted: string[] = [];
  const client = { files: { delete: async ({ file }: { file: string }) => void deleted.push(file) }, chat: { update: async (m: Record<string, unknown>) => void updates.push(m) } } as unknown as SlackClient;
  const card = { channel: "D1", ts: "1", cardFileId: "F1" };
  await new SlackDelivery(client).close(card, state({ gifFileId: "G1" }), "Newer card.");
  assert.deepEqual(updates[0]!.file_ids, []);
  assert.deepEqual(deleted, ["G1"]);
});

// ---------- People, demos and plain messages ----------

test("a photo or profile that failed to load is tried again on the next card", async () => {
  const realFetch = globalThis.fetch;
  const answers = [() => Promise.reject(new Error("offline")), async () => new Response("", { status: 503 }), async () => new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } })];
  let downloads = 0;
  globalThis.fetch = (async () => answers[Math.min(downloads++, 2)]!()) as typeof fetch;
  let lookups = 0;
  const info = async () => {
    lookups += 1;
    if (lookups === 1) throw slackError("internal_error");
    return { user: { tz: "Europe/Paris", profile: { first_name: "Pri", image_192: "https://photos.example/pri.png" } } };
  };
  const client = { users: { info } } as unknown as SlackClient;
  const card: { sender: Sender } = { sender: { name: "Pri", slackUserId: "U_PHOTO_TEST" } };
  try {
    const got: boolean[] = [];
    for (let i = 0; i < 5; i++) got.push(!!(await withPhoto(client, card)).sender.avatar);
    assert.deepEqual(got, [false, false, false, true, true]); // no profile, offline, 503, there it is, remembered
    assert.deepEqual([lookups, downloads], [2, 3]);
    assert.equal(await new SlackIdentity(client, new Store(tempDir())).timeZone("U_PHOTO_TEST"), "Europe/Paris");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a time zone Crew doesn't know is ignored", async () => {
  const client = { users: { info: async () => ({ user: { tz: "Mars/Olympus" } }) } } as unknown as SlackClient;
  assert.equal(await new SlackIdentity(client, new Store(tempDir())).timeZone("U_MARS"), undefined);
});

test("/crew demo doesn't mind capitals or nonsense", async () => {
  const client = { users: { list: async () => ({ members: [] }) } } as unknown as SlackClient;
  const lineFor = async (scenario: string) => {
    const delivery = new FakeDelivery();
    await sendDemoJob(client, delivery, "U1", scenario);
    return delivery.sent[0]!.line;
  };
  assert.equal(await lineFor("Overdue"), "will really appreciate this");
  assert.equal(await lineFor("constructor"), "will appreciate this");
});

test("/crew sandbox overdue is due on the person's own yesterday", async () => {
  const { store, delivery } = setup();
  const zones: Record<string, string> = { U_FIRST: "Pacific/Kiritimati", U_LAST: "Etc/GMT+12" }; // always on different days
  const { connector } = createConnector(sandbox, { CREW_SANDBOX: "on" }, ctxWith(fetch));
  const engine = new Engine({ connectors: [connector!], store, identity: fakeIdentity, delivery, log: quiet, pollMs: 60_000 });
  const { app, handlers } = fakeApp();
  registerCommands(app, { engine, store, delivery, identity: { slackUserByEmail: async () => undefined, timeZone: async () => undefined } });
  const client = { users: { info: async ({ user }: { user: string }) => ({ user: { tz: zones[user], profile: { first_name: user } } }) } };
  const due: Array<string | undefined> = [];
  for (const user_id of Object.keys(zones)) {
    await handlers["/crew"]!({ command: { user_id, text: "sandbox overdue" }, client, ack: async () => undefined, respond: async () => undefined, logger: { error() {} } });
    due.push((connector as Sandbox).list().find((t) => t.assignee?.id === user_id)?.dueAt);
  }
  const yesterday = (zone: string) => dayIn(Date.now() - 86_400_000, zone);
  assert.deepEqual(due, Object.values(zones).map(yesterday));
  assert.notEqual(due[0], due[1]);
});

test("a plain message gets one pointer to /crew help, not one after every message", async () => {
  const { engine, store, delivery } = setup();
  const { app, handlers } = fakeApp();
  registerCommands(app, { engine, store, delivery, identity: { slackUserByEmail: async () => undefined, timeZone: async () => undefined } });
  const posted: Array<{ channel: string; text: string }> = [];
  const client = { chat: { postMessage: async (m: { channel: string; text: string }) => void posted.push(m) } };
  const say = (event: Record<string, unknown>) => handlers.message!({ client, logger: { error() {} }, event: { channel: "D1", channel_type: "im", ...event } });

  await say({ bot_id: "B1", user: "U_CREW" }); // Crew's own messages
  await say({ subtype: "message_changed" });
  await say({ user: "U1", channel_type: "channel" });
  assert.equal(posted.length, 0);
  await say({ user: "U1", text: "hello, can you help?" });
  await say({ user: "U1", text: "thanks" });
  await say({ user: "U2", text: "hi", channel: "D2" });
  assert.deepEqual(posted.map((p) => p.channel), ["D1", "D2"]);
  assert.match(posted[0]!.text, /\/crew help/);
});

test("/crew link says when a tool couldn't be searched, instead of \"nobody matches\"", async () => {
  const answer = async (searchPeople: () => Promise<Array<{ id: string; name: string }>>) => {
    const { engine, connector, store, delivery } = setup();
    Object.assign(connector, { searchPeople });
    const { app, handlers } = fakeApp();
    registerCommands(app, { engine, store, delivery, identity: { slackUserByEmail: async () => undefined, timeZone: async () => undefined } });
    const said: string[] = [];
    await handlers["/crew"]!({ command: { user_id: "U1", text: "link Sam" }, ack: async () => undefined, respond: async (m: { text: string }) => void said.push(m.text), logger: { error() {} } });
    return said.join("\n");
  };
  assert.equal(await answer(async () => []), 'Nobody in Fake matches "Sam".');
  assert.equal(await answer(async () => { throw new Error("Fake: HTTP 403 <!here>"); }), "Couldn't look in Fake: HTTP 403 &lt;!here&gt;");
  assert.equal(await answer(async () => [{ id: "1", name: "Sam" }]), "Which one is you?");
});

test("a teammate listed as \"Rivera, Sam\" is Sam on demo cards too", async () => {
  const client = (id: string, profile: object) => ({ users: { info: async () => ({ user: { id, profile } }) } }) as unknown as SlackClient;
  // Slack fills in first_name itself, by splitting at the space.
  assert.equal((await slackPerson(client("U_RIVERA", { real_name: "Rivera, Sam", first_name: "Rivera,", last_name: "Sam" }), "U_RIVERA"))?.firstName, "Sam");
  assert.equal((await slackPerson(client("U_MARY", { real_name: "Mary Ann Smith", first_name: "Mary Ann" }), "U_MARY"))?.firstName, "Mary Ann");
});
