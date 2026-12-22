// /crew: help, demo, status, sync, link, unlink, sandbox.

import type { App, BlockAction, ButtonAction, RespondFn } from "@slack/bolt";
import { reasonFrom, type Person } from "../connectors/kit.js";
import { isSandbox } from "../connectors/sandbox.js";
import { dayIn } from "../core/days.js";
import type { Delivery, Engine } from "../core/engine.js";
import type { Identity } from "../core/identity.js";
import type { Store } from "../core/store.js";
import { esc } from "./blocks.js";
import { describe } from "./buttons.js";
import { sendDemoJob } from "./demo-jobs.js";
import type { SlackClient } from "./files.js";
import { homeView, repLine, statusLine } from "./home.js";
import { randomTeammate, slackPerson } from "./people.js";

const HELP = [
  "*Crew commands*",
  "`/crew demo [self | crew | overdue | long]`: send yourself a demo job",
  "`/crew status`: connected tools, your links and your rep",
  "`/crew link <your name or email>`: when your email in Jira or Linear isn't your Slack email",
  "`/crew unlink <tool>`: undo a link",
  "`/crew sync`: check for new tickets now",
  "`/crew sandbox`: pretend tickets, when the sandbox is on",
].join("\n");

const SANDBOX_HELP = [
  "*Sandbox*: a pretend ticket tool, for trying Crew without Jira or Linear.",
  "`/crew sandbox new [title]`: a teammate assigns you a ticket",
  "`/crew sandbox self [title]`: you assign yourself one",
  "`/crew sandbox bot [title]`: an automation assigns one",
  "`/crew sandbox overdue [title]`: one that was due yesterday",
  "`/crew sandbox done <KEY>`: finish it in the \"tool\" (the card celebrates)",
  "`/crew sandbox cancel <KEY>` · `/crew sandbox reopen <KEY>` · `/crew sandbox list`",
].join("\n");

const SMALL_TALK =
  "I'm not much of a talker. I bring you your tickets, and the buttons on each card do the rest. " +
  "Type `/crew help` to see what else I can do, or `/crew demo` for a sample.";

const HOUR = 3_600_000;

interface Deps {
  engine: Engine;
  store: Store;
  delivery: Delivery;
  identity: Pick<Identity, "slackUserByEmail" | "timeZone">;
}

export function registerCommands(app: App, deps: Deps): void {
  const { engine, store, delivery, identity } = deps;

  const publishHome = async (client: SlackClient, userId: string) => {
    const zone = await identity.timeZone(userId);
    await client.views.publish({ user_id: userId, view: homeView(engine.statuses(), store.linksFor(userId), store.player(userId), zone) });
  };

  app.event("app_home_opened", async ({ event, client, logger }) => {
    if (event.tab !== "home") return;
    await publishHome(client, event.user).catch((e: unknown) => logger.error(e));
  });

  // Crew only knows commands. If someone writes to it anyway, say so instead of ignoring them,
  // but not after every message. (Needs message.im and im:history, see slack-manifest.yml.)
  const answered = new Map<string, number>();
  app.event("message", async ({ event, client, logger }) => {
    const m = event as { channel: string; channel_type?: string; subtype?: string; bot_id?: string; user?: string; thread_ts?: string };
    if (m.channel_type !== "im" || m.subtype || m.bot_id || !m.user) return;
    if (Date.now() - (answered.get(m.user) ?? 0) < HOUR) return;
    answered.set(m.user, Date.now());
    await client.chat
      .postMessage({ channel: m.channel, text: SMALL_TALK, ...(m.thread_ts ? { thread_ts: m.thread_ts } : {}) })
      .catch((e: unknown) => logger.error("Couldn't answer a message", e));
  });

  app.action(/^home_demo_/, async ({ ack, body, client, logger }) => {
    await ack();
    const b = body as BlockAction;
    const scenario = (b.actions[0] as ButtonAction | undefined)?.value ?? "assigned";
    await sendDemoJob(client, delivery, b.user.id, scenario).catch((e: unknown) => logger.error("Couldn't send demo job", e));
  });

  app.command("/crew", async ({ ack, command, client, respond, logger }) => {
    const text = command.text.trim();
    const [sub = "help", ...rest] = text.split(/\s+/);
    const arg = rest.join(" ");
    const userId = command.user_id;
    const say = (t: string) => respond({ response_type: "ephemeral", text: t });
    await ack();
    try {
      switch (sub.toLowerCase()) {
        case "demo": {
          const dm = await sendDemoJob(client, delivery, userId, arg || "assigned");
          // Only point the way when the command was typed somewhere other than the Crew DM.
          if (dm !== command.channel_id) await say("Sent you a demo job. It's in your DM with Crew.");
          return;
        }
        case "status":
          return void (await say(statusText(engine, store, userId, await identity.timeZone(userId))));
        case "sync": {
          const ids = engine.statuses().map((s) => s.id);
          if (!ids.length) return void (await say("No ticket tool is connected, so there's nothing to sync."));
          await Promise.all(ids.map((id) => engine.syncNow(id)));
          return void (await say(`Synced. ${engine.statuses().map(statusLine).join("\n")}`));
        }
        case "link":
          return void (await link(engine, store, userId, arg, respond));
        case "unlink": {
          const tool = arg.toLowerCase();
          if (!tool) return void (await say("Which tool? For example `/crew unlink jira`."));
          return void (await say(store.unlink(tool, userId) ? `Unlinked from ${tool}. You'll be matched by email again.` : `You weren't linked to ${tool}.`));
        }
        case "sandbox":
          return void (await sandbox(engine, client, userId, arg, say));
        default:
          return void (await say(HELP));
      }
    } catch (err) {
      logger.error(`/crew ${text} failed`, err);
      await say(`That didn't work: ${esc(describe(err))}`).catch(() => undefined);
    }
  });

  // "That's me" on a /crew link result.
  app.action("link_pick", async ({ ack, body, respond, logger }) => {
    await ack();
    const b = body as BlockAction;
    const value = (b.actions[0] as ButtonAction | undefined)?.value;
    if (!value) return;
    const pick = JSON.parse(value) as { c: string; id: string; name: string; email?: string };
    const tool = engine.connector(pick.c)?.name ?? pick.c;
    // If Slack knows whose email that is, it's settled: nobody else can claim their tickets.
    let match: string | undefined;
    try {
      match = pick.email ? await identity.slackUserByEmail(pick.email) : undefined;
    } catch (err) {
      logger.error("Couldn't check who has that email", err);
      await respond({ replace_original: true, text: "Slack couldn't check that account just now. Try `/crew link` again in a minute." });
      return;
    }
    if (match && match !== b.user.id) {
      await respond({ replace_original: true, text: `${esc(pick.name)} in ${tool} has the same email as <@${match}>, so those tickets go to them. You can only link an account that's yours.` });
      return;
    }
    const owner = store.link(pick.c, pick.id);
    if (owner && owner !== b.user.id) {
      await respond({ replace_original: true, text: `${esc(pick.name)} in ${tool} is already linked to <@${owner}>. They can run \`/crew unlink ${pick.c}\` first.` });
      return;
    }
    store.setLink(pick.c, pick.id, b.user.id);
    logger.info(`${b.user.id} linked themselves to ${pick.name} in ${tool}.`);
    await respond({ replace_original: true, text: `Linked: you're *${esc(pick.name)}* in ${tool}. New tickets assigned to them will come to you here.` });
  });
}

function statusText(engine: Engine, store: Store, userId: string, zone?: string): string {
  const statuses = engine.statuses();
  const tools = statuses.length ? statuses.map(statusLine).join("\n") : "No ticket tool connected yet. Add Jira or Linear to `.env`.";
  const links = store.linksFor(userId);
  const p = store.player(userId);
  const you = [
    links.length ? `Linked by hand: ${links.join(", ")}` : "No links by hand, so tickets find you by email. Is yours different there? Type `/crew link your-name`.",
    repLine(p, new Date(), zone).replace("*Your rep:*", "Rep:"),
  ];
  return `${tools}\n\n*You*\n${you.join("\n")}`;
}

async function link(engine: Engine, store: Store, userId: string, query: string, respond: RespondFn): Promise<void> {
  if (!query) {
    await respond({ response_type: "ephemeral", text: "Who are you in your ticket tool? For example `/crew link Priya` or `/crew link priya@work.com`." });
    return;
  }
  const tools = engine.statuses().map((s) => engine.connector(s.id)!).filter((c) => c.searchPeople && c.id !== "sandbox");
  if (!tools.length) {
    await respond({ response_type: "ephemeral", text: "No connected tool supports linking." });
    return;
  }
  const results = await Promise.all(
    tools.map(async (c) => {
      try {
        return { c, people: await c.searchPeople!(query) };
      } catch (err) {
        return { c, people: [] as Person[], problem: `Couldn't look in ${c.name}: ${esc(reasonFrom(c.name, err))}` };
      }
    }),
  );
  const problems = results.flatMap((r) => r.problem ?? []);
  const blocks = results.flatMap(({ c, people }) =>
    people.slice(0, 5).map((p) => {
      const mine = store.link(c.id, p.id) === userId;
      return {
        type: "section" as const,
        text: { type: "mrkdwn" as const, text: `*${esc(p.name)}* in ${c.name}${p.email ? ` · ${esc(p.email)}` : ""}${mine ? " · linked to you" : ""}` },
        accessory: {
          type: "button" as const,
          action_id: "link_pick",
          text: { type: "plain_text" as const, text: "That's me" },
          value: JSON.stringify({ c: c.id, id: p.id, name: p.name, email: p.email }),
        },
      };
    }),
  );
  if (!blocks.length) {
    const searched = results.filter((r) => !r.problem).map((r) => r.c.name);
    const nobody = searched.length ? [`Nobody in ${searched.join(" or ")} matches "${esc(query)}".`] : [];
    await respond({ response_type: "ephemeral", text: [...nobody, ...problems].join("\n") });
    return;
  }
  const title = ["Which one is you?", ...problems].join("\n");
  await respond({ response_type: "ephemeral", text: title, blocks: [{ type: "section", text: { type: "mrkdwn", text: title } }, ...blocks] });
}

const SAMPLE_TITLES = [
  "Fix the flaky login test",
  "Update the onboarding emails",
  "Add dark mode to settings",
  "Speed up the search page",
  "Write the Q1 launch notes",
];

async function sandbox(engine: Engine, client: SlackClient, userId: string, arg: string, say: (t: string) => Promise<unknown>): Promise<void> {
  const sbx = engine.connector("sandbox");
  if (!isSandbox(sbx)) {
    await say("The sandbox is off. Add `CREW_SANDBOX=on` to `.env` and restart Crew.");
    return;
  }
  const [verb = "help", ...rest] = arg.split(/\s+/).filter(Boolean);
  const title = rest.join(" ") || SAMPLE_TITLES[Math.floor(Math.random() * SAMPLE_TITLES.length)]!;
  const me = await slackPerson(client, userId);
  const you: Person = { id: userId, name: me?.firstName ?? "You", slackUserId: userId };

  const assign = async (assignedBy: Person | undefined, extra: { dueAt?: string } = {}) => {
    const t = sbx.add({ title, assignee: you, assignedBy, description: "A pretend ticket from the Crew sandbox.", ...extra });
    await engine.syncNow("sandbox");
    const from = !assignedBy ? "" : assignedBy.id === you.id ? " from yourself" : assignedBy.isBot ? " from an automation" : ` from ${esc(assignedBy.name)}`;
    await say(`Assigned *${t.key}* to you${from}. Your card is in your DM with Crew.`);
  };
  const change = async (status: "done" | "canceled" | "open", said: string) => {
    const key = rest[0];
    if (!key) return void (await say(`Which ticket? For example \`/crew sandbox ${verb} SBX-1\`.`));
    const t = sbx.setStatus(key, status);
    await engine.syncNow("sandbox");
    await say(`${t.key} ${said}.`);
  };

  switch (verb.toLowerCase()) {
    case "new": {
      const mate = await randomTeammate(client, userId);
      const person = mate ? await slackPerson(client, mate) : undefined;
      return assign(mate && person ? { id: mate, name: person.firstName, slackUserId: mate } : { id: "priya", name: "Priya Shah" });
    }
    case "self":
      return assign(you);
    case "bot":
      return assign({ id: "automation", name: "Sandbox automation", isBot: true });
    case "overdue":
      return assign({ id: "priya", name: "Priya Shah" }, { dueAt: dayIn(Date.now() - 24 * HOUR, me?.timeZone) });
    case "done":
      return change("done", "is done in the sandbox. Watch the card");
    case "cancel":
      return change("canceled", "was closed without being done");
    case "reopen":
      return change("open", "is open again");
    case "list": {
      const tasks = sbx.list();
      return void (await say(tasks.length ? tasks.map((t) => `${t.key} · ${t.status} · ${esc(t.title)}`).join("\n") : "No sandbox tickets yet. Try `/crew sandbox new`."));
    }
    default:
      return void (await say(SANDBOX_HELP));
  }
}
