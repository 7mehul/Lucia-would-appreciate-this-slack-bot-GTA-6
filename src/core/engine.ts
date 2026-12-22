// The engine: polls every connector, works out what changed, and sends, celebrates or
// closes cards. It's the same for every ticket tool.

import { reasonFrom, taskProblem, type Connector, type Task } from "../connectors/kit.js";
import type { DoneCard, JobCard } from "../render/model.js";
import type { JobState, TaskRef } from "../slack/blocks.js";
import { diffTask, isOverdue } from "./diff.js";
import { doneCardFor } from "./done.js";
import type { Identity } from "./identity.js";
import { jobFor, type CardKind } from "./jobs.js";
import { awardRep, levelFor, revokeRep, type Award } from "./players.js";
import { senderFor } from "./sender.js";
import type { PendingEvent, SentCard, Store, StoredTask } from "./store.js";

/** How cards reach people. Slack in production, a fake in tests. */
export interface Delivery {
  sendJob(to: string, job: JobCard, info: { url: string; task?: TaskRef; demo?: boolean }): Promise<SentCard>;
  showWorking(card: SentCard, state: JobState): Promise<void>;
  celebrate(card: SentCard, state: JobState, done: DoneCard, opts: { canUndo: boolean; where?: string }): Promise<void>;
  restore(card: SentCard, state: JobState): Promise<void>;
  /** Strikes the card through with a short note ("Closed in Jira without being done."). */
  close(card: SentCard, state: JobState, note: string): Promise<void>;
  /** Puts the card to sleep: "Snoozed. It'll come back at 3:00". */
  snooze(card: SentCard, state: JobState, until: Date): Promise<void>;
  /** Posts a card again as a new message (when a snooze ends). */
  resend(card: SentCard, state: JobState): Promise<SentCard>;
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

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** How long a tool's search may keep showing the old status after Done or Undo in Slack. */
const CATCH_UP = 5 * MINUTE;
/** How long to keep trying to get a card through to Slack. */
const KEEP_TRYING = 24 * HOUR;
/** How often to look for snoozed cards that are due back. */
const SNOOZE_CHECK = 10_000;
/** The first and the last place on Earth where a day ends (UTC+14 and UTC-12). */
const DAY_ENDS_FIRST = "Etc/GMT-14";
const DAY_ENDS_LAST = "Etc/GMT+12";
const NEWER_CARD = "This ticket has a newer card, so this one is closed.";

export class Engine {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly status = new Map<string, ConnectorStatus>();
  private readonly failures = new Map<string, number>();
  private readonly running = new Map<string, Promise<void>>();
  /** A sync asked for while another was running, to start right after it. */
  private readonly upNext = new Map<string, Promise<void>>();
  /** The last piece of work per connector, so syncs and returning snoozes take turns. */
  private readonly turns = new Map<string, Promise<unknown>>();
  /** Tickets being marked done (or undone) from Slack right now. */
  private readonly changing = new Set<StoredTask>();
  private snoozeTimer: NodeJS.Timeout | undefined;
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
        st.error = reasonFrom(c.name, err);
        this.deps.log.error(`${c.name}: couldn't connect. ${st.error}`);
      }
      this.schedule(c, 0);
    }
    this.watchSnoozes();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.snoozeTimer);
    for (const t of this.timers.values()) clearTimeout(t);
    this.deps.store.flush();
  }

  private schedule(c: Connector, delay: number): void {
    const timer = setTimeout(async () => {
      let next = this.deps.pollMs;
      try {
        await this.sync(c);
      } catch (err) {
        // Back off on repeated failures (up to 10 minutes) instead of hammering the API.
        next = Math.min(this.deps.pollMs * 2 ** (this.failures.get(c.id) ?? 1), 10 * 60_000);
        this.deps.log.warn(`${c.name}: sync failed (trying again in ${Math.round(next / 1000)}s). ${reasonFrom(c.name, err)}`);
      }
      if (!this.stopped) this.schedule(c, next);
    }, delay);
    timer.unref?.();
    this.timers.set(c.id, timer);
  }

  /**
   * Syncs now (from `/crew sync`, or right after a sandbox change). If a sync is already running it
   * may have asked the tool too early to see what's new, so another one follows straight after.
   */
  async syncNow(id: string): Promise<void> {
    const c = this.connector(id);
    if (!c) return;
    const running = this.running.get(id);
    if (!running) return this.sync(c);
    let next = this.upNext.get(id);
    if (!next) {
      next = running
        .catch(() => undefined)
        .then(() => {
          this.upNext.delete(id);
          return this.sync(c);
        });
      this.upNext.set(id, next);
    }
    return next;
  }

  /** One sync at a time per connector: a second caller waits for the one running. */
  private sync(c: Connector): Promise<void> {
    const running = this.running.get(c.id);
    if (running) return running;
    const p = this.inTurn(c, () => this.pollAndReport(c)).finally(() => this.running.delete(c.id));
    this.running.set(c.id, p);
    return p;
  }

  /** Polls, and keeps what `/crew status` says about the connection up to date. */
  private async pollAndReport(c: Connector): Promise<void> {
    const st = this.status.get(c.id)!;
    try {
      await this.poll(c);
    } catch (err) {
      st.error = reasonFrom(c.name, err);
      this.failures.set(c.id, (this.failures.get(c.id) ?? 0) + 1);
      throw err;
    }
    st.error = undefined;
    this.failures.set(c.id, 0);
    // The connection was down when Crew started, and it's back.
    if (!st.connectedAs) st.connectedAs = await c.check().catch(() => undefined);
  }

  private inTurn<T>(c: Connector, work: () => Promise<T>): Promise<T> {
    const p = (this.turns.get(c.id) ?? Promise.resolve()).then(work);
    this.turns.set(c.id, p.catch(() => undefined));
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
    const since = firstSync ? undefined : new Date(Date.parse(meta.lastPollAt!) - 2 * MINUTE);

    const tasks = await c.fetchAssigned({ since });
    const tried = new Set<StoredTask>();
    let caughtUp = true;
    for (const task of tasks) {
      const problem = taskProblem(task);
      if (problem) {
        this.deps.log.warn(`${c.name}: skipped a task Crew can't read (${problem}).`);
        continue;
      }
      try {
        if (!(await this.handle(c, task, { firstSync, startedAt, tried }))) caughtUp = false;
      } catch (err) {
        caughtUp = false;
        this.deps.log.error(`${c.name} ${task.key}: ${describe(err)}`);
      }
    }
    if (!firstSync) {
      await this.retryPending(c, tried);
      await this.checkOverdue(c);
    }

    meta.synced = true;
    // If something was left for later, the next sync looks back to the same point (an hour at most).
    meta.lastPollAt =
      caughtUp || firstSync
        ? startedAt.toISOString()
        : new Date(Math.max(Date.parse(meta.lastPollAt!), startedAt.getTime() - HOUR)).toISOString();
    store.prune(startedAt.getTime());
    store.save();
    this.status.get(c.id)!.lastPollAt = startedAt.toISOString();
    if (firstSync) this.deps.log.info(`${c.name}: first sync done. ${tasks.length} open assigned tasks; new ones will get cards.`);
  }

  /** Takes in one task from the tool. Returns false if it has to wait for the next sync. */
  private async handle(c: Connector, task: Task, sync: { firstSync: boolean; startedAt: Date; tried: Set<StoredTask> }): Promise<boolean> {
    const { store } = this.deps;
    // Update the stored entry in place, so a Done click being handled at the same time sees
    // the same object.
    const existing = store.task(c.id, task.id);
    // Unassigned tasks only matter if Crew already knew them (they were just unassigned).
    if (!existing && !task.assignee) return true;
    if (existing && this.isBehind(existing, task, sync.startedAt)) return false;
    const prev = existing?.task;
    const entry = existing ?? store.putTask({ connector: c.id, task, notified: {} });
    const oldCard = entry.card && entry.job ? { card: entry.card, job: entry.job } : undefined;
    const reassigned = !!prev && prev.assignee?.id !== task.assignee?.id;
    // Reopened, cancelled or handed on after being finished: the rep goes back, so moving a
    // ticket Done → In Progress → Done can't earn it twice.
    if (prev?.status === "done" && task.status !== "done") await this.takeBackRep(c, entry, prev, task);
    entry.task = task;
    entry.gone = undefined;
    // A new due date that isn't here yet earns a new nudge if it's missed too.
    if (prev && prev.dueAt !== task.dueAt && entry.notified.overdue && !(await this.isLate(c, task))) entry.notified.overdue = false;
    if (reassigned) {
      Object.assign(entry, {
        notified: {},
        assignedBy: undefined,
        card: undefined,
        job: undefined,
        celebrated: false,
        rep: undefined,
        repTo: undefined,
        pending: undefined,
        snoozedUntil: undefined,
      });
    }
    store.save();

    if (sync.firstSync) {
      entry.notified = { assigned: true, overdue: await this.isLate(c, task) };
      return true;
    }
    if (reassigned && oldCard && prev?.status === "open") {
      const who = task.assignee ? `Reassigned to ${task.assignee.name}` : "Unassigned";
      await this.retire(c, entry, oldCard, `${who} in ${c.name}.`);
    }
    for (const event of diffTask(prev, task)) {
      sync.tried.add(entry);
      await this.deliver(c, entry, event);
    }
    return true;
  }

  /**
   * Is the tool still telling us how things were before a Done or Undo click? That happens when
   * the click lands in the middle of a sync, and because Jira's search takes a moment to catch
   * up. Believing it would "reopen" a ticket somebody just finished.
   */
  private isBehind(entry: StoredTask, task: Task, syncStartedAt: Date): boolean {
    if (this.changing.has(entry)) return true;
    if (!entry.changedAt || task.status === entry.task.status) return false;
    const changedAt = Date.parse(entry.changedAt);
    if (syncStartedAt.getTime() < changedAt) return true;
    return Date.parse(task.updatedAt) < changedAt && this.now().getTime() - changedAt < CATCH_UP;
  }

  /**
   * Tells Slack about one event. It's written down first and crossed off once it worked, so a
   * Slack hiccup (or a restart) means "a bit later" rather than "never".
   */
  private async deliver(c: Connector, entry: StoredTask, event: PendingEvent): Promise<void> {
    const { store, log } = this.deps;
    const now = this.now().getTime();
    const before = entry.pending?.event === event ? entry.pending : undefined;
    const pending = { event, since: before?.since ?? new Date(now).toISOString(), tries: (before?.tries ?? 0) + 1, retryAt: new Date(now).toISOString() };
    entry.pending = pending;
    store.save();
    try {
      if (event === "completed") await this.completedInTool(c, entry, pending.tries > 1);
      else if (event === "canceled") await this.canceledInTool(c, entry);
      else if (event === "snoozed") await this.sendAgain(c, entry);
      else await this.sendCard(c, entry, event);
      if (entry.pending === pending) entry.pending = undefined;
    } catch (err) {
      const what = `${c.name} ${entry.task.key}: couldn't update Slack (${event}). ${describe(err)}`;
      if (now - Date.parse(pending.since) >= KEEP_TRYING) {
        entry.pending = undefined;
        if (event === "overdue") entry.notified.overdue = true;
        log.error(`${what} Giving up after a day.`);
      } else {
        // Next sync, then after 1, 3, 7, 15 and (from then on) 30 minutes.
        const wait = Math.min(2 ** (pending.tries - 1) - 1, 30) * MINUTE;
        pending.retryAt = new Date(now + wait).toISOString();
        log.warn(`${what} Crew will try again.`);
      }
    }
    store.save();
  }

  /** Has another go at whatever didn't get through to Slack. */
  private async retryPending(c: Connector, tried: Set<StoredTask>): Promise<void> {
    const now = this.now().getTime();
    for (const entry of this.deps.store.tasksOf(c.id)) {
      const p = entry.pending;
      if (!p || tried.has(entry) || this.changing.has(entry) || Date.parse(p.retryAt) > now) continue;
      const status = p.event === "completed" ? "done" : p.event === "canceled" ? "canceled" : "open";
      const stillTrue = entry.task.status === status && (p.event !== "overdue" || (await this.isLate(c, entry.task)));
      if (stillTrue) await this.deliver(c, entry, p.event);
      else entry.pending = undefined; // things moved on
    }
  }

  private async checkOverdue(c: Connector): Promise<void> {
    for (const entry of this.deps.store.openTasks()) {
      // A card is already on its way, or they asked for some peace: it'll say it's late when it lands.
      const wait = () => entry.pending || entry.snoozedUntil || this.changing.has(entry) || entry.task.status !== "open";
      if (entry.connector !== c.id || entry.notified.overdue || wait()) continue;
      if (!(await this.isLate(c, entry.task)) || !(await this.isStillOpen(c, entry)) || wait()) continue;
      await this.deliver(c, entry, "overdue");
    }
  }

  /** Is it late for the person it's assigned to? Their day may end hours before or after the server's. */
  private async isLate(c: Connector, task: Task): Promise<boolean> {
    const now = this.now().getTime();
    if (!isOverdue(task, now, DAY_ENDS_FIRST)) return false;
    if (isOverdue(task, now, DAY_ENDS_LAST)) return true;
    const { identity } = this.deps;
    const who = await identity.slackUserFor(c.id, task.assignee).catch(() => undefined);
    return isOverdue(task, now, who && (await identity.timeZone(who)));
  }

  /**
   * Asks the tool about a ticket before reminding anyone of it. Tools don't announce deleted
   * tickets, so this is where Crew finds out, and closes the card.
   */
  private async isStillOpen(c: Connector, entry: StoredTask): Promise<boolean> {
    if (!c.fetchTask) return true;
    let fresh: Task | undefined;
    try {
      fresh = await c.fetchTask(entry.task);
    } catch (err) {
      this.deps.log.warn(`${c.name} ${entry.task.key}: couldn't check it's still there. ${describe(err)}`);
      return true;
    }
    if (fresh?.status === "open" && fresh.assignee?.id === entry.task.assignee?.id) return true;
    if (fresh) {
      // Finished or handed on. Syncs may never say so: a finished ticket can drop out of JIRA_JQL.
      await this.handle(c, fresh, { firstSync: false, startedAt: this.now(), tried: new Set() });
      return false;
    }
    if (this.changing.has(entry)) return false;
    const now = this.now().toISOString();
    this.deps.log.info(`${c.name} ${entry.task.key}: it isn't there any more, so its card is closed.`);
    entry.task = { ...entry.task, status: "canceled", updatedAt: now };
    Object.assign(entry, { gone: true, changedAt: now });
    await this.deliver(c, entry, "canceled");
    return false;
  }

  // ---------- Snooze ----------

  private watchSnoozes(): void {
    this.snoozeTimer = setTimeout(async () => {
      await Promise.all(this.deps.connectors.map((c) => this.inTurn(c, () => this.wakeSnoozed(c)).catch((err: unknown) => this.deps.log.error(`${c.name}: ${describe(err)}`))));
      if (!this.stopped) this.watchSnoozes();
    }, SNOOZE_CHECK);
    this.snoozeTimer.unref?.();
  }

  /** Brings back snoozed cards whose time is up, unless the ticket was finished meanwhile. */
  async wakeSnoozed(c: Connector): Promise<void> {
    const now = this.now().getTime();
    for (const entry of this.deps.store.openTasks()) {
      if (entry.connector !== c.id || !entry.snoozedUntil || Date.parse(entry.snoozedUntil) > now) continue;
      entry.snoozedUntil = undefined;
      if (!(await this.isStillOpen(c, entry)) || this.changing.has(entry) || entry.task.status !== "open") continue;
      const late = !entry.notified.overdue && (await this.isLate(c, entry.task));
      await this.deliver(c, entry, late ? "overdue" : "snoozed");
    }
  }

  private async sendAgain(c: Connector, entry: StoredTask): Promise<void> {
    if (!entry.card || !entry.job) return;
    entry.card = await this.deps.delivery.resend(entry.card, this.stateFor(c, entry, entry.card, entry.job));
    this.deps.log.info(`${c.name} ${entry.task.key}: the snoozed card is back.`);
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
    // Only for their photo, so a failed lookup isn't worth holding the card back for.
    const assignedBySlack = await identity.slackUserFor(c.id, entry.assignedBy).catch(() => undefined);
    const sender = senderFor({ assignee: task.assignee, assigneeSlack: to, assignedBy: entry.assignedBy, assignedBySlack });
    const now = this.now();
    const zone = await identity.timeZone(to);
    const job = jobFor(task, sender, kind, now, zone);

    const old = kind === "overdue" && entry.card && entry.job ? { card: entry.card, job: entry.job } : undefined;
    const card = await delivery.sendJob(to, job, { url: task.url, task: this.ref(c, task) });
    // They finished it on the old card while this one was on its way.
    if (old && (this.changing.has(entry) || entry.task.status !== "open")) {
      entry.notified.overdue = true;
      return this.retire(c, entry, { card, job }, "You were quicker than this card.");
    }
    entry.card = card;
    entry.job = job;
    entry.snoozedUntil = undefined;
    entry.notified.assigned = true;
    // A card for a task that's already late counts as the overdue nudge too.
    if (isOverdue(task, now.getTime(), zone)) entry.notified.overdue = true;
    if (kind === "reopened") Object.assign(entry, { celebrated: false, rep: undefined, repTo: undefined });
    store.save();
    log.info(`${c.name} ${task.key}: sent a card to ${to} (${kind}, from ${sender.name}).`);
    // One ticket, one card with buttons.
    if (old) await this.retire(c, entry, old, NEWER_CARD);
  }

  /** Closes a card that's no longer the one for its ticket. Not worth a retry if Slack says no. */
  private async retire(c: Connector, entry: StoredTask, old: { card: SentCard; job: JobCard }, why: string): Promise<void> {
    await this.deps.delivery
      .close(old.card, this.stateFor(c, entry, old.card, old.job), why)
      .catch((err: unknown) => this.deps.log.warn(`${c.name} ${entry.task.key}: couldn't close the old card. ${describe(err)}`));
  }

  private stateFor(c: Connector, entry: StoredTask, card: SentCard, job: JobCard): JobState {
    return { job, url: entry.task.url, cardFileId: card.cardFileId, demo: false, task: this.ref(c, entry.task) };
  }

  /** Finished in the tool itself: celebrate on the card we sent. */
  private async completedInTool(c: Connector, entry: StoredTask, again: boolean): Promise<void> {
    const { store, identity, delivery } = this.deps;
    entry.snoozedUntil = undefined;
    if (!entry.card || !entry.job || (entry.celebrated && !again)) return;
    let award: Award;
    if (entry.celebrated && entry.repTo) {
      award = this.awardShown(entry, entry.repTo); // the rep was given; only the card is missing
    } else {
      const to = await identity.slackUserFor(c.id, entry.task.assignee);
      if (!to) return;
      const zone = await identity.timeZone(to);
      entry.celebrated = true;
      award = awardRep(store, to, entry.task.priority, this.now(), zone);
      Object.assign(entry, { rep: award.rep, repTo: to });
      store.save();
    }
    const state = { ...this.stateFor(c, entry, entry.card, entry.job), rep: award.rep };
    await delivery.celebrate(entry.card, state, doneCardFor(entry.job, award), { canUndo: false, where: `in ${c.name}` });
  }

  /** What a ticket already earned, for drawing its +♥ again. */
  private awardShown(entry: StoredTask, userId: string): Award {
    const p = this.deps.store.player(userId);
    return { rep: entry.rep ?? 0, level: levelFor(p.rep), streakDays: p.streakDays };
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
    entry.snoozedUntil = undefined;
    if (entry.celebrated || !entry.card || !entry.job) return;
    const why = entry.gone ? `This ticket isn't in ${c.name} any more.` : `Closed in ${c.name} without being done. No +♥ this time.`;
    await this.deps.delivery.close(entry.card, this.stateFor(c, entry, entry.card, entry.job), why);
  }

  // ---------- From the buttons in Slack ----------

  /** Done on a real ticket: mark it done in the tool, then celebrate. */
  async finishFromSlack(state: JobState, card: SentCard, userId: string): Promise<void> {
    const { store, delivery, identity } = this.deps;
    const { c, entry } = this.lookup(state);
    await delivery.showWorking(card, state);
    const zone = await identity.timeZone(userId);

    if (entry.celebrated && entry.task.status === "done") {
      // Already finished (in the tool, or a retry after a hiccup): just show the +♥ again.
      entry.pending = undefined;
      const award = this.awardShown(entry, userId);
      await delivery.celebrate(card, { ...state, rep: entry.rep }, doneCardFor(state.job, award), { canUndo: false, where: `in ${c.name}` });
      return;
    }

    entry.celebrated = true; // claim it first, so a sync running at the same time doesn't celebrate too
    store.save();
    let undo: string | undefined;
    try {
      undo = await this.change(entry, "done", () => c.markDone(entry.task));
    } catch (err) {
      entry.celebrated = false;
      store.save();
      throw err;
    }
    const award = awardRep(store, userId, entry.task.priority, this.now(), zone);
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

    // The ticket has moved on since this card said "done", so leave it (and its rep) alone.
    if (entry.card && entry.card.ts !== card.ts) return delivery.close(card, state, NEWER_CARD);
    if (entry.task.status === "canceled") return delivery.close(card, state, `Closed in ${c.name} without being done.`);
    if (entry.task.status === "done") {
      await this.change(entry, "open", () => c.undoDone!(entry.task, state.undo));
      // Go by what the ticket earned, not by what the button remembers: it may be out of date.
      if (entry.rep) revokeRep(store, entry.repTo ?? userId, entry.rep);
    }
    Object.assign(entry, { card, job: state.job, celebrated: false, rep: undefined, repTo: undefined, pending: undefined });
    store.save();
    await delivery.restore(card, state);
  }

  /** Snooze on a real ticket: Crew brings the card back itself, so it can tell if it's done by then. */
  async snoozeFromSlack(state: JobState, card: SentCard, until: Date): Promise<void> {
    const { c, entry } = this.lookup(state);
    if (entry.task.status !== "open") throw new Error(`This ticket isn't open in ${c.name} any more.`);
    await this.deps.delivery.snooze(card, state, until);
    Object.assign(entry, { card, job: state.job, snoozedUntil: until.toISOString() });
    this.deps.store.save();
  }

  /** Changes a ticket in the tool, and remembers when, so older news about it is ignored. */
  private async change<T>(entry: StoredTask, status: "open" | "done", work: () => Promise<T>): Promise<T> {
    const changedAt = this.now().toISOString();
    this.changing.add(entry);
    try {
      const result = await work();
      entry.task = { ...entry.task, status, updatedAt: this.now().toISOString() };
      Object.assign(entry, { changedAt, pending: undefined, snoozedUntil: undefined });
      return result;
    } finally {
      this.changing.delete(entry);
    }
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
