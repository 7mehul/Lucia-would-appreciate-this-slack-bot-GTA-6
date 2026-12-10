import { App, type BlockAction, type ButtonAction, type LogLevel } from "@slack/bolt";
import { loadConfig } from "./config.js";
import { demoDone, demoJobs } from "./demo.js";
import { renderDoneGif, renderJobCardPng } from "./render/render.js";
import {
  cardAltText,
  doneBlocks,
  errorBlocks,
  fallbackText,
  jobBlocks,
  snoozedBlocks,
  workingBlocks,
  type JobState,
} from "./slack/blocks.js";
import { uploadImage, waitForPreview, withFileRetry, type SlackClient } from "./slack/files.js";
import { homeView } from "./slack/home.js";
import { randomTeammate, slackPerson, withPhoto } from "./slack/people.js";
import type { Sender } from "./render/model.js";

const config = loadConfig();
const jiraBase = config.JIRA_BASE_URL ?? "https://example.atlassian.net";

const app = new App({
  token: config.SLACK_BOT_TOKEN,
  appToken: config.SLACK_APP_TOKEN,
  socketMode: true,
  logLevel: config.LOG_LEVEL as LogLevel,
  // Check the tokens in app.init() below, so bad tokens get a friendly message.
  deferInitialization: true,
});

function describe(err: unknown): string {
  const slackError = (err as { data?: { error?: string } }).data?.error;
  if (slackError) return slackError;
  return err instanceof Error ? err.message : String(err);
}

// ---------- Sending a job ----------

/**
 * Who a demo job is "from". Real people where possible, so cards show real profile photos:
 * - "self": Future you, with your own photo.
 * - "crew": the whole team (illustration).
 * - anything else: a random teammate from the workspace, or Priya/Marcus if you're alone.
 */
async function demoSender(client: SlackClient, userId: string, scenario: string, fallback: Sender): Promise<Sender> {
  if (scenario === "self") return { ...fallback, slackUserId: userId };
  if (scenario === "crew") return fallback;
  const mate = await randomTeammate(client, userId);
  const person = mate ? await slackPerson(client, mate) : undefined;
  return mate && person ? { name: person.firstName, slackUserId: mate } : fallback;
}

/** Sends a demo job to the user's DM with the app and returns that DM's channel ID. */
async function sendDemoJob(client: SlackClient, userId: string, scenario: string): Promise<string | undefined> {
  const base = demoJobs[scenario] ?? demoJobs.assigned!;
  const job = { ...base, sender: await demoSender(client, userId, scenario, base.sender) };
  const key = job.meta.split(" · ")[0] ?? "DEMO-1";
  const png = await renderJobCardPng(await withPhoto(client, job));
  const cardFileId = await uploadImage(client, png, "job.png", cardAltText(job));
  const state: JobState = { job, url: `${jiraBase}/browse/${key}`, cardFileId, demo: true };
  // Posting to a user ID lands in that person's DM with the app.
  const res = await withFileRetry(() =>
    client.chat.postMessage({ channel: userId, text: fallbackText(job), blocks: jobBlocks(state) }),
  );
  return res.channel;
}

// ---------- Buttons on a job ----------

interface ButtonContext {
  state: JobState;
  channel: string;
  ts: string;
}

function buttonContext(body: unknown): ButtonContext | undefined {
  const b = body as BlockAction;
  if (b.type !== "block_actions") return undefined;
  const action = b.actions[0] as ButtonAction | undefined;
  const channel = b.channel?.id;
  const ts = b.message?.ts;
  if (!action?.value || !channel || !ts) return undefined;
  return { state: JSON.parse(action.value) as JobState, channel, ts };
}

// Ignore double-clicks while a message is being updated.
const inFlight = new Set<string>();

app.action("job_done", async ({ ack, body, client, logger }) => {
  await ack();
  const ctx = buttonContext(body);
  if (!ctx || inFlight.has(ctx.ts)) return;
  inFlight.add(ctx.ts);
  const { state, channel, ts } = ctx;
  let gifFileId: string | undefined;
  try {
    await client.chat.update({ channel, ts, text: fallbackText(state.job), blocks: workingBlocks(state) });

    const done = demoDone(state.job);
    const thanks = `${done.sender.name} ${done.thanks}`;
    const alt = `Done: ${state.job.objective}. ${thanks} +${done.rep} rep.`;
    // Slack shows attached GIFs at up to 480px wide, so 1x is plenty (and half the file size of 2x).
    const gif = await renderDoneGif(await withPhoto(client, done), { scale: 1 });
    gifFileId = await uploadImage(client, gif, "done.gif", alt, `+♥ ${state.job.objective}`);
    await waitForPreview();

    // Swap the card for the done line and attach the animation to this same message.
    // (A GIF in an image block wouldn't play; an attached one does.)
    const doneState = { ...state, gifFileId };
    await withFileRetry(() =>
      client.chat.update({
        channel,
        ts,
        text: `Job done: ${state.job.objective}`,
        blocks: doneBlocks(doneState, thanks, new Date()),
        file_ids: [doneState.gifFileId],
      }),
    );
  } catch (err) {
    if (gifFileId) {
      // Don't leave an orphaned animation in the workspace's files.
      await client.files.delete({ file: gifFileId }).catch(() => undefined);
    }
    logger.error("Couldn't complete the job", err);
    await client.chat
      .update({ channel, ts, text: fallbackText(state.job), blocks: errorBlocks(state, describe(err)) })
      .catch((e: unknown) => logger.error(e));
  } finally {
    inFlight.delete(ts);
  }
});

app.action("job_snooze", async ({ ack, body, client, logger }) => {
  await ack();
  const ctx = buttonContext(body);
  if (!ctx) return;
  const { state, channel, ts } = ctx;
  const until = new Date(Date.now() + config.SNOOZE_MINUTES * 60_000);
  try {
    await client.chat.scheduleMessage({
      channel,
      post_at: Math.floor(until.getTime() / 1000),
      text: fallbackText(state.job),
      blocks: jobBlocks(state),
    });
    await client.chat.update({ channel, ts, text: fallbackText(state.job), blocks: snoozedBlocks(state, until) });
  } catch (err) {
    logger.error("Couldn't snooze the job", err);
    await client.chat
      .update({ channel, ts, text: fallbackText(state.job), blocks: errorBlocks(state, describe(err)) })
      .catch((e: unknown) => logger.error(e));
  }
});

app.action("job_undo", async ({ ack, body, client, logger }) => {
  await ack();
  const ctx = buttonContext(body);
  if (!ctx) return;
  const { state, channel, ts } = ctx;
  const { gifFileId, ...job } = state;
  try {
    // Bring the card back and detach the animation (an empty file_ids list removes it).
    await client.chat.update({ channel, ts, text: fallbackText(job.job), blocks: jobBlocks(job), file_ids: [] });
  } catch (err) {
    logger.error("Couldn't undo", err);
    return;
  }
  if (gifFileId) {
    // Then delete it so it doesn't linger in the workspace's files. Detaching first and deleting
    // second leaves the message clean.
    await client.files.delete({ file: gifFileId }).catch((e: unknown) => logger.warn("Couldn't delete the +♥ animation", e));
  }
});

// Link buttons still send an action; acknowledge it so Slack doesn't show a warning.
app.action("job_open", async ({ ack }) => {
  await ack();
});

// ---------- App Home and /crew ----------

app.event("app_home_opened", async ({ event, client, logger }) => {
  if (event.tab !== "home") return;
  await client.views.publish({ user_id: event.user, view: homeView() }).catch((e: unknown) => logger.error(e));
});

app.action(/^home_demo_/, async ({ ack, body, client, logger }) => {
  await ack();
  const b = body as BlockAction;
  const scenario = (b.actions[0] as ButtonAction | undefined)?.value ?? "assigned";
  await sendDemoJob(client, b.user.id, scenario).catch((e: unknown) => logger.error("Couldn't send demo job", e));
});

app.command("/crew", async ({ ack, command, client, respond, logger }) => {
  const [sub = "help", arg] = command.text.trim().split(/\s+/);
  if (sub !== "demo") {
    await ack({ response_type: "ephemeral", text: "Try `/crew demo`, or `/crew demo self | crew | overdue | long`." });
    return;
  }
  await ack();
  try {
    const dm = await sendDemoJob(client, command.user_id, arg ?? "assigned");
    // Only point the way when the command was typed somewhere other than the Crew DM.
    if (dm && dm !== command.channel_id) {
      await respond({ response_type: "ephemeral", text: "Sent you a demo job. It's in your DM with Crew." });
    }
  } catch (err) {
    logger.error("Couldn't send demo job", err);
    await respond({ response_type: "ephemeral", text: `Couldn't send the demo job: ${describe(err)}` });
  }
});

app.error(async (err) => {
  app.logger.error(err);
});

// ---------- Start ----------

await renderJobCardPng(demoJobs.assigned!); // Warm up fonts and the renderer before the first click.
try {
  await app.init();
  const auth = await app.client.auth.test();
  await app.start();
  app.logger.info(`Crew is running in ${auth.team} as @${auth.user}. Open the Crew app in Slack, or type /crew demo.`);
} catch (err) {
  console.error(
    `Crew couldn't connect to Slack: ${describe(err)}\n` +
      "Check SLACK_BOT_TOKEN and SLACK_APP_TOKEN in .env, and that the app is installed to your workspace.",
  );
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.stop().finally(() => process.exit(0));
  });
}
