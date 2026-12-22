// The connector kit: everything a ticket tool needs to plug into Crew.
//
// A connector only answers "which tasks are assigned to people?" and "mark this one done".
// Crew's core does the rest for every tool the same way: polling, spotting what changed,
// matching people to Slack, who the card is from, rendering, and Slack.
//
// See docs/CONNECTORS.md for a walkthrough, and `npm run new-connector -- <name>` to start one.

import { z } from "zod";

/** Someone in the ticket tool. */
export interface Person {
  /** The tool's own ID for this person. */
  id: string;
  name: string;
  /** Used to find them in Slack. Many tools hide emails, so it's optional. */
  email?: string;
  /** A public URL of their profile photo, used when they aren't matched to Slack. */
  avatarUrl?: string;
  /** Automations, integrations and apps. Cards from them say "The crew". */
  isBot?: boolean;
  /** Set this only if the tool already knows the Slack user ID (rare). */
  slackUserId?: string;
}

/** "done" celebrates; "canceled" (won't do, duplicate…) just closes the card quietly. */
export type TaskStatus = "open" | "done" | "canceled";

export type Priority = "urgent" | "high" | "medium" | "low" | "none";

/** A ticket, issue or task, normalised. */
export interface Task {
  /** Stable ID in the tool (not shown). */
  id: string;
  /** Short human key shown on the card, e.g. "ENG-142". */
  key: string;
  title: string;
  url: string;
  /** Plain text. Only the first sentence or so is used. */
  description?: string;
  status: TaskStatus;
  assignee?: Person;
  /** ISO date ("2026-12-24") or date-time. */
  dueAt?: string;
  priority?: Priority;
  /** Project or team name, e.g. "Payments". */
  project?: string;
  /** ISO date-time of the last change. */
  updatedAt: string;
}

export interface Connector {
  /** Short, lowercase: "jira", "linear". Used in config, storage and /crew commands. */
  id: string;
  /** Shown to people: "Jira", "Linear". */
  name: string;

  /** Checks the credentials and returns who we're connected as, e.g. "Crew Bot". */
  check(): Promise<string>;

  /**
   * - Without `since` (the first sync): every open task in scope that has an assignee.
   * - With `since`: every task updated since then, in any status, assigned or not, so Crew
   *   can see tasks being finished, reopened, reassigned or unassigned.
   */
  fetchAssigned(opts: { since?: Date }): Promise<Task[]>;

  /**
   * The task as it is right now, or undefined if it's been deleted (or Crew can't see it any
   * more). Optional: tools don't announce deleted tickets, so Crew checks with this before it
   * reminds anyone about one.
   */
  fetchTask?(task: Task): Promise<Task | undefined>;

  /**
   * Who assigned the task to its current assignee. Optional: without it, or when it returns
   * undefined, the card says "The crew will appreciate this".
   */
  whoAssigned?(task: Task): Promise<Person | undefined>;

  /**
   * Marks the task done in the tool. Return anything you need to undo it (for example the
   * previous status ID). Crew keeps it and passes it to `undoDone`.
   */
  markDone(task: Task): Promise<string | undefined>;

  /** Puts the task back the way it was before `markDone`. Without it, Undo isn't offered. */
  undoDone?(task: Task, token: string | undefined): Promise<void>;

  /** Finds people by name or email, for `/crew link`. */
  searchPeople?(query: string): Promise<Person[]>;
}

/** What Crew hands every connector. Use `ctx.fetch` (not the global) so tests can fake it. */
export interface ConnectorContext {
  fetch: typeof fetch;
  log: (message: string) => void;
  /** A folder the connector may keep files in (only the sandbox needs one). */
  dataDir: string;
}

const personSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.string().optional(),
  avatarUrl: z.string().optional(),
  isBot: z.boolean().optional(),
  slackUserId: z.string().optional(),
});

/** Crew checks every task a connector returns against this, and explains what's wrong. */
export const taskSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  title: z.string(),
  url: z.url(),
  description: z.string().optional(),
  status: z.enum(["open", "done", "canceled"]),
  assignee: personSchema.optional(),
  dueAt: z.string().refine((d) => !Number.isNaN(Date.parse(d)), "isn't a date").optional(),
  priority: z.enum(["urgent", "high", "medium", "low", "none"]).optional(),
  project: z.string().optional(),
  updatedAt: z.string().refine((d) => !Number.isNaN(Date.parse(d)), "isn't a date"),
});

/** Returns a readable problem with the task, or undefined if it's fine. */
export function taskProblem(task: unknown): string | undefined {
  const r = taskSchema.safeParse(task);
  return r.success ? undefined : r.error.issues.map((i) => `${i.path.join(".") || "task"} ${i.message}`).join("; ");
}

export interface ConnectorDefinition<Env extends z.ZodObject> {
  id: string;
  name: string;
  /** The environment variables it needs. The connector turns on when any of them is set. */
  env: Env;
  create(env: z.infer<Env>, ctx: ConnectorContext): Connector;
}

/** Declares a connector. Mostly here so TypeScript can check the shape for you. */
export function defineConnector<Env extends z.ZodObject>(def: ConnectorDefinition<Env>): ConnectorDefinition<Env> {
  return def;
}

/** An HTTP error with the status, so the core can explain auth problems clearly. */
export class ConnectorError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ConnectorError";
  }
}

/** What went wrong, for messages that already start with the tool's name ("Jira: …"). */
export function reasonFrom(tool: string, err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.startsWith(`${tool}: `) ? message.slice(tool.length + 2) : message;
}

/** fetch + JSON + a readable error. Most connectors need nothing more. */
export async function requestJson<T>(
  ctx: ConnectorContext,
  url: string,
  init: RequestInit & { label: string },
): Promise<T> {
  let res: Response;
  try {
    res = await ctx.fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15_000) });
  } catch (err) {
    throw new ConnectorError(`${init.label} failed: ${unreachable(url, err)}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const body = /^\s*</.test(text) ? "" : text; // a web page says nothing useful here
    const hint =
      res.status === 401 || res.status === 403
        ? " Check the credentials (they may have expired) and the account's permissions."
        : res.status === 429
          ? " The tool is rate-limiting Crew; it will try again shortly."
          : "";
    throw new ConnectorError(`${init.label} failed: HTTP ${res.status}.${hint} ${body.slice(0, 200)}`.trim(), res.status);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text().catch((err: unknown) => {
    throw new ConnectorError(`${init.label} failed: ${unreachable(url, err)}`);
  });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ConnectorError(`${init.label} failed: ${new URL(url).host} didn't answer like an API. Check the address.`);
  }
}

/** Node only says "fetch failed" and keeps the reason (a typo in the address, no network…) to itself. */
function unreachable(url: string, err: unknown): string {
  const { host } = new URL(url);
  const { name, cause } = err as { name?: string; cause?: { code?: string } };
  if (name === "TimeoutError") return `${host} took too long to answer.`;
  return `couldn't reach ${host}${cause?.code ? ` (${cause.code})` : ""}. Check the address and the network.`;
}
