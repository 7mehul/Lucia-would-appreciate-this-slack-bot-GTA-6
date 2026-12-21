// Crew's memory: one small JSON file. A team has hundreds of open tickets, not millions,
// so a file is plenty, and self-hosters get nothing extra to install or back up.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Person, Task } from "../connectors/kit.js";
import type { JobCard } from "../render/model.js";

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
}

export interface Player {
  rep: number;
  jobsDone: number;
  streakDays: number;
  /** Last day (YYYY-MM-DD, server time) a job was done. */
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

export class Store {
  private state: State;
  private readonly file: string;
  private timer: NodeJS.Timeout | undefined;

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "crew-state.json");
    try {
      this.state = { ...empty(), ...(JSON.parse(readFileSync(this.file, "utf8")) as State) };
    } catch {
      this.state = empty();
    }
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
    const cutoff = now - 30 * 86_400_000;
    for (const [key, t] of Object.entries(this.state.tasks)) {
      if (t.task.status !== "open" && Date.parse(t.task.updatedAt) < cutoff) delete this.state.tasks[key];
    }
  }

  /** Saves soon (batched), so a burst of changes is one write. */
  save(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 200);
    this.timer.unref?.();
  }

  /** Writes now. Writes to a temp file first, so a crash never leaves a half-written file. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 1));
    renameSync(tmp, this.file);
  }
}
