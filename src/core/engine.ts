// The engine: polls every connector, works out what changed, and sends, celebrates or
// closes cards. It's the same for every ticket tool.

import { taskProblem, type Connector, type Task } from "../connectors/kit.js";
import type { DoneCard, JobCard } from "../render/model.js";
import type { JobState, TaskRef } from "../slack/blocks.js";
import { diffTask, isOverdue } from "./diff.js";
import { doneCardFor } from "./done.js";
import type { Identity } from "./identity.js";
import { jobFor, type CardKind } from "./jobs.js";
import { awardRep, levelFor, revokeRep } from "./players.js";
import { senderFor } from "./sender.js";
import type { SentCard, Store, StoredTask } from "./store.js";

/** How cards reach people. Slack in production, a fake in tests. */
export interface Delivery {
  sendJob(to: string, job: JobCard, info: { url: string; task?: TaskRef; demo?: boolean }): Promise<SentCard>;
  showWorking(card: SentCard, state: JobState): Promise<void>;
  celebrate(card: SentCard, state: JobState, done: DoneCard, opts: { canUndo: boolean; where?: string }): Promise<void>;
  restore(card: SentCard, state: JobState): Promise<void>;
  /** Strikes the card through with a short note ("Closed in Jira without being done."). */
  close(card: SentCard, state: JobState, note: string): Promise<void>;
}

export interface Logger {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export interface ConnectorStatus {
  id: string;
  name: string;
  connectedAs?: string;
  lastPollAt?: string;
  error?: string;
}

export interface EngineDeps {
  connectors: Connector[];
  store: Store;
  identity: Identity;
  delivery: Delivery;
  log: Logger;
  pollMs: number;
  now?: () => Date;
}

const describe = (err: unknown) => (err instanceof Error ? err.message : String(err));

export class Engine {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly status = new Map<string, ConnectorStatus>();
  private readonly failures = new Map<string, number>();
  private readonly running = new Map<string, Promise<void>>();
  private stopped = false;

  constructor(private readonly deps: EngineDeps) {
    for (const c of deps.connectors) this.status.set(c.id, { id: c.id, name: c.name });
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  connector(id: string): Connector | undefined {
    return this.deps.connectors.find((c) => c.id === id);
  }

  statuses(): ConnectorStatus[] {
    return [...this.status.values()];
  }

  /** Checks each connection, then polls each connector on its own timer. */
  async start(): Promise<void> {
    for (const c of this.deps.connectors) {
      const st = this.status.get(c.id)!;
      try {
        st.connectedAs = await c.check();
        this.deps.log.info(`${c.name}: connected as ${st.connectedAs}.`);
      } catch (err) {
        st.error = describe(err);
        this.deps.log.error(`${c.name}: couldn't connect. ${st.error}`);
      }
      this.schedule(c, 0);
    }
  }

  stop(): void {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.deps.store.flush();
  }

  private schedule(c: Connector, delay: number): void {
    const timer = setTimeout(async () => {
      let next = this.deps.pollMs;
      const st = this.status.get(c.id)!;
      try {
        await this.sync(c);
        st.error = undefined;
        this.failures.set(c.id, 0);
      } catch (err) {
        // Back off on repeated failures (up to 10 minutes) instead of hammering the API.
        const n = (this.failures.get(c.id) ?? 0) + 1;
        this.failures.set(c.id, n);
        next = Math.min(this.deps.pollMs * 2 ** n, 10 * 60_000);
        st.error = describe(err);
        this.deps.log.warn(`${c.name}: sync failed (trying again in ${Math.round(next / 1000)}s). ${st.error}`);
      }
      if (!this.stopped) this.schedule(c, next);
    }, delay);
    timer.unref?.();
    this.timers.set(c.id, timer);
  }

  /** Syncs now (from `/crew sync`, or right after a sandbox change). Waits for a sync in progress. */
  async syncNow(id: string): Promise<void> {
    const c = this.connector(id);
    if (c) await this.sync(c);
  }

  /** One sync at a time per connector: a second caller waits for the one running. */
  private sync(c: Connector): Promise<void> {
    const running = this.running.get(c.id);
    if (running) return running;
    const p = this.poll(c).finally(() => this.running.delete(c.id));
    this.running.set(c.id, p);
    return p;
  }

  /**
   * One sync. The first one only learns what's already there (no cards, so nobody gets
   * flooded on day one); after that, only changes since the last sync are fetched.
   */
  async poll(c: Connector): Promise<void> {
    const { store } = this.deps;
    const meta = store.connector(c.id);
    const startedAt = this.now();
    const firstSync = !meta.synced || !meta.lastPollAt;
    // Overlap a little, in case the tool's clock or indexing lags.
    const since = firstSync ? undefined : new Date(Date.parse(meta.lastPollAt!) - 2 * 60_000);

    const tasks = await c.fetchAssigned({ since });
    for (const task of tasks) {
      const problem = taskProblem(task);
      if (problem) {
        this.deps.log.warn(`${c.name}: skipped a task Crew can't read (${problem}).`);
        continue;
      }
      try {
        await this.handle(c, task, firstSync);
      } catch (err) {
        this.deps.log.error(`${c.name} ${task.key}: ${describe(err)}`);
      }
    }
    if (!firstSync) await this.checkOverdue(c);

    meta.synced = true;
    meta.lastPollAt = startedAt.toISOString();
    store.prune(startedAt.getTime());
    store.save();
    this.status.get(c.id)!.lastPollAt = meta.lastPollAt;
    if (firstSync) this.deps.log.info(`${c.name}: first sync done. ${tasks.length} open assigned tasks; new ones will get cards.`);
  }

  private async handle(c: Connector, task: Task, firstSync: boolean): Promise<void> {
    const { store } = this.deps;
    // Update the stored entry in place, so a Done click being handled at the same time sees
    // the same object.
    const existing = store.task(c.id, task.id);
    // Unassigned tasks only matter if Crew already knew them (they were just unassigned).
    if (!existing && !task.assignee) return;
    const prev = existing?.task;
    const entry = existing ?? store.putTask({ connector: c.id, task, notified: {} });
    const oldCard = entry.card && entry.job ? { card: entry.card, job: entry.job } : undefined;
    const reassigned = !!prev && prev.assignee?.id !== task.assignee?.id;
    // Reopened, cancelled or handed on after being finished: the rep goes back, so moving a
    // ticket Done → In Progress → Done can't earn it twice.
    if (prev?.status === "done" && task.status !== "done") await this.takeBackRep(c, entry, prev, task);
    entry.task = task;
    if (reassigned) {
      Object.assign(entry, { notified: {}, assignedBy: undefined, card: undefined, job: undefined, celebrated: false, rep: undefined, repTo: undefined });
    }
    store.save();

    if (firstSync) {
      entry.notified = { assigned: true, overdue: isOverdue(task, this.now().getTime()) };
      return;
    }
    if (reassigned && oldCard && prev?.status === "open") {
      const who = task.assignee ? `Reassigned to ${task.assignee.name}` : "Unassigned";
      await this.deps.delivery
        .close(oldCard.card, this.stateFor(c, entry, oldCard.card, oldCard.job), `${who} in ${c.name}.`)
        .catch((err: unknown) => this.deps.log.warn(`${c.name} ${task.key}: couldn't update the old card. ${describe(err)}`));
    }
    for (const event of diffTask(prev, task)) {
      if (event === "assigned") await this.sendCard(c, entry, "assigned");
      else if (event === "reopened") await this.sendCard(c, entry, "reopened");
      else if (event === "completed") await this.completedInTool(c, entry);
      else if (event === "canceled") await this.canceledInTool(c, entry);
    }
  }

  private async checkOverdue(c: Connector): Promise<void> {
    const now = this.now().getTime();
    for (const entry of this.deps.store.openTasks()) {
      if (entry.connector !== c.id || entry.notified.overdue || !isOverdue(entry.task, now)) continue;
      try {
        await this.sendCard(c, entry, "overdue");
      } catch (err) {
        this.deps.log.error(`${c.name} ${entry.task.key}: ${describe(err)}`);
      }
    }
  }

  private ref(c: Connector, task: Task): TaskRef {
    return { connector: c.id, id: task.id, tool: c.name };
  }

  private async sendCard(c: Connector, entry: StoredTask, kind: CardKind): Promise<void> {
    const { identity, delivery, store, log } = this.deps;
    const { task } = entry;
    const to = await identity.slackUserFor(c.id, task.assignee);
    if (!to || !task.assignee) {
      log.info(`${c.name} ${task.key}: ${task.assignee?.name ?? "nobody"} isn't matched to anyone in Slack yet (they can run /crew link).`);
      if (kind === "overdue") entry.notified.overdue = true;
      return;
    }
    if (!entry.assignedBy && c.whoAssigned) {
      entry.assignedBy = await c.whoAssigned(task).catch((err: unknown) => {
        log.warn(`${c.name} ${task.key}: couldn't tell who assigned it. ${describe(err)}`);
        return undefined;
      });
    }
    const assignedBySlack = await identity.slackUserFor(c.id, entry.assignedBy);
    const sender = senderFor({ assignee: task.assignee, assigneeSlack: to, assignedBy: entry.assignedBy, assignedBySlack });
    const now = this.now();
    const job = jobFor(task, sender, kind, now);

    entry.card = await delivery.sendJob(to, job, { url: task.url, task: this.ref(c, task) });
    entry.job = job;
    entry.notified.assigned = true;
    // A card for a task that's already late counts as the overdue nudge too.
    if (isOverdue(task, now.getTime())) entry.notified.overdue = true;
    if (kind === "reopened") Object.assign(entry, { celebrated: false, rep: undefined, repTo: undefined });
    store.save();
    log.info(`${c.name} ${task.key}: sent a card to ${to} (${kind}, from ${sender.name}).`);
  }

  private stateFor(c: Connector, entry: StoredTask, card: SentCard, job: JobCard): JobState {
    return { job, url: entry.task.url, cardFileId: card.cardFileId, demo: false, task: this.ref(c, entry.task) };
  }

  /** Finished in the tool itself: celebrate on the card we sent. */
  private async completedInTool(c: Connector, entry: StoredTask): Promise<void> {
    if (entry.celebrated || !entry.card || !entry.job) return;
    const to = await this.deps.identity.slackUserFor(c.id, entry.task.assignee);
    if (!to) return;
    entry.celebrated = true;
    const award = awardRep(this.deps.store, to, entry.task.priority, this.now());
    Object.assign(entry, { rep: award.rep, repTo: to });
    this.deps.store.save();
    const state = { ...this.stateFor(c, entry, entry.card, entry.job), rep: award.rep };
    await this.deps.delivery.celebrate(entry.card, state, doneCardFor(entry.job, award), { canUndo: false, where: `in ${c.name}` });
  }

  /** Takes back the rep a ticket earned, from whoever earned it. */
  private async takeBackRep(c: Connector, entry: StoredTask, prev: Task, task: Task): Promise<void> {
    // Tickets finished before Crew recorded who earned the rep: that was their assignee.
    const from = entry.repTo ?? (entry.rep ? await this.deps.identity.slackUserFor(c.id, prev.assignee) : undefined);
    if (entry.rep && from) {
      revokeRep(this.deps.store, from, entry.rep);
      this.deps.log.info(`${c.name} ${task.key}: no longer done, so the ${entry.rep} rep for it was taken back.`);
    }
    Object.assign(entry, { celebrated: false, rep: undefined, repTo: undefined });
  }

  private async canceledInTool(c: Connector, entry: StoredTask): Promise<void> {
    if (entry.celebrated || !entry.card || !entry.job) return;
    await this.deps.delivery.close(entry.card, this.stateFor(c, entry, entry.card, entry.job), `Closed in ${c.name} without being done. No +♥ this time.`);
  }

  // ---------- From the buttons in Slack ----------

  /** Done on a real ticket: mark it done in the tool, then celebrate. */
  async finishFromSlack(state: JobState, card: SentCard, userId: string): Promise<void> {
    const { store, delivery } = this.deps;
    const { c, entry } = this.lookup(state);
    await delivery.showWorking(card, state);

    if (entry.celebrated && entry.task.status === "done") {
      // Already finished (in the tool, or a retry after a hiccup): just show the +♥ again.
      const p = store.player(userId);
      const award = { rep: entry.rep ?? 0, level: levelFor(p.rep), streakDays: p.streakDays };
      await delivery.celebrate(card, { ...state, rep: entry.rep }, doneCardFor(state.job, award), { canUndo: false, where: `in ${c.name}` });
      return;
    }

    entry.celebrated = true; // claim it first, so a sync running at the same time doesn't celebrate too
    store.save();
    let undo: string | undefined;
    try {
      undo = await c.markDone(entry.task);
    } catch (err) {
      entry.celebrated = false;
      store.save();
      throw err;
    }
    entry.task = { ...entry.task, status: "done", updatedAt: this.now().toISOString() };
    const award = awardRep(store, userId, entry.task.priority, this.now());
    Object.assign(entry, { rep: award.rep, repTo: userId, card, job: state.job });
    store.save();
    const done = doneCardFor(state.job, award);
    await delivery.celebrate(card, { ...state, undo, rep: award.rep }, done, { canUndo: !!c.undoDone, where: `in ${c.name}` });
  }

  /** Undo on a real ticket: reopen it in the tool, take the rep back, restore the card. */
  async undoFromSlack(state: JobState, card: SentCard, userId: string): Promise<void> {
    const { store, delivery } = this.deps;
    const { c, entry } = this.lookup(state);
    if (!c.undoDone) throw new Error(`Undo isn't supported for ${c.name}. Reopen it there.`);
    await c.undoDone(entry.task, state.undo);
    if (state.rep) revokeRep(store, userId, state.rep);
    entry.task = { ...entry.task, status: "open", updatedAt: this.now().toISOString() };
    Object.assign(entry, { celebrated: false, rep: undefined, repTo: undefined });
    store.save();
    await delivery.restore(card, state);
  }

  private lookup(state: JobState): { c: Connector; entry: StoredTask } {
    const ref = state.task;
    if (!ref) throw new Error("This card isn't linked to a ticket.");
    const c = this.connector(ref.connector);
    if (!c) throw new Error(`${ref.tool} isn't connected any more.`);
    const entry = this.deps.store.task(ref.connector, ref.id);
    if (!entry) throw new Error(`Crew doesn't remember this ticket any more. Open it in ${ref.tool}.`);
    return { c, entry };
  }
}
