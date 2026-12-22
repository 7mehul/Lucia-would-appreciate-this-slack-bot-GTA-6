// Crew's memory: one small JSON file. A team has hundreds of open tickets, not millions,
// so a file is plenty, and self-hosters get nothing extra to install or back up.

import { closeSync, copyFileSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Person, Task } from "../connectors/kit.js";
import type { JobCard } from "../render/model.js";
import type { TaskEvent } from "./diff.js";

/** Something Crew tells Slack about a ticket. */
export type PendingEvent = TaskEvent | "overdue" | "snoozed";

export interface SentCard {
  channel: string;
  ts: string;
  /** The uploaded card image, so Undo can bring the card back. */
  cardFileId: string;
}

export interface StoredTask {
  connector: string;
  task: Task;
  /** Who assigned it (looked up once, when the card goes out). */
  assignedBy?: Person;
  /** The latest card we sent for it, so finishing it in the tool can update that card. */
  card?: SentCard;
  /** What that card said (without photos), to draw the +♥ version later. */
  job?: JobCard;
  /** Rep given when it was finished. */
  rep?: number;
  /** Who got that rep (a Slack user ID), so it can be taken back if the ticket leaves Done. */
  repTo?: string;
  /** Notifications already sent, so nothing is sent twice. */
  notified: { assigned?: boolean; overdue?: boolean };
  /** Set while (or once) the +♥ has been given, so it's never given twice. */
  celebrated?: boolean;
  /** News that hasn't reached Slack yet. Crew keeps trying (see Engine.deliver). */
  pending?: { event: PendingEvent; since: string; tries: number; retryAt: string };
  /** When Done or Undo was last clicked in Slack, to tell old news from the tool apart. */
  changedAt?: string;
  /** Snoozed: when the card comes back. */
  snoozedUntil?: string;
  /** Deleted in the tool (or moved out of Crew's sight), rather than closed. */
  gone?: boolean;
}

export interface Player {
  rep: number;
  jobsDone: number;
  streakDays: number;
  /** Last day (YYYY-MM-DD, where they are) a job was done. */
  lastDoneDay?: string;
}

interface State {
  version: 1;
  connectors: Record<string, { lastPollAt?: string; synced?: boolean }>;
  tasks: Record<string, StoredTask>;
  /** "<connector>:<person id>" → Slack user ID, from /crew link. */
  links: Record<string, string>;
  players: Record<string, Player>;
}

const empty = (): State => ({ version: 1, connectors: {}, tasks: {}, links: {}, players: {} });

const DAY = 86_400_000;

/** Reads a state file: undefined if there isn't one, an error if it's damaged or unreadable. */
function read(file: string): State | undefined {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
  const isRecord = (v: unknown) => typeof v === "object" && v !== null && !Array.isArray(v);
  let state: State | undefined;
  try {
    state = JSON.parse(text) as State;
  } catch {
    state = undefined;
  }
  if (!isRecord(state)) throw new DamagedFile();
  const full = { ...empty(), ...state };
  if (![full.connectors, full.tasks, full.links, full.players].every(isRecord)) throw new DamagedFile();
  return full;
}

class DamagedFile extends Error {}

export class Store {
  private state: State;
  private readonly file: string;
  private timer: NodeJS.Timeout | undefined;

  private readonly backup: string;
  private backedUpAt = 0;

  constructor(
    dir: string,
    private readonly warn: (message: string) => void = () => undefined,
  ) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "crew-state.json");
    this.backup = join(dir, "crew-state.backup.json");
    this.state = this.load();
  }

  /**
   * A damaged file is never overwritten: it's set aside, and Crew carries on from the daily
   * backup. A file Crew isn't allowed to read stops it, since starting empty would wipe it.
   */
  private load(): State {
    try {
      return read(this.file) ?? empty();
    } catch (err) {
      if (!(err instanceof DamagedFile)) throw err;
    }
    const aside = this.file.replace(/\.json$/, `.damaged-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    renameSync(this.file, aside);
    let saved: State | undefined;
    try {
      saved = read(this.backup);
    } catch {
      saved = undefined;
    }
    this.warn(
      `crew-state.json was damaged, so Crew kept it as ${aside} and ` +
        (saved ? "went back to its last daily backup. Rep earned since then may be missing." : "started fresh, because there was no backup. Rep and links start from zero."),
    );
    return saved ?? empty();
  }

  static taskKey(connector: string, taskId: string): string {
    return `${connector}:${taskId}`;
  }

  connector(id: string) {
    return (this.state.connectors[id] ??= {});
  }

  task(connector: string, taskId: string): StoredTask | undefined {
    return this.state.tasks[Store.taskKey(connector, taskId)];
  }

  putTask(entry: StoredTask): StoredTask {
    this.state.tasks[Store.taskKey(entry.connector, entry.task.id)] = entry;
    this.save();
    return entry;
  }

  tasksOf(connector: string): StoredTask[] {
    return Object.values(this.state.tasks).filter((t) => t.connector === connector);
  }

  openTasks(): StoredTask[] {
    return Object.values(this.state.tasks).filter((t) => t.task.status === "open");
  }

  link(connector: string, personId: string): string | undefined {
    return this.state.links[`${connector}:${personId}`];
  }

  setLink(connector: string, personId: string, slackUserId: string): void {
    // One account per person per tool: drop any older link for this Slack user.
    for (const [key, slack] of Object.entries(this.state.links)) {
      if (slack === slackUserId && key.startsWith(`${connector}:`)) delete this.state.links[key];
    }
    this.state.links[`${connector}:${personId}`] = slackUserId;
    this.save();
  }

  unlink(connector: string, slackUserId: string): boolean {
    let removed = false;
    for (const [key, slack] of Object.entries(this.state.links)) {
      if (slack === slackUserId && key.startsWith(`${connector}:`)) {
        delete this.state.links[key];
        removed = true;
      }
    }
    this.save();
    return removed;
  }

  linksFor(slackUserId: string): string[] {
    return Object.entries(this.state.links)
      .filter(([, slack]) => slack === slackUserId)
      .map(([key]) => key);
  }

  player(slackUserId: string): Player {
    return (this.state.players[slackUserId] ??= { rep: 0, jobsDone: 0, streakDays: 0 });
  }

  /** Forgets finished tasks after 30 days so the file doesn't grow forever. */
  prune(now = Date.now()): void {
    const cutoff = now - 30 * DAY;
    for (const [key, t] of Object.entries(this.state.tasks)) {
      if (t.task.status !== "open" && Date.parse(t.task.updatedAt) < cutoff) delete this.state.tasks[key];
    }
  }

  /** Saves soon (batched), so a burst of changes is one write. */
  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      try {
        this.flush();
      } catch (err) {
        // A full disk, say. Everything is still in memory, and the next change tries again.
        this.warn(`Couldn't save crew-state.json. ${err instanceof Error ? err.message : String(err)}`);
      }
    }, 200);
    this.timer.unref?.();
  }

  /** Writes now. Writes to a temp file first, so a crash or power cut never leaves a half-written file. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const tmp = `${this.file}.tmp`;
    const fd = openSync(tmp, "w");
    try {
      writeFileSync(fd, JSON.stringify(this.state, null, 1));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmp, this.file);
    if (Date.now() - this.backedUpAt > DAY) {
      copyFileSync(this.file, this.backup);
      this.backedUpAt = Date.now();
    }
  }
}
