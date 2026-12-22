// Sends, celebrates, restores and closes job cards in Slack. Used for demo jobs and real
// tickets alike.

import type { Delivery } from "../core/engine.js";
import type { SentCard } from "../core/store.js";
import { titleOf, type DoneCard, type JobCard } from "../render/model.js";
import { renderDoneGif, renderJobCardPng } from "../render/render.js";
import {
  cardAltText,
  closedBlocks,
  doneBlocks,
  esc,
  fallbackText,
  jobBlocks,
  snoozedBlocks,
  workingBlocks,
  type JobState,
  type TaskRef,
} from "./blocks.js";
import { uploadImage, waitForPreview, withFileRetry, type SlackClient } from "./files.js";
import { withPhoto } from "./people.js";

export class SlackDelivery implements Delivery {
  constructor(private readonly client: SlackClient) {}

  /** DMs a job card. Posting to a user ID lands in that person's DM with the app. */
  async sendJob(to: string, job: JobCard, info: { url: string; task?: TaskRef; demo?: boolean }): Promise<SentCard> {
    const png = await renderJobCardPng(await withPhoto(this.client, job));
    const cardFileId = await uploadImage(this.client, png, "job.png", cardAltText(job));
    const state: JobState = { job, url: info.url, cardFileId, demo: info.demo ?? false, task: info.task };
    // Posting right away always fails once or twice while Slack processes the image, and Slack's
    // library logs each of those as an ERROR. Waiting first keeps the log clean; the retry stays.
    await waitForPreview();
    try {
      return await this.post(to, state);
    } catch (err) {
      // Crew will try again with a new upload, so don't leave this one behind.
      await this.client.files.delete({ file: cardFileId }).catch(() => undefined);
      throw err;
    }
  }

  private async post(channel: string, state: JobState): Promise<SentCard> {
    const res = await withFileRetry(() =>
      this.client.chat.postMessage({ channel, text: fallbackText(state.job), blocks: jobBlocks(state) }),
    );
    if (!res.channel || !res.ts) throw new Error("Slack didn't say where the message went");
    return { channel: res.channel, ts: res.ts, cardFileId: state.cardFileId };
  }

  async snooze(card: SentCard, state: JobState, until: Date): Promise<void> {
    await this.client.chat.update({ channel: card.channel, ts: card.ts, text: fallbackText(state.job), blocks: snoozedBlocks(state, until) });
  }

  /** The same card again, as a new message so it gets noticed. */
  resend(card: SentCard, state: JobState): Promise<SentCard> {
    return this.post(card.channel, state);
  }

  /** "Marking it done…", so the click feels instant. */
  async showWorking(card: SentCard, state: JobState): Promise<void> {
    await this.client.chat.update({ channel: card.channel, ts: card.ts, text: fallbackText(state.job), blocks: workingBlocks(state) });
  }

  /** Swaps the card for the done line and attaches the +♥ animation to the same message. */
  async celebrate(card: SentCard, state: JobState, done: DoneCard, opts: { canUndo: boolean; where?: string }): Promise<void> {
    const thanks = `${done.sender.name} ${done.thanks}`;
    const title = titleOf(state.job);
    const alt = `Done: ${title}. ${thanks} +${done.rep} rep.`;
    // Slack shows attached GIFs at up to 480px wide, so 1x is plenty.
    const gif = await renderDoneGif(await withPhoto(this.client, done), { scale: 1 });
    const gifFileId = await uploadImage(this.client, gif, "done.gif", alt, `+♥ ${title}`);
    try {
      await waitForPreview();
      const doneState: JobState = { ...state, gifFileId };
      // A GIF in an image block wouldn't play; an attached one does.
      await withFileRetry(() =>
        this.client.chat.update({
          channel: card.channel,
          ts: card.ts,
          text: esc(`Job done: ${title}`),
          blocks: doneBlocks(doneState, thanks, new Date(), opts),
          file_ids: [gifFileId],
        }),
      );
    } catch (err) {
      // Don't leave an orphaned animation in the workspace's files.
      await this.client.files.delete({ file: gifFileId }).catch(() => undefined);
      throw err;
    }
  }

  /** Undo: brings the card back and removes the animation. */
  async restore(card: SentCard, state: JobState): Promise<void> {
    const { gifFileId, undo: _undo, rep: _rep, ...job } = state;
    // An empty file_ids list detaches the animation; then delete it so it doesn't linger.
    // (Detach first, delete second, and the message stays clean.)
    await this.client.chat.update({ channel: card.channel, ts: card.ts, text: fallbackText(job.job), blocks: jobBlocks(job), file_ids: [] });
    if (gifFileId) await this.client.files.delete({ file: gifFileId }).catch(() => undefined);
  }

  /** The job went away without being done. */
  async close(card: SentCard, state: JobState, note: string): Promise<void> {
    const message = { channel: card.channel, ts: card.ts, text: esc(`${note} ${titleOf(state.job)}`), blocks: closedBlocks(state, note) };
    if (!state.gifFileId) return void (await this.client.chat.update(message));
    // It was celebrated before, so take the +♥ off again.
    await this.client.chat.update({ ...message, file_ids: [] });
    await this.client.files.delete({ file: state.gifFileId }).catch(() => undefined);
  }
}
