// The buttons on a job card: Done, Snooze, Undo.

import type { App, BlockAction, ButtonAction } from "@slack/bolt";
import type { Delivery, Engine } from "../core/engine.js";
import type { SentCard } from "../core/store.js";
import { demoDone } from "../demo.js";
import { errorBlocks, esc, fallbackText, jobBlocks, type JobState } from "./blocks.js";

export function describe(err: unknown): string {
  const slackError = (err as { data?: { error?: string } }).data?.error;
  if (slackError) return slackError;
  return err instanceof Error ? err.message : String(err);
}

interface Click {
  state: JobState;
  card: SentCard;
  userId: string;
}

function click(body: unknown): Click | undefined {
  const b = body as BlockAction;
  if (b.type !== "block_actions") return undefined;
  const action = b.actions[0] as ButtonAction | undefined;
  const channel = b.channel?.id;
  const ts = b.message?.ts;
  if (!action?.value || !channel || !ts) return undefined;
  const state = JSON.parse(action.value) as JobState;
  return { state, card: { channel, ts, cardFileId: state.cardFileId }, userId: b.user.id };
}

export function registerButtons(app: App, deps: { engine: Engine; delivery: Delivery; snoozeMinutes: number }): void {
  const { engine, delivery } = deps;
  // Ignore double-clicks while a message is being updated.
  const inFlight = new Set<string>();

  app.action("job_done", async ({ ack, body, client, logger }) => {
    await ack();
    const c = click(body);
    if (!c || inFlight.has(c.card.ts)) return;
    inFlight.add(c.card.ts);
    try {
      if (c.state.task) {
        // A real ticket: mark it done in the tool first, then celebrate.
        await engine.finishFromSlack(c.state, c.card, c.userId);
      } else {
        await delivery.showWorking(c.card, c.state);
        await delivery.celebrate(c.card, c.state, demoDone(c.state.job), { canUndo: true });
      }
    } catch (err) {
      logger.error("Couldn't complete the job", err);
      await client.chat
        .update({ channel: c.card.channel, ts: c.card.ts, text: fallbackText(c.state.job), blocks: errorBlocks(c.state, describe(err)) })
        .catch((e: unknown) => logger.error(e));
    } finally {
      inFlight.delete(c.card.ts);
    }
  });

  app.action("job_undo", async ({ ack, body, client, logger }) => {
    await ack();
    const c = click(body);
    if (!c || inFlight.has(c.card.ts)) return;
    inFlight.add(c.card.ts);
    try {
      if (c.state.task) await engine.undoFromSlack(c.state, c.card, c.userId);
      else await delivery.restore(c.card, c.state);
    } catch (err) {
      logger.error("Couldn't undo", err);
      await client.chat
        .postEphemeral({ channel: c.card.channel, user: c.userId, text: `Couldn't undo: ${esc(describe(err))}` })
        .catch((e: unknown) => logger.error(e));
    } finally {
      inFlight.delete(c.card.ts);
    }
  });

  app.action("job_snooze", async ({ ack, body, client, logger }) => {
    await ack();
    const c = click(body);
    if (!c || inFlight.has(c.card.ts)) return;
    inFlight.add(c.card.ts);
    const { state, card } = c;
    const until = new Date(Date.now() + deps.snoozeMinutes * 60_000);
    try {
      if (state.task) {
        await engine.snoozeFromSlack(state, card, until);
      } else {
        // Crew doesn't keep track of demo jobs, so Slack brings those back.
        await client.chat.scheduleMessage({
          channel: card.channel,
          post_at: Math.floor(until.getTime() / 1000),
          text: fallbackText(state.job),
          blocks: jobBlocks(state),
        });
        await delivery.snooze(card, state, until);
      }
    } catch (err) {
      logger.error("Couldn't snooze the job", err);
      await client.chat
        .update({ channel: card.channel, ts: card.ts, text: fallbackText(state.job), blocks: errorBlocks(state, describe(err)) })
        .catch((e: unknown) => logger.error(e));
    } finally {
      inFlight.delete(card.ts);
    }
  });

  // Link buttons still send an action; acknowledge it so Slack doesn't show a warning.
  app.action("job_open", async ({ ack }) => {
    await ack();
  });
}
