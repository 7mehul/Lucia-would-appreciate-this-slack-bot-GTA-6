import type { types } from "@slack/bolt";
import { titleOf, type JobCard } from "../render/model.js";

type KnownBlock = types.KnownBlock;

/** Which ticket a card is about. */
export interface TaskRef {
  connector: string;
  id: string;
  /** "Jira", "Linear": for messages like "Open in Jira". */
  tool: string;
}

/**
 * Everything a button needs to redraw the message. Stored in the button's `value`, which
 * Slack caps at 2,000 characters, so it holds short text and IDs only (photos are fetched
 * when drawing).
 */
export interface JobState {
  job: JobCard;
  /** Link to the ticket. */
  url: string;
  /** Slack file ID of the rendered job card. */
  cardFileId: string;
  /** A demo job: nothing in any ticket tool changes. */
  demo: boolean;
  /** The real ticket behind the card (not set for demos). */
  task?: TaskRef;
  /** Slack file ID of the +♥ animation, once the job is done (so Undo can remove it). */
  gifFileId?: string;
  /** What the connector needs to undo "done" (for example the previous status). */
  undo?: string;
  /** Rep given for finishing it, so Undo can take it back. */
  rep?: number;
}

/** The state as a button value. Photos are fetched at render time, never stored here. */
function stateValue(state: JobState): string {
  const { avatar: _photo, ...sender } = state.job.sender;
  return JSON.stringify({ ...state, job: { ...state.job, sender } });
}

let counter = 0;
/** Slack wants a new block_id on image blocks each time a message is updated. */
function freshId(prefix: string): string {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

const plain = (text: string) => ({ type: "plain_text" as const, text });

export function fallbackText(job: JobCard): string {
  return `${job.sender.name} ${job.line}: ${job.objective}`;
}

export function cardAltText(job: JobCard): string {
  return `${job.objective.toUpperCase()}. ${job.sender.name} ${job.line}. ${job.detail} ${job.meta}`;
}

function cardImage(state: JobState): KnownBlock {
  return {
    type: "image",
    block_id: freshId("card"),
    // Without a title Slack labels the image with just its file size.
    title: plain(`New job · ${state.job.meta.split(" · ")[0] ?? "Crew"}`),
    slack_file: { id: state.cardFileId },
    alt_text: cardAltText(state.job),
  };
}

function note(text: string): KnownBlock {
  return { type: "context", block_id: freshId("note"), elements: [{ type: "mrkdwn", text }] };
}

/** Slack's date formatting, shown in each reader's own time zone. */
export function slackTime(date: Date): string {
  const unix = Math.floor(date.getTime() / 1000);
  return `<!date^${unix}^{time}|${date.toISOString()}>`;
}

export function jobBlocks(state: JobState): KnownBlock[] {
  const value = stateValue(state);
  return [
    cardImage(state),
    {
      type: "actions",
      block_id: freshId("actions"),
      elements: [
        { type: "button", action_id: "job_done", style: "primary", text: plain("Done"), value },
        { type: "button", action_id: "job_snooze", text: plain("Snooze"), value },
        { type: "button", action_id: "job_open", text: plain(state.task ? `Open in ${state.task.tool}` : "Open ticket"), url: state.url },
      ],
    },
    note(state.demo ? "Demo job. Nothing in any ticket tool changes." : `Done marks it done in ${state.task?.tool ?? "the tracker"} too.`),
  ];
}

/** Shown while the +♥ animation renders, so the click feels instant. */
export function workingBlocks(state: JobState): KnownBlock[] {
  return [cardImage(state), note("Marking it done…")];
}

/**
 * The job card collapses to one line once it's done, and the +♥ animation is attached to the
 * same message (Slack shows attached files below the blocks). It's attached rather than put in
 * an image block because Slack shows uploaded GIFs in image blocks as a still first frame.
 */
export function doneBlocks(state: JobState, thanks: string, at: Date, opts: { canUndo?: boolean; where?: string } = {}): KnownBlock[] {
  const sentence = /[.!?]$/.test(thanks) ? thanks : `${thanks}.`;
  const canUndo = opts.canUndo ?? true;
  const section: KnownBlock = {
    type: "section",
    block_id: freshId("done"),
    text: { type: "mrkdwn", text: `:white_check_mark: *${titleOf(state.job)}* is done. ${sentence}` },
    ...(canUndo ? { accessory: { type: "button", action_id: "job_undo", text: plain("Undo"), value: stateValue(state) } } : {}),
  };
  const where = opts.where ? ` ${opts.where}` : "";
  return [section, note(`Marked done${where} at ${slackTime(at)}${state.demo ? " (demo)" : ""}`)];
}

/** The job went away without being done (won't do, reassigned…): no +♥, just a quiet note. */
export function closedBlocks(state: JobState, why: string): KnownBlock[] {
  return [
    { type: "section", block_id: freshId("closed"), text: { type: "mrkdwn", text: `~${titleOf(state.job)}~` } },
    note(why),
  ];
}

export function snoozedBlocks(state: JobState, until: Date): KnownBlock[] {
  return [cardImage(state), note(`Snoozed. It'll come back at ${slackTime(until)}.`)];
}

export function errorBlocks(state: JobState, message: string): KnownBlock[] {
  return [...jobBlocks(state).slice(0, 2), note(`Something went wrong: ${message}`)];
}
